import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CircuitProjectV1,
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
  ParameterUpdateInput,
  SolverDiagnostic,
  TransientSampleData,
} from '../sim/protocol';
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

export const CircuitStudioShell: React.FC<CircuitStudioShellProps> = () => {
  const [project, setProject] = useState<CircuitProjectV1>(() =>
    createEmptyProject('Untitled Circuit')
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
    try {
      const res = await sharedSimClient.start({
        graph: compileResult.graph,
        method: project.simulationSettings.integrationMethod ?? 'trapezoidal',
        dtS: project.simulationSettings.timestepUs / 1e6,
        stepsPerBatch: 10,
        maxWaveformSamples: 64,
        tickDelayMs: 25,
        autoRun: true,
      });
      setTransientSample(res.initialSample);
      setDcSolution(null);
      setSolverError(null);
      setSolverDiagnostics([]);
      setSimStatus('running');
    } catch (err) {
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
    setSimStatus('stopped');
    setDcSolution(null);
    setTransientSample(null);
    setSolverError(null);
    setSolverDiagnostics([]);
  }, [project.simulationSettings.mode]);

  const handleReset = useCallback(async () => {
    if (project.simulationSettings.mode === 'transient' && simStatus !== 'stopped') {
      try {
        const res = await sharedSimClient.reset();
        setTransientSample(res.initialSample);
        setSimStatus('paused');
        setSolverError(null);
        return;
      } catch {
        // Fall through to stopped reset
      }
    }
    await handleStop();
  }, [project.simulationSettings.mode, simStatus, handleStop]);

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
    [wireStart, wireColor, wireKind, commitProjectChange]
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
          const rustUpd = toRustParameterUpdate(key, value);
          if (rustUpd) {
            void sharedSimClient
              .updateParameter(instanceId, rustUpd)
              .then((out) => {
                setTransientSample(out.sample);
                setSolverDiagnostics(out.diagnostics);
                setSolverError(null);
              })
              .catch((err) => {
                setSolverError(err instanceof Error ? err.message : String(err));
              });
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
      } else if (target.definitionId === 'core.push_button') {
        handleUpdateComponentParam(instanceId, 'pressed', !target.parameters.pressed);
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
        onNewProject={() => {
          void handleStop();
          setProject(createEmptyProject('Untitled Circuit'));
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
    </div>
  );
};
