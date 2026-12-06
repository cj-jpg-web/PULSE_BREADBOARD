import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CircuitProjectV1,
  MeasurementMode,
  PlacedComponentV1,
  WireConnectionV1,
} from '../schema/types';
import { defaultRegistry } from '../registry';
import {
  createEmptyProject,
  exportProjectJson,
  importProjectJson,
  listSavedProjects,
  loadProject,
  saveProject,
  type SavedProjectRecord,
} from '../projects/projectStorage';
import {
  createPulseV4DefaultProject,
  isPulseV4Project,
} from '../pulse/defaultPulseProject';
import {
  INITIAL_PULSE_UI_STATE,
  evaluatePulsePeripherals,
  type PulseUiState,
} from '../pulse/peripheralRuntime';
import {
  getDefaultBreadboardProfile,
  isBreadboardDefinition,
  reconcileProjectMounts,
  snapToGridPx,
} from '../editor/geometry';
import { compileProjectToCircuitGraph } from '../editor/graphCompiler';
import { ComponentPalette } from '../editor/ComponentPalette';
import { PropertyInspector } from '../editor/PropertyInspector';
import { StudioCanvas, type TerminalEndpoint } from '../editor/StudioCanvas';
import {
  STUDIO_WIRE_COLORS,
  StudioToolbar,
  type SimRunStatus,
  type StudioToolMode,
} from '../editor/StudioToolbar';
import type {
  DcSolutionData,
  ImpedanceMeasurementData,
  IntegrationMethod,
  ParameterUpdateInput,
  SolverDiagnostic,
  TransientSampleData,
} from '../sim/protocol';
import { WaveformRingBuffer } from '../sim/waveformBuffer';
import { InstrumentsDock, type InstrumentTab } from '../instruments/InstrumentsDock';
import {
  WorkerSimulationError,
  getWasmEngineStatus,
  sharedSimClient,
} from '../sim/wasmBridge';

declare global {
  interface Window {
    __PULSE_SIM_BRIDGE__?: typeof sharedSimClient;
  }
}

interface CircuitStudioShellProps {
  onOpenLegacyPulse: () => void;
}

function buildNextInstanceId(
  definitionId: string,
  existing: PlacedComponentV1[]
): string {
  const prefixMap: Record<string, string> = {
    'core.breadboard_400': 'bb',
    'core.breadboard_830': 'bb',
    'core.dc_source': 'v',
    'core.battery': 'bat',
    'core.ground': 'gnd',
    'core.resistor': 'r',
    'core.capacitor': 'c',
    'core.led': 'led',
    'core.diode': 'd',
    'core.zener_diode': 'dz',
    'core.tvs_diode': 'tvs',
    'core.npn_bjt': 'q',
    'core.pnp_bjt': 'q',
    'core.nmos': 'm',
    'core.pmos': 'm',
    'core.spst_switch': 'sw',
    'core.push_button': 'btn',
    'core.potentiometer': 'pot',
  };
  const base = prefixMap[definitionId] ?? 'u';
  let idx = 1;
  const used = new Set(existing.map((c) => c.instanceId));
  while (used.has(`${base}${idx}`)) idx += 1;
  return `${base}${idx}`;
}

function toRustParameterUpdate(
  key: string,
  value: number | string | boolean
): ParameterUpdateInput | null {
  if (key === 'resistanceOhms') return { kind: 'resistance', resistance_ohms: Number(value) };
  if (key === 'wiperPosition') return { kind: 'potentiometer_wiper', wiper_position: Number(value) };
  if (key === 'closed') return { kind: 'switch_closed', closed: Boolean(value) };
  if (key === 'pressed') return { kind: 'push_button_pressed', pressed: Boolean(value) };
  if (key === 'voltageV') return { kind: 'voltage_source', voltage_v: Number(value) };
  if (key === 'capacitanceF') return { kind: 'capacitor_capacitance', capacitance_f: Number(value) };
  if (key === 'initialVoltageV')
    return { kind: 'capacitor_initial_voltage', initial_voltage_v: Number(value) };
  return null;
}

function resolveComponentParamUpdate(
  comp: PlacedComponentV1,
  key: string,
  value: number | string | boolean
): { targetId: string; update: ParameterUpdateInput } | null {
  const defId = comp.definitionId;
  if (!defId.startsWith('pulse.') || defId === 'pulse.tactile_btn') {
    const upd = toRustParameterUpdate(key, value);
    return upd ? { targetId: comp.instanceId, update: upd } : null;
  }
  if (defId === 'pulse.avidus_ups' && key === 'voltageV' && comp.parameters.connected !== false) {
    return {
      targetId: `${comp.instanceId}::__dc_src`,
      update: { kind: 'voltage_source', voltage_v: Number(value) },
    };
  }
  if ((defId === 'pulse.fuse_hv' || defId === 'pulse.fuse_bb1') && key === 'blown') {
    return {
      targetId: comp.instanceId,
      update: { kind: 'fuse_blown', blown: Boolean(value) },
    };
  }
  if (defId === 'pulse.r_lim' && key === 'resistanceOhms') {
    return {
      targetId: comp.instanceId,
      update: { kind: 'resistance', resistance_ohms: Math.max(0.005, Number(value)) },
    };
  }
  if (defId === 'pulse.mcb_breaker' && key === 'closed') {
    return {
      targetId: `${comp.instanceId}::__sw`,
      update: { kind: 'switch_closed', closed: Boolean(value) },
    };
  }
  if (defId === 'pulse.main_switch' && key === 'closed') {
    return {
      targetId: `${comp.instanceId}::__sw`,
      update:
        String(comp.parameters.switchType ?? 'dpst') === 'spst'
          ? { kind: 'switch_closed', closed: Boolean(value) }
          : { kind: 'dpst_switch_closed', closed: Boolean(value) },
    };
  }
  if (
    defId === 'pulse.ct_clamp' &&
    key === 'clampWiring' &&
    value !== 'unplugged_live' &&
    comp.parameters.clampWiring !== 'unplugged_live'
  ) {
    return {
      targetId: `${comp.instanceId}::__ct`,
      update: {
        kind: 'current_transformer_config',
        polarity_sign: value === 'reversed' ? -1 : 1,
        cancelled: value === 'l_plus_n',
        turns_ratio: 2000,
      },
    };
  }
  return null;
}

export const CircuitStudioShell: React.FC<CircuitStudioShellProps> = () => {
  const [project, setProject] = useState<CircuitProjectV1>(() =>
    createPulseV4DefaultProject()
  );
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>(() =>
    listSavedProjects()
  );

  const [toolMode, setToolMode] = useState<StudioToolMode>('select');
  const [wireColor, setWireColor] = useState<string>(STUDIO_WIRE_COLORS[0].id);
  const [wireKind, setWireKind] = useState<'ideal' | 'resistive' | 'current_probe'>('ideal');
  const [wireStart, setWireStart] = useState<TerminalEndpoint | null>(null);
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);

  const [workerReady, setWorkerReady] = useState(false);
  const [workerNotice, setWorkerNotice] = useState<string | null>(null);
  const [simStatus, setSimStatus] = useState<SimRunStatus>('stopped');
  const [dcSolution, setDcSolution] = useState<DcSolutionData | null>(null);
  const [transientSample, setTransientSample] = useState<TransientSampleData | null>(null);
  const [solverError, setSolverError] = useState<string | null>(null);
  const [solverDiagnostics, setSolverDiagnostics] = useState<SolverDiagnostic[]>([]);

  // M1.5 Physics Visualization & Virtual Instruments state
  const [showVoltageOverlay, setShowVoltageOverlay] = useState(false);
  const [instrumentsOpen, setInstrumentsOpen] = useState(true);
  const [instrumentTab, setInstrumentTab] = useState<InstrumentTab>('pulse');
  const [dockHeightPx, setDockHeightPx] = useState(235);
  const [mmMode, setMmMode] = useState<MeasurementMode>('voltage');
  const [probeRed, setProbeRed] = useState<TerminalEndpoint | null>(null);
  const [probeBlack, setProbeBlack] = useState<TerminalEndpoint | null>(null);
  const [probePickActive, setProbePickActive] = useState<'red' | 'black' | null>(null);
  const [selectedCurrentTarget, setSelectedCurrentTarget] = useState<string>('');
  const [impedanceResult, setImpedanceResult] = useState<ImpedanceMeasurementData | null>(null);
  const [impedanceLoading, setImpedanceLoading] = useState(false);

  const [ch1Terminal, setCh1Terminal] = useState<string>('');
  const [ch2Terminal, setCh2Terminal] = useState<string>('');
  const [waveformRevision, setWaveformRevision] = useState(0);
  const waveformBufferRef = useRef<WaveformRingBuffer>(new WaveformRingBuffer(2000));
  const recentSamplesRef = useRef<TransientSampleData[]>([]);
  const pulseUiStateRef = useRef<PulseUiState>(INITIAL_PULSE_UI_STATE);
  const simStartSeqRef = useRef(0);
  const ch1Ref = useRef<string>('');
  const ch2Ref = useRef<string>('');
  ch1Ref.current = ch1Terminal;
  ch2Ref.current = ch2Terminal;

  const pushSamplesToScope = useCallback((samples: TransientSampleData[]) => {
    if (samples.length === 0) return;
    const nextRecent = [...recentSamplesRef.current, ...samples];
    recentSamplesRef.current = nextRecent.length > 120 ? nextRecent.slice(-120) : nextRecent;
    const pts = samples.map((s) => ({
      timeS: s.timeS,
      ch1V: ch1Ref.current ? (s.terminalVoltages[ch1Ref.current] ?? null) : null,
      ch2V: ch2Ref.current ? (s.terminalVoltages[ch2Ref.current] ?? null) : null,
    }));
    waveformBufferRef.current.pushBatch(pts);
    setWaveformRevision((n) => n + 1);
  }, []);

  const compileResult = useMemo(
    () => compileProjectToCircuitGraph(project, defaultRegistry),
    [project]
  );

  // Initialize Rust/WASM Worker & subscribe to batched telemetry
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__PULSE_SIM_BRIDGE__ = sharedSimClient;
    }
    let cancelled = false;
    getWasmEngineStatus()
      .then(() => {
        if (!cancelled) {
          setWorkerReady(true);
          setWorkerNotice(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setWorkerReady(false);
          setWorkerNotice(err instanceof Error ? err.message : String(err));
        }
      });

    const unsubTelemetry = sharedSimClient.onTelemetry((ev) => {
      const samples =
        ev.waveformSamples.length > 0 ? ev.waveformSamples : [ev.latestSample];
      pushSamplesToScope(samples);
      setTransientSample(ev.latestSample);
      setSolverDiagnostics(ev.diagnostics);
      setSolverError(null);
    });
    const unsubErr = sharedSimClient.onRuntimeError((err) => {
      setSimStatus('error');
      setSolverError(err.message);
      setSolverDiagnostics(err.diagnostics);
    });

    return () => {
      cancelled = true;
      unsubTelemetry();
      unsubErr();
    };
  }, []);

  const evaluateDcNow = useCallback(
    async (targetProject: CircuitProjectV1) => {
      const compiled = compileProjectToCircuitGraph(targetProject, defaultRegistry);
      if (!compiled.ok || !compiled.graph) {
        setDcSolution(null);
        setSimStatus('error');
        setSolverError(compiled.errors.map((e) => e.message).join(' '));
        setSolverDiagnostics([]);
        return;
      }

      try {
        const res = await sharedSimClient.solveDc(compiled.graph);
        setDcSolution(res);
        setTransientSample(null);
        setSolverDiagnostics(res.diagnostics);
        setSolverError(null);
        setSimStatus('running');
      } catch (err) {
        setDcSolution(null);
        setSimStatus('error');
        if (err instanceof WorkerSimulationError) {
          setSolverError(err.message);
          setSolverDiagnostics(err.diagnostics);
        } else {
          setSolverError(err instanceof Error ? err.message : String(err));
          setSolverDiagnostics([]);
        }
      }
    },
    []
  );

  const handleRun = useCallback(async () => {
    if (!workerReady) return;
    if (project.simulationSettings.mode === 'dc') {
      await evaluateDcNow(project);
      return;
    }

    if (!compileResult.ok || !compileResult.graph) {
      setSimStatus('error');
      setSolverError(compileResult.errors.map((e) => e.message).join(' '));
      return;
    }
    const seq = ++simStartSeqRef.current;
    try {
      waveformBufferRef.current.clear();
      recentSamplesRef.current = [];
      setWaveformRevision((n) => n + 1);
      const dtS = project.simulationSettings.timestepUs / 1e6;
      const res = await sharedSimClient.start({
        graph: compileResult.graph,
        method: project.simulationSettings.integrationMethod ?? 'trapezoidal',
        dtS,
        stepsPerBatch: dtS < 0.0003 ? 20 : 10,
        maxWaveformSamples: 64,
        tickDelayMs: 25,
        autoRun: true,
      });
      if (seq !== simStartSeqRef.current) return;
      pushSamplesToScope([res.initialSample]);
      setTransientSample(res.initialSample);
      setDcSolution(null);
      setSolverError(null);
      setSolverDiagnostics([]);
      setSimStatus('running');
    } catch (err) {
      if (seq !== simStartSeqRef.current) return;
      setSimStatus('error');
      if (err instanceof WorkerSimulationError) {
        setSolverError(err.message);
        setSolverDiagnostics(err.diagnostics);
      } else {
        setSolverError(err instanceof Error ? err.message : String(err));
      }
    }
  }, [workerReady, project, compileResult, evaluateDcNow]);

  const handlePause = useCallback(async () => {
    if (project.simulationSettings.mode === 'transient') {
      await sharedSimClient.pause().catch(() => undefined);
    }
    setSimStatus('paused');
  }, [project.simulationSettings.mode]);

  const handleStop = useCallback(async () => {
    if (project.simulationSettings.mode === 'transient') {
      await sharedSimClient.stop().catch(() => undefined);
    }
    waveformBufferRef.current.clear();
    recentSamplesRef.current = [];
    setWaveformRevision((n) => n + 1);
    setSimStatus('stopped');
    setDcSolution(null);
    setTransientSample(null);
    setSolverError(null);
    setSolverDiagnostics([]);
  }, [project.simulationSettings.mode]);

  const handleReset = useCallback(async () => {
    if (project.simulationSettings.mode === 'transient' && simStatus !== 'stopped') {
      try {
        waveformBufferRef.current.clear();
        recentSamplesRef.current = [];
        const res = await sharedSimClient.reset();
        pushSamplesToScope([res.initialSample]);
        setTransientSample(res.initialSample);
        setSimStatus('paused');
        setSolverError(null);
        return;
      } catch {
        // Fall through to stopped reset
      }
    }
    await handleStop();
  }, [project.simulationSettings.mode, simStatus, handleStop, pushSamplesToScope]);

  // Apply topology change and reconcile mounts + active simulation
  const commitProjectChange = useCallback(
    (updater: (prev: CircuitProjectV1) => CircuitProjectV1) => {
      setProject((prev) => {
        const rawNext = updater(prev);
        const reconciled = reconcileProjectMounts(rawNext, defaultRegistry);
        if (
          workerReady &&
          (simStatus === 'running' || simStatus === 'error') &&
          reconciled.simulationSettings.mode === 'dc'
        ) {
          void evaluateDcNow(reconciled);
        } else if (
          workerReady &&
          simStatus === 'running' &&
          reconciled.simulationSettings.mode === 'transient'
        ) {
          // Re-initialize/reconcile transient on topology change cleanly
          const comp = compileProjectToCircuitGraph(reconciled, defaultRegistry);
          if (comp.ok && comp.graph) {
            void sharedSimClient
              .start({
                graph: comp.graph,
                method: reconciled.simulationSettings.integrationMethod ?? 'trapezoidal',
                dtS: reconciled.simulationSettings.timestepUs / 1e6,
                autoRun: true,
              })
              .then((r) => {
                setTransientSample(r.initialSample);
                setSolverError(null);
              })
              .catch((err) => {
                setSimStatus('error');
                setSolverError(err instanceof Error ? err.message : String(err));
              });
          } else {
            setSimStatus('error');
            setSolverError(comp.errors.map((e) => e.message).join(' '));
          }
        }
        return reconciled;
      });
    },
    [workerReady, simStatus, evaluateDcNow]
  );

  const addComponentAt = useCallback(
    (definitionId: string, x: number, y: number) => {
      const def = defaultRegistry.get(definitionId);
      if (!def || def.electrical.primitiveKind === 'wire_tool') return;
      const instanceId = buildNextInstanceId(definitionId, project.components);
      const nextComp: PlacedComponentV1 = {
        instanceId,
        definitionId,
        label: instanceId.toUpperCase(),
        x: snapToGridPx(x),
        y: snapToGridPx(y),
        rotationDeg: 0,
        parameters: defaultRegistry.createDefaultParameters(definitionId),
        breadboardProfile: isBreadboardDefinition(definitionId)
          ? getDefaultBreadboardProfile(definitionId)
          : undefined,
      };
      commitProjectChange((prev) => ({
        ...prev,
        components: [...prev.components, nextComp],
      }));
      setSelectedComponentId(instanceId);
      setSelectedWireId(null);
      setToolMode('select');
    },
    [project.components, commitProjectChange]
  );

  const handleAddFromPalette = useCallback(
    (definitionId: string) => {
      if (isBreadboardDefinition(definitionId)) {
        const boardCount = project.components.filter((c) =>
          isBreadboardDefinition(c.definitionId)
        ).length;
        addComponentAt(definitionId, 144, 144 + boardCount * 396);
        return;
      }
      const nonBoardCount = project.components.filter(
        (c) => !isBreadboardDefinition(c.definitionId)
      ).length;
      const baseX = 72 + (nonBoardCount % 6) * 126;
      const baseY = 36 + Math.floor(nonBoardCount / 6) * 108;
      addComponentAt(definitionId, baseX, baseY);
    },
    [project.components, addComponentAt]
  );

  const handleRotateSelected = useCallback(() => {
    if (!selectedComponentId) return;
    commitProjectChange((prev) => ({
      ...prev,
      components: prev.components.map((c) => {
        if (c.instanceId !== selectedComponentId) return c;
        const nextRot = ((c.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270;
        return { ...c, rotationDeg: nextRot };
      }),
    }));
  }, [selectedComponentId, commitProjectChange]);

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedComponentId) return;
    const orig = project.components.find((c) => c.instanceId === selectedComponentId);
    if (!orig) return;
    const newId = buildNextInstanceId(orig.definitionId, project.components);
    const copy: PlacedComponentV1 = {
      ...JSON.parse(JSON.stringify(orig)),
      instanceId: newId,
      label: newId.toUpperCase(),
      x: orig.x + 36,
      y: orig.y + 36,
      pinMounts: undefined,
    };
    commitProjectChange((prev) => ({
      ...prev,
      components: [...prev.components, copy],
    }));
    setSelectedComponentId(newId);
  }, [selectedComponentId, project.components, commitProjectChange]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedWireId) {
      commitProjectChange((prev) => ({
        ...prev,
        connections: prev.connections.filter((w) => w.id !== selectedWireId),
      }));
      setSelectedWireId(null);
      return;
    }
    if (selectedComponentId) {
      commitProjectChange((prev) => ({
        ...prev,
        components: prev.components.filter((c) => c.instanceId !== selectedComponentId),
        connections: prev.connections.filter(
          (w) =>
            w.from.componentInstanceId !== selectedComponentId &&
            w.to.componentInstanceId !== selectedComponentId
        ),
      }));
      setSelectedComponentId(null);
    }
  }, [selectedWireId, selectedComponentId, commitProjectChange]);

  // Keyboard shortcuts (Escape, R rotate, Delete)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'Escape') {
        setProbePickActive(null);
        setWireStart(null);
        setSelectedComponentId(null);
        setSelectedWireId(null);
        setToolMode('select');
      } else if (e.key === 'r' || e.key === 'R') {
        handleRotateSelected();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRotateSelected, handleDeleteSelected]);

  const handleMoveComponent = useCallback(
    (instanceId: string, nx: number, ny: number) => {
      setProject((prev) => {
        const target = prev.components.find((c) => c.instanceId === instanceId);
        if (!target || (target.x === nx && target.y === ny)) return prev;
        const dx = nx - target.x;
        const dy = ny - target.y;
        const movingBoard = isBreadboardDefinition(target.definitionId);

        const nextComps = prev.components.map((c) => {
          if (c.instanceId === instanceId) {
            return { ...c, x: nx, y: ny };
          }
          // Carry components mounted onto this breadboard along with the board
          if (
            movingBoard &&
            c.pinMounts &&
            Object.values(c.pinMounts).some((m) => m.boardInstanceId === instanceId)
          ) {
            return { ...c, x: c.x + dx, y: c.y + dy };
          }
          return c;
        });
        const reconciled = reconcileProjectMounts(
          { ...prev, components: nextComps },
          defaultRegistry
        );
        if (
          workerReady &&
          (simStatus === 'running' || simStatus === 'error') &&
          reconciled.simulationSettings.mode === 'dc'
        ) {
          void evaluateDcNow(reconciled);
        }
        return reconciled;
      });
    },
    [workerReady, simStatus, evaluateDcNow]
  );

  const handleTerminalClick = useCallback(
    (endpoint: TerminalEndpoint) => {
      if (probePickActive) {
        if (probePickActive === 'red') {
          setProbeRed(endpoint);
        } else {
          setProbeBlack(endpoint);
        }
        setProbePickActive(null);
        setImpedanceResult(null);
        return;
      }
      if (!wireStart) {
        setToolMode('wire');
        setWireStart(endpoint);
        return;
      }
      if (
        wireStart.componentInstanceId === endpoint.componentInstanceId &&
        wireStart.pinId === endpoint.pinId
      ) {
        setWireStart(null);
        return;
      }
      const nextWire: WireConnectionV1 = {
        id: `w-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        from: wireStart,
        to: endpoint,
        color: wireColor,
        wireKind,
        resistanceOhms: wireKind === 'resistive' ? 0.05 : undefined,
      };
      commitProjectChange((prev) => ({
        ...prev,
        connections: [...prev.connections, nextWire],
      }));
      setWireStart(null);
      setSelectedWireId(nextWire.id);
      setSelectedComponentId(null);
    },
    [wireStart, wireColor, wireKind, probePickActive, commitProjectChange]
  );

  // Auto-assign sensible default Oscilloscope CH1/CH2 terminals when circuit changes
  useEffect(() => {
    const validKeys = new Set<string>();
    let defaultCapPos = '';
    let defaultOther = '';
    let pulseCh1 = '';
    let pulseCh2 = '';
    for (const c of project.components) {
      const def = defaultRegistry.get(c.definitionId);
      if (!def || def.category === 'breadboard' || c.definitionId === 'core.ground') continue;
      for (const pin of def.footprint.pins) {
        const k = `${c.instanceId}:${pin.id}`;
        validKeys.add(k);
        if (c.definitionId === 'pulse.ipem_plus' && pin.id === 'DC+') pulseCh1 = k;
        if (c.definitionId === 'pulse.ipem_plus' && pin.id === 'JP4_3V3') pulseCh2 = k;
        if (!defaultCapPos && c.definitionId === 'core.capacitor' && pin.id === 'pos') {
          defaultCapPos = k;
        }
        if (!defaultOther && c.definitionId === 'core.resistor' && pin.id === 'a') {
          defaultOther = k;
        }
      }
    }
    for (const w of project.connections) {
      validKeys.add(`${w.from.componentInstanceId}:${w.from.pinId}`);
      validKeys.add(`${w.to.componentInstanceId}:${w.to.pinId}`);
    }
    if (!ch1Terminal || !validKeys.has(ch1Terminal)) {
      const fallback = pulseCh1 || defaultCapPos || Array.from(validKeys)[0] || '';
      setCh1Terminal(fallback);
    }
    if (!ch2Terminal || !validKeys.has(ch2Terminal)) {
      const fallback2 =
        pulseCh2 || defaultOther || Array.from(validKeys).find((k) => k !== defaultCapPos) || '';
      setCh2Terminal(fallback2);
    }
  }, [project.components, project.connections, ch1Terminal, ch2Terminal]);

  const handleMeasureImpedance = useCallback(async () => {
    if (!workerReady || !probeRed || !probeBlack) return;
    const mode =
      mmMode === 'continuity_deenergized' ? 'continuity_deenergized' : 'resistance_isolated';

    if (simStatus === 'running') {
      setImpedanceResult({
        valid: false,
        mode,
        resistanceOhms: null,
        continuity: null,
        isOpenCircuit: false,
        isShortCircuit: false,
        containsNonlinear: false,
        testVoltageV: 1.0,
        testCurrentA: null,
        rejectionReason:
          'Cannot measure resistance or continuity while the circuit is energized (simulation running). Pause or Stop simulation first.',
        note: null,
        diagnostics: [],
      });
      return;
    }

    const comp = compileProjectToCircuitGraph(project, defaultRegistry);
    if (!comp.graph) {
      setImpedanceResult({
        valid: false,
        mode,
        resistanceOhms: null,
        continuity: null,
        isOpenCircuit: false,
        isShortCircuit: false,
        containsNonlinear: false,
        testVoltageV: 1.0,
        testCurrentA: null,
        rejectionReason: comp.errors.map((e) => e.message).join(' ') || 'Project graph unavailable.',
        note: null,
        diagnostics: [],
      });
      return;
    }

    setImpedanceLoading(true);
    try {
      const res = await sharedSimClient.measureImpedance(
        comp.graph,
        { componentId: probeRed.componentInstanceId, pinId: probeRed.pinId },
        { componentId: probeBlack.componentInstanceId, pinId: probeBlack.pinId },
        mode,
        { testVoltageV: 1.0, continuityThresholdOhms: 50.0, circuitEnergized: false }
      );
      setImpedanceResult(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const diagnostics = err instanceof WorkerSimulationError ? err.diagnostics : [];
      setImpedanceResult({
        valid: false,
        mode,
        resistanceOhms: null,
        continuity: null,
        isOpenCircuit: false,
        isShortCircuit: false,
        containsNonlinear: false,
        testVoltageV: 1.0,
        testCurrentA: null,
        rejectionReason: message,
        note: null,
        diagnostics,
      });
    } finally {
      setImpedanceLoading(false);
    }
  }, [workerReady, probeRed, probeBlack, mmMode, simStatus, project]);

  const ensureTransientSessionPaused = useCallback(async () => {
    if (!workerReady) return false;
    if (project.simulationSettings.mode !== 'transient') {
      setProject((prev) => ({
        ...prev,
        simulationSettings: { ...prev.simulationSettings, mode: 'transient' },
      }));
    }
    if (simStatus === 'running') {
      await sharedSimClient.pause().catch(() => undefined);
      setSimStatus('paused');
      return true;
    }
    if (simStatus === 'paused' && sharedSimClient.getActiveEpoch() > 0) {
      return true;
    }
    if (!compileResult.ok || !compileResult.graph) {
      setSimStatus('error');
      setSolverError(compileResult.errors.map((e) => e.message).join(' '));
      return false;
    }
    waveformBufferRef.current.clear();
    recentSamplesRef.current = [];
    const res = await sharedSimClient.start({
      graph: compileResult.graph,
      method: project.simulationSettings.integrationMethod ?? 'trapezoidal',
      dtS: project.simulationSettings.timestepUs / 1e6,
      autoRun: false,
    });
    pushSamplesToScope([res.initialSample]);
    setTransientSample(res.initialSample);
    setDcSolution(null);
    setSolverError(null);
    setSimStatus('paused');
    return true;
  }, [workerReady, project, simStatus, compileResult, pushSamplesToScope]);

  const handleOscilloscopeStep = useCallback(async () => {
    try {
      const ok = await ensureTransientSessionPaused();
      if (!ok) return;
      const sample = await sharedSimClient.step(project.simulationSettings.timestepUs / 1e6);
      pushSamplesToScope([sample]);
      setTransientSample(sample);
      setSolverError(null);
    } catch (err) {
      setSimStatus('error');
      setSolverError(err instanceof Error ? err.message : String(err));
    }
  }, [ensureTransientSessionPaused, project.simulationSettings.timestepUs, pushSamplesToScope]);

  const handleOscilloscopeFixedBatch = useCallback(
    async (steps: number) => {
      try {
        const ok = await ensureTransientSessionPaused();
        if (!ok) return;
        const dtS = project.simulationSettings.timestepUs / 1e6;
        const outcome = await sharedSimClient.runBatch(steps, dtS, Math.min(steps, 500));
        const samples =
          outcome.waveformSamples.length > 0 ? outcome.waveformSamples : [outcome.latestSample];
        pushSamplesToScope(samples);
        setTransientSample(outcome.latestSample);
        setSolverDiagnostics(outcome.diagnostics);
        setSolverError(null);
      } catch (err) {
        setSimStatus('error');
        setSolverError(err instanceof Error ? err.message : String(err));
      }
    },
    [ensureTransientSessionPaused, project.simulationSettings.timestepUs, pushSamplesToScope]
  );

  const handleUpdateComponentParam = useCallback(
    (instanceId: string, key: string, value: number | string | boolean) => {
      setProject((prev) => {
        const next: CircuitProjectV1 = {
          ...prev,
          components: prev.components.map((c) =>
            c.instanceId === instanceId
              ? { ...c, parameters: { ...c.parameters, [key]: value } }
              : c
          ),
        };
        if (
          workerReady &&
          (simStatus === 'running' || simStatus === 'error') &&
          next.simulationSettings.mode === 'dc'
        ) {
          void evaluateDcNow(next);
        } else if (
          workerReady &&
          (simStatus === 'running' || simStatus === 'paused') &&
          next.simulationSettings.mode === 'transient'
        ) {
          const targetComp = prev.components.find((c) => c.instanceId === instanceId);
          const resolvedUpd = targetComp
            ? resolveComponentParamUpdate(targetComp, key, value)
            : null;
          if (resolvedUpd) {
            void sharedSimClient
              .updateParameter(resolvedUpd.targetId, resolvedUpd.update)
              .then((out) => {
                setTransientSample(out.sample);
                setSolverDiagnostics(out.diagnostics);
                setSolverError(null);
              })
              .catch((err) => {
                setSolverError(err instanceof Error ? err.message : String(err));
              });
          } else {
            const comp = compileProjectToCircuitGraph(next, defaultRegistry);
            if (comp.ok && comp.graph) {
              const seq = ++simStartSeqRef.current;
              waveformBufferRef.current.clear();
              recentSamplesRef.current = [];
              setTransientSample(null);
              const dtS = next.simulationSettings.timestepUs / 1e6;
              void sharedSimClient
                .start({
                  graph: comp.graph,
                  method: next.simulationSettings.integrationMethod ?? 'trapezoidal',
                  dtS,
                  stepsPerBatch: dtS < 0.0003 ? 20 : 10,
                  maxWaveformSamples: 64,
                  tickDelayMs: 25,
                  autoRun: simStatus === 'running',
                })
                .then((r) => {
                  if (seq !== simStartSeqRef.current) return;
                  pushSamplesToScope([r.initialSample]);
                  setTransientSample(r.initialSample);
                  setSolverError(null);
                })
                .catch((err) => {
                  if (seq !== simStartSeqRef.current) return;
                  setSimStatus('error');
                  setSolverError(err instanceof Error ? err.message : String(err));
                });
            }
          }
        }
        return next;
      });
    },
    [workerReady, simStatus, evaluateDcNow]
  );

  const handleUpdateBreadboardMode = useCallback(
    (instanceId: string, railMode: string) => {
      commitProjectChange((prev) => ({
        ...prev,
        components: prev.components.map((c) =>
          c.instanceId === instanceId
            ? {
                ...c,
                parameters: { ...c.parameters, railMode },
                breadboardProfile: getDefaultBreadboardProfile(c.definitionId, railMode),
              }
            : c
        ),
      }));
    },
    [commitProjectChange]
  );

  const handleToggleInteractive = useCallback(
    (instanceId: string) => {
      const target = project.components.find((c) => c.instanceId === instanceId);
      if (!target) return;
      if (target.definitionId === 'core.spst_switch') {
        handleUpdateComponentParam(instanceId, 'closed', !target.parameters.closed);
      } else if (
        target.definitionId === 'core.push_button' ||
        target.definitionId === 'pulse.tactile_btn'
      ) {
        handleUpdateComponentParam(instanceId, 'pressed', !target.parameters.pressed);
      } else if (target.definitionId === 'pulse.wall_outlet') {
        handleUpdateComponentParam(instanceId, 'wallAcOn', !(target.parameters.wallAcOn ?? true));
      } else if (
        target.definitionId === 'pulse.main_switch' ||
        target.definitionId === 'pulse.mcb_breaker'
      ) {
        handleUpdateComponentParam(instanceId, 'closed', !(target.parameters.closed ?? true));
      } else if (
        target.definitionId === 'pulse.appliance_fan' ||
        target.definitionId === 'pulse.appliance_kettle'
      ) {
        handleUpdateComponentParam(instanceId, 'enabled', !(target.parameters.enabled ?? true));
      } else if (target.definitionId === 'pulse.ipem_plus') {
        handleUpdateComponentParam(
          instanceId,
          'cr2032Installed',
          !(target.parameters.cr2032Installed ?? true)
        );
      }
    },
    [project.components, handleUpdateComponentParam]
  );

  const selectedComponent = useMemo(
    () => project.components.find((c) => c.instanceId === selectedComponentId) ?? null,
    [project.components, selectedComponentId]
  );
  const selectedWire = useMemo(
    () => project.connections.find((w) => w.id === selectedWireId) ?? null,
    [project.connections, selectedWireId]
  );

  const operatingStates =
    transientSample?.componentStates ?? dcSolution?.componentStates ?? {};
  const terminalVoltages =
    transientSample?.terminalVoltages ?? dcSolution?.terminalVoltages ?? null;
  const wireCurrents =
    transientSample?.wireCurrents ?? dcSolution?.wireCurrents ?? null;
  const branchCurrents = dcSolution?.branchCurrents ?? null;

  // Latch physical component damage detected by Rust solver or reverse-polarity OLED excitation
  useEffect(() => {
    setProject((prev) => {
      let changed = false;
      const nextComps = prev.components.map((c) => {
        const st = operatingStates[c.instanceId];
        if (st?.kind === 'fuse' && st.blown && !c.parameters.blown) {
          changed = true;
          return { ...c, parameters: { ...c.parameters, blown: true } };
        }
        if (c.definitionId === 'pulse.ipem_plus') {
          const d17 = operatingStates[`${c.instanceId}::__ipem_d17`];
          const buck = operatingStates[`${c.instanceId}::__ipem_buck`];
          const d17Failed = Boolean(d17?.kind === 'diode' && d17.failed_open);
          const buckDestroyed = Boolean(buck?.kind === 'buck_regulator' && buck.destroyed);
          if (
            (d17Failed && !c.parameters.burnedD17) ||
            (buckDestroyed && !c.parameters.burnedAp63203)
          ) {
            changed = true;
            return {
              ...c,
              parameters: {
                ...c.parameters,
                burnedD17: Boolean(c.parameters.burnedD17) || d17Failed,
                burnedAp63203: Boolean(c.parameters.burnedAp63203) || buckDestroyed,
              },
            };
          }
        }
        if (
          c.definitionId === 'pulse.sh1106_oled' &&
          c.parameters.installed !== false &&
          c.parameters.pinSwapped === true &&
          !c.parameters.burnedOled
        ) {
          const vVcc = terminalVoltages?.[`${c.instanceId}:vcc`];
          const vGnd = terminalVoltages?.[`${c.instanceId}:gnd`];
          if (
            typeof vVcc === 'number' &&
            typeof vGnd === 'number' &&
            Math.abs(vVcc - vGnd) > 1.5
          ) {
            changed = true;
            return { ...c, parameters: { ...c.parameters, burnedOled: true } };
          }
        }
        return c;
      });
      return changed ? { ...prev, components: nextComps } : prev;
    });
  }, [operatingStates, terminalVoltages]);

  const isPulseBench = useMemo(() => isPulseV4Project(project), [project]);
  const hasLatchedBurn = useMemo(
    () =>
      project.components.some(
        (c) =>
          Boolean(c.parameters.blown) ||
          Boolean(c.parameters.burnedD17) ||
          Boolean(c.parameters.burnedAp63203) ||
          Boolean(c.parameters.burnedOled)
      ),
    [project.components]
  );

  const pulseTelemetry = useMemo(() => {
    if (!isPulseBench) return null;
    const res = evaluatePulsePeripherals(
      project,
      terminalVoltages,
      operatingStates,
      recentSamplesRef.current,
      pulseUiStateRef.current
    );
    pulseUiStateRef.current = res.nextUiState;
    return res.telemetry;
  }, [isPulseBench, project, terminalVoltages, operatingStates, waveformRevision]);

  const handleTriggerPulseButton = useCallback(
    (role: 'up' | 'select' | 'down', pressed: boolean) => {
      const btn = project.components.find(
        (c) =>
          c.definitionId === 'pulse.tactile_btn' &&
          String(c.parameters.buttonRole) === role
      );
      if (!btn) return;
      handleUpdateComponentParam(btn.instanceId, 'pressed', pressed);
    },
    [project.components, handleUpdateComponentParam]
  );

  const handleRepairBurned = useCallback(() => {
    setTransientSample(null);
    setDcSolution(null);
    setSolverError(null);
    setSolverDiagnostics([]);
    const repairedComps = project.components.map((c) => {
      const p = { ...c.parameters };
      if ('blown' in p) p.blown = false;
      if ('intact' in p && p.intact === false) p.intact = true;
      if ('burnedD17' in p) p.burnedD17 = false;
      if ('burnedAp63203' in p) p.burnedAp63203 = false;
      if ('burnedOled' in p) p.burnedOled = false;
      return { ...c, parameters: p };
    });
    const next: CircuitProjectV1 = { ...project, components: repairedComps };
    setProject(next);

    if (workerReady && simStatus === 'running' && next.simulationSettings.mode === 'dc') {
      void evaluateDcNow(next);
    } else if (
      workerReady &&
      (simStatus === 'running' || simStatus === 'paused') &&
      next.simulationSettings.mode === 'transient'
    ) {
      const comp = compileProjectToCircuitGraph(next, defaultRegistry);
      if (comp.ok && comp.graph) {
        const seq = ++simStartSeqRef.current;
        waveformBufferRef.current.clear();
        recentSamplesRef.current = [];
        const dtS = next.simulationSettings.timestepUs / 1e6;
        void sharedSimClient
          .start({
            graph: comp.graph,
            method: next.simulationSettings.integrationMethod ?? 'trapezoidal',
            dtS,
            stepsPerBatch: dtS < 0.0003 ? 20 : 10,
            maxWaveformSamples: 64,
            tickDelayMs: 25,
            autoRun: simStatus === 'running',
          })
          .then((out) => {
            if (seq !== simStartSeqRef.current) return;
            pushSamplesToScope([out.initialSample]);
            setTransientSample(out.initialSample);
            setSolverError(null);
          })
          .catch((err) => {
            if (seq !== simStartSeqRef.current) return;
            setSolverError(err instanceof Error ? err.message : String(err));
          });
      }
    }
  }, [project, workerReady, simStatus, evaluateDcNow, pushSamplesToScope]);

  const statusBanner = !workerReady
    ? workerNotice
      ? 'WORKER OFF'
      : 'CONNECTING...'
    : simStatus === 'error'
      ? 'FAULT / ERROR'
      : simStatus === 'running'
        ? project.simulationSettings.mode === 'dc'
          ? 'DC CONVERGED'
          : `TRAN ${(transientSample?.timeS ?? 0).toFixed(4)}s`
        : simStatus === 'paused'
          ? 'PAUSED'
          : 'STOPPED';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white text-slate-900">
      <StudioToolbar
        projectName={project.name}
        onRenameProject={(name) => setProject((p) => ({ ...p, name }))}
        toolMode={toolMode}
        onSetToolMode={(m) => {
          setToolMode(m);
          if (m !== 'wire') setWireStart(null);
        }}
        wireColor={wireColor}
        onSetWireColor={(color) => {
          setWireColor(color);
          if (selectedWireId) {
            commitProjectChange((prev) => ({
              ...prev,
              connections: prev.connections.map((w) =>
                w.id === selectedWireId ? { ...w, color } : w
              ),
            }));
          }
        }}
        wireKind={wireKind}
        onSetWireKind={setWireKind}
        hasSelection={Boolean(selectedComponentId || selectedWireId)}
        canRotate={Boolean(selectedComponentId)}
        onRotateSelected={handleRotateSelected}
        onDuplicateSelected={handleDuplicateSelected}
        onDeleteSelected={handleDeleteSelected}
        simStatus={simStatus}
        simMode={project.simulationSettings.mode}
        onSetSimMode={(mode) => {
          void handleStop();
          setProject((prev) => ({
            ...prev,
            simulationSettings: { ...prev.simulationSettings, mode },
          }));
        }}
        onRun={() => void handleRun()}
        onPause={() => void handlePause()}
        onStop={() => void handleStop()}
        onReset={() => void handleReset()}
        onRepairBurned={handleRepairBurned}
        showRepairBurned={isPulseBench || hasLatchedBurn}
        hasLatchedBurn={hasLatchedBurn}
        onNewProject={() => {
          void handleStop();
          setProject(createEmptyProject('Untitled Circuit'));
          if (instrumentTab === 'pulse') setInstrumentTab('multimeter');
          setSelectedComponentId(null);
          setSelectedWireId(null);
          setWireStart(null);
        }}
        onLoadPulsePreset={() => {
          void handleStop();
          setProject(createPulseV4DefaultProject());
          setInstrumentTab('pulse');
          setSelectedComponentId(null);
          setSelectedWireId(null);
          setWireStart(null);
        }}
        onSaveProject={() => {
          saveProject(project);
          setSavedProjects(listSavedProjects());
        }}
        savedProjects={savedProjects}
        onLoadProject={(id) => {
          const loaded = loadProject(id);
          if (!loaded) return;
          void handleStop();
          setProject(reconcileProjectMounts(loaded, defaultRegistry));
          setSelectedComponentId(null);
          setSelectedWireId(null);
          setWireStart(null);
        }}
        onExportJson={() => {
          const blob = new Blob([exportProjectJson(project)], {
            type: 'application/json',
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pulse.json`;
          a.click();
          URL.revokeObjectURL(url);
        }}
        onImportJson={(txt) => {
          const res = importProjectJson(txt);
          if (!res.ok) {
            setSolverError(res.errors.join(' '));
            setSimStatus('error');
            return;
          }
          void handleStop();
          setProject(reconcileProjectMounts(res.project, defaultRegistry));
          setSelectedComponentId(null);
          setSelectedWireId(null);
          setWireStart(null);
        }}
        workerReady={workerReady}
        statusBanner={statusBanner}
        showVoltageOverlay={showVoltageOverlay}
        onToggleVoltageOverlay={() => setShowVoltageOverlay((v) => !v)}
        showInstruments={instrumentsOpen}
        onToggleInstruments={() => setInstrumentsOpen((v) => !v)}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <ComponentPalette
          registry={defaultRegistry}
          onAddComponent={handleAddFromPalette}
          onActivateWireTool={() => {
            setToolMode('wire');
            setSelectedComponentId(null);
            setSelectedWireId(null);
          }}
        />

        <StudioCanvas
          project={project}
          registry={defaultRegistry}
          toolMode={toolMode}
          wireColor={wireColor}
          wireStart={wireStart}
          selectedComponentId={selectedComponentId}
          selectedWireId={selectedWireId}
          operatingStates={operatingStates}
          pulseTelemetry={pulseTelemetry}
          showVoltageOverlay={showVoltageOverlay}
          terminalVoltages={terminalVoltages}
          wireCurrents={wireCurrents}
          probeMarkers={{ red: probeRed, black: probeBlack }}
          probePickActive={probePickActive}
          onSelectComponent={setSelectedComponentId}
          onSelectWire={setSelectedWireId}
          onDropNewComponent={addComponentAt}
          onMoveComponent={handleMoveComponent}
          onTerminalClick={handleTerminalClick}
          onUpdateWireWaypoints={(wireId, waypoints) => {
            setProject((prev) => ({
              ...prev,
              connections: prev.connections.map((w) =>
                w.id === wireId ? { ...w, waypoints } : w
              ),
            }));
          }}
          onToggleInteractive={handleToggleInteractive}
        />

        <PropertyInspector
          project={project}
          registry={defaultRegistry}
          selectedComponent={selectedComponent}
          selectedWire={selectedWire}
          compileResult={compileResult}
          dcSolution={dcSolution}
          transientSample={transientSample}
          solverError={solverError}
          solverDiagnostics={solverDiagnostics}
          onUpdateComponentLabel={(instanceId, label) =>
            setProject((prev) => ({
              ...prev,
              components: prev.components.map((c) =>
                c.instanceId === instanceId ? { ...c, label } : c
              ),
            }))
          }
          onUpdateComponentParam={handleUpdateComponentParam}
          onUpdateBreadboardMode={handleUpdateBreadboardMode}
          onUpdateWire={(wireId, patch) => {
            commitProjectChange((prev) => ({
              ...prev,
              connections: prev.connections.map((w) =>
                w.id === wireId ? { ...w, ...patch } : w
              ),
            }));
          }}
          onDeleteWire={(wireId) => {
            commitProjectChange((prev) => ({
              ...prev,
              connections: prev.connections.filter((w) => w.id !== wireId),
            }));
            setSelectedWireId(null);
          }}
          onClearWireWaypoints={(wireId) => {
            setProject((prev) => ({
              ...prev,
              connections: prev.connections.map((w) =>
                w.id === wireId ? { ...w, waypoints: undefined } : w
              ),
            }));
          }}
        />
      </div>

      <InstrumentsDock
        open={instrumentsOpen}
        onToggleOpen={() => setInstrumentsOpen((v) => !v)}
        activeTab={instrumentTab}
        onChangeTab={setInstrumentTab}
        heightPx={dockHeightPx}
        onChangeHeightPx={setDockHeightPx}
        project={project}
        registry={defaultRegistry}
        simStatus={simStatus}
        simTimeS={transientSample?.timeS ?? 0}
        mmMode={mmMode}
        onChangeMmMode={(m) => {
          setMmMode(m);
          setImpedanceResult(null);
        }}
        probeRed={probeRed}
        probeBlack={probeBlack}
        probePickActive={probePickActive}
        onStartProbePick={(probe) =>
          setProbePickActive((curr) => (curr === probe ? null : probe))
        }
        onSwapProbes={() => {
          setProbeRed(probeBlack);
          setProbeBlack(probeRed);
          setImpedanceResult(null);
        }}
        onClearProbes={() => {
          setProbeRed(null);
          setProbeBlack(null);
          setProbePickActive(null);
          setImpedanceResult(null);
        }}
        selectedCurrentTarget={selectedCurrentTarget}
        onChangeCurrentTarget={setSelectedCurrentTarget}
        impedanceResult={impedanceResult}
        impedanceLoading={impedanceLoading}
        onMeasureImpedance={() => void handleMeasureImpedance()}
        onConvertWireToCurrentProbe={(wireId) => {
          commitProjectChange((prev) => ({
            ...prev,
            connections: prev.connections.map((w) =>
              w.id === wireId ? { ...w, wireKind: 'current_probe', resistanceOhms: undefined } : w
            ),
          }));
        }}
        terminalVoltages={terminalVoltages}
        wireCurrents={wireCurrents}
        branchCurrents={branchCurrents}
        operatingStates={operatingStates}
        diagnostics={solverDiagnostics}
        solverError={solverError}
        waveformBuffer={waveformBufferRef.current}
        waveformRevision={waveformRevision}
        ch1Terminal={ch1Terminal}
        ch2Terminal={ch2Terminal}
        onChangeCh1={(k) => setCh1Terminal(k)}
        onChangeCh2={(k) => setCh2Terminal(k)}
        dtS={project.simulationSettings.timestepUs / 1e6}
        onChangeDtS={(nextDtS) => {
          setProject((prev) => ({
            ...prev,
            simulationSettings: {
              ...prev.simulationSettings,
              timestepUs: Math.max(1, Math.round(nextDtS * 1e6)),
            },
          }));
        }}
        method={project.simulationSettings.integrationMethod ?? 'trapezoidal'}
        onChangeMethod={(nextMethod: IntegrationMethod) => {
          void handleStop();
          setProject((prev) => ({
            ...prev,
            simulationSettings: {
              ...prev.simulationSettings,
              integrationMethod: nextMethod,
            },
          }));
        }}
        onRunPause={() => {
          if (simStatus === 'running') {
            void handlePause();
          } else if (simStatus === 'paused') {
            void sharedSimClient.resume().then(() => setSimStatus('running'));
          } else {
            setProject((prev) => ({
              ...prev,
              simulationSettings: { ...prev.simulationSettings, mode: 'transient' },
            }));
            void handleRun();
          }
        }}
        onStep={() => void handleOscilloscopeStep()}
        onRunFixedBatch={(steps) => void handleOscilloscopeFixedBatch(steps)}
        onReset={() => void handleReset()}
        pulseTelemetry={pulseTelemetry}
        onTriggerPulseButton={handleTriggerPulseButton}
        hasLatchedBurn={hasLatchedBurn}
        onRepairBurned={handleRepairBurned}
      />
    </div>
  );
};
