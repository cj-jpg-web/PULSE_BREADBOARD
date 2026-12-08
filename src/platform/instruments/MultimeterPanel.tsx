import React, { useMemo } from 'react';
import { Activity, AlertTriangle, ArrowLeftRight, Crosshair, Volume2, ZapOff } from 'lucide-react';
import type {
  CircuitProjectV1,
  MeasurementMode,
  WireConnectionV1,
} from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';
import type {
  ComponentOperatingStateData,
  ImpedanceMeasurementData,
} from '../sim/protocol';
import type { TerminalEndpoint } from '../editor/StudioCanvas';
import { formatCurrentCompact, formatResistanceCompact } from '../editor/vizMath';

export interface MultimeterPanelProps {
  project: CircuitProjectV1;
  registry: ComponentRegistry;
  mode: MeasurementMode;
  onChangeMode: (mode: MeasurementMode) => void;
  probeRed: TerminalEndpoint | null;
  probeBlack: TerminalEndpoint | null;
  probePickActive: 'red' | 'black' | null;
  onStartProbePick: (probe: 'red' | 'black') => void;
  onSwapProbes: () => void;
  onClearProbes: () => void;
  selectedCurrentTarget: string;
  onChangeCurrentTarget: (targetKey: string) => void;
  simStatus: 'stopped' | 'running' | 'paused' | 'error';
  terminalVoltages?: Record<string, number> | null;
  wireCurrents?: Record<string, number> | null;
  branchCurrents?: Record<string, number> | null;
  operatingStates: Record<string, ComponentOperatingStateData>;
  impedanceResult: ImpedanceMeasurementData | null;
  impedanceLoading: boolean;
  onMeasureImpedance: () => void;
  onConvertWireToCurrentProbe: (wireId: string) => void;
}

interface CurrentOption {
  key: string;
  label: string;
  kind: 'component' | 'wire_ideal' | 'wire_identifiable';
  wire?: WireConnectionV1;
  currentA?: number;
}

function epKey(ep: TerminalEndpoint | null): string {
  return ep ? `${ep.componentInstanceId}:${ep.pinId}` : '';
}

export const MultimeterPanel: React.FC<MultimeterPanelProps> = ({
  project,
  registry,
  mode,
  onChangeMode,
  probeRed,
  probeBlack,
  probePickActive,
  onStartProbePick,
  onSwapProbes,
  onClearProbes,
  selectedCurrentTarget,
  onChangeCurrentTarget,
  simStatus,
  terminalVoltages,
  wireCurrents,
  branchCurrents,
  operatingStates,
  impedanceResult,
  impedanceLoading,
  onMeasureImpedance,
  onConvertWireToCurrentProbe,
}) => {
  const isEnergized = simStatus === 'running';

  const currentOptions = useMemo<CurrentOption[]>(() => {
    const opts: CurrentOption[] = [];
    for (const c of project.components) {
      const def = registry.get(c.definitionId);
      if (!def || def.category === 'breadboard' || c.definitionId === 'core.ground') continue;
      const st = operatingStates[c.instanceId];
      let currentA: number | undefined;
      if (st) {
        if (
          st.kind === 'resistor' ||
          st.kind === 'led' ||
          st.kind === 'diode' ||
          st.kind === 'zener_diode' ||
          st.kind === 'tvs_diode' ||
          st.kind === 'capacitor' ||
          st.kind === 'switch' ||
          st.kind === 'push_button'
        ) {
          currentA = st.current_a;
        } else if (st.kind === 'bjt') {
          currentA = st.ic_a;
        } else if (st.kind === 'mosfet') {
          currentA = st.id_a;
        } else if (st.kind === 'voltage_source') {
          currentA = st.delivered_current_a;
        } else if (st.kind === 'current_source') {
          currentA = st.current_a;
        }
      }
      if (currentA === undefined && branchCurrents) {
        currentA = branchCurrents[c.instanceId];
      }
      opts.push({
        key: `comp:${c.instanceId}`,
        label: `${c.label ?? c.instanceId} (${def.identity.productName})`,
        kind: 'component',
        currentA,
      });
    }
    for (const w of project.connections) {
      const wKind = w.wireKind ?? 'ideal';
      opts.push({
        key: `wire:${w.id}`,
        label: `Wire ${w.id} (${wKind})`,
        kind: wKind === 'ideal' ? 'wire_ideal' : 'wire_identifiable',
        wire: w,
        currentA: wKind === 'ideal' ? undefined : wireCurrents?.[w.id],
      });
    }
    return opts;
  }, [project.components, project.connections, registry, operatingStates, branchCurrents, wireCurrents]);

  const activeCurrentOpt =
    currentOptions.find((o) => o.key === selectedCurrentTarget) ?? currentOptions[0] ?? null;

  // Compute formatted LCD output & validation state for the active mode
  let lcdPrimary = '---';
  let lcdUnit = '';
  let lcdSub = '';
  let errorMsg: string | null = null;
  let continuityPass: boolean | null = null;

  if (mode === 'voltage') {
    lcdUnit = 'VDC';
    if (!probeRed || !probeBlack) {
      lcdSub = 'Place both Red (+) and Black (-) probes on canvas terminals.';
    } else if (epKey(probeRed) === epKey(probeBlack)) {
      lcdPrimary = 'ERR';
      errorMsg = 'Red and Black voltage probes are placed on the same terminal.';
    } else {
      const vRed = terminalVoltages?.[epKey(probeRed)];
      const vBlk = terminalVoltages?.[epKey(probeBlack)];
      if (
        typeof vRed === 'number' &&
        Number.isFinite(vRed) &&
        typeof vBlk === 'number' &&
        Number.isFinite(vBlk)
      ) {
        const dv = vRed - vBlk;
        lcdPrimary = `${dv >= 0 ? '+' : ''}${dv.toFixed(4)}`;
        lcdSub = `V(${epKey(probeRed)})=${vRed.toFixed(3)}V  −  V(${epKey(probeBlack)})=${vBlk.toFixed(3)}V`;
      } else {
        lcdPrimary = 'UNDEF';
        lcdSub = 'One or both probed terminals are floating / awaiting DC or transient solve.';
      }
    }
  } else if (mode === 'current_series') {
    lcdUnit = 'IDC';
    if (!activeCurrentOpt) {
      lcdSub = 'No branch or wire available in circuit.';
    } else if (activeCurrentOpt.kind === 'wire_ideal') {
      lcdPrimary = 'N/A';
      errorMsg =
        'Cannot invent branch current for an ideal merged-node wire. Measure a series component branch or convert this wire to a 0V Current Probe.';
    } else if (
      typeof activeCurrentOpt.currentA === 'number' &&
      Number.isFinite(activeCurrentOpt.currentA)
    ) {
      lcdPrimary = formatCurrentCompact(activeCurrentOpt.currentA);
      lcdUnit = '';
      lcdSub = `Series branch: ${activeCurrentOpt.label} (${activeCurrentOpt.currentA.toExponential(3)} A)`;
    } else {
      lcdPrimary = 'UNDEF';
      lcdSub = 'Run DC Solve or Start simulation to compute series branch current.';
    }
  } else {
    // resistance_isolated or continuity_deenergized
    lcdUnit = mode === 'resistance_isolated' ? 'Ω' : 'CONT';
    if (isEnergized) {
      lcdPrimary = 'BLOCKED';
      errorMsg =
        'Ohmmeter / Continuity test blocked while circuit is energized (RUNNING). Pause or Reset simulation to de-energize first.';
    } else if (!probeRed || !probeBlack) {
      lcdSub = 'Place Red (+) and Black (-) probes and click Measure Isolated Ω.';
    } else if (epKey(probeRed) === epKey(probeBlack)) {
      lcdPrimary = 'ERR';
      errorMsg = 'Shorted probes: Red and Black probes target the same terminal.';
    } else if (impedanceLoading) {
      lcdPrimary = '...';
      lcdSub = 'Running isolated Rust MNA test excitation...';
    } else if (impedanceResult) {
      if (!impedanceResult.valid) {
        lcdPrimary = 'ERR';
        errorMsg = impedanceResult.rejectionReason ?? 'Measurement rejected.';
      } else if (impedanceResult.isOpenCircuit || impedanceResult.resistanceOhms === null) {
        lcdPrimary = 'OL';
        lcdUnit = '';
        continuityPass = mode === 'continuity_deenergized' ? false : null;
        lcdSub = impedanceResult.note ?? 'Open circuit (no DC path between probes).';
      } else {
        lcdPrimary = formatResistanceCompact(impedanceResult.resistanceOhms);
        lcdUnit = '';
        continuityPass =
          mode === 'continuity_deenergized' ? Boolean(impedanceResult.continuity) : null;
        lcdSub =
          impedanceResult.note ??
          `MNA test excitation: V_test=${impedanceResult.testVoltageV.toFixed(1)}V`;
      }
    }
  }

  return (
    <div
      data-testid="multimeter-panel"
      className="grid h-full grid-cols-1 gap-3 p-3 md:grid-cols-12"
    >
      {/* Left: Mode selector + Probe controls */}
      <div className="flex flex-col gap-2.5 md:col-span-5">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 md:grid-cols-2">
          {(
            [
              { id: 'voltage', label: 'V DC Voltage' },
              { id: 'current_series', label: 'I Series Current' },
              { id: 'resistance_isolated', label: 'Ω Isolated Res.' },
              { id: 'continuity_deenergized', label: '🔊 Continuity' },
            ] as { id: MeasurementMode; label: string }[]
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`mm-mode-${m.id}`}
              onClick={() => onChangeMode(m.id)}
              className={`rounded-lg border px-2.5 py-1.5 text-left text-[11px] font-bold transition ${
                mode === m.id
                  ? 'border-sky-500 bg-sky-50 text-sky-900 shadow-xs'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === 'current_series' ? (
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-600">
              Series Branch / Current-Probe Target
            </label>
            <select
              data-testid="mm-current-target-select"
              value={activeCurrentOpt?.key ?? ''}
              onChange={(e) => onChangeCurrentTarget(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs text-slate-800"
            >
              {currentOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
            {activeCurrentOpt?.kind === 'wire_ideal' && activeCurrentOpt.wire && (
              <button
                type="button"
                data-testid="mm-convert-wire-probe"
                onClick={() => onConvertWireToCurrentProbe(activeCurrentOpt.wire!.id)}
                className="w-full rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                Insert 0V Current Probe on {activeCurrentOpt.wire.id}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wide text-slate-600">
                Canvas Probes
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="mm-swap-probes"
                  onClick={onSwapProbes}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeftRight className="h-3 w-3" /> Swap
                </button>
                <button
                  type="button"
                  onClick={onClearProbes}
                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                data-testid="mm-pick-red"
                onClick={() => onStartProbePick('red')}
                className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-left text-[11px] font-semibold ${
                  probePickActive === 'red'
                    ? 'border-red-500 bg-red-100 text-red-950 ring-1 ring-red-400'
                    : 'border-red-200 bg-white text-red-800 hover:bg-red-50'
                }`}
              >
                <span className="truncate font-mono">
                  + {probeRed ? epKey(probeRed) : 'Pick Red'}
                </span>
                <Crosshair className="h-3.5 w-3.5 shrink-0" />
              </button>
              <button
                type="button"
                data-testid="mm-pick-black"
                onClick={() => onStartProbePick('black')}
                className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-left text-[11px] font-semibold ${
                  probePickActive === 'black'
                    ? 'border-slate-900 bg-slate-200 text-slate-950 ring-1 ring-slate-600'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span className="truncate font-mono">
                  - {probeBlack ? epKey(probeBlack) : 'Pick Black'}
                </span>
                <Crosshair className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>

            {(mode === 'resistance_isolated' || mode === 'continuity_deenergized') && (
              <button
                type="button"
                data-testid="mm-run-impedance"
                onClick={onMeasureImpedance}
                disabled={impedanceLoading}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <ZapOff className="h-3.5 w-3.5" />
                {impedanceLoading
                  ? 'Exciting passive network...'
                  : mode === 'resistance_isolated'
                    ? 'Measure Isolated Ω (1V Test)'
                    : 'Run De-energized Continuity (<50 Ω)'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right: Digital LCD & Safety Banner */}
      <div className="flex flex-col justify-between gap-2 md:col-span-7">
        <div
          data-testid="multimeter-lcd"
          className="flex flex-col justify-between rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-emerald-300 shadow-inner"
        >
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              PULSE Digital Multimeter · {mode.replace('_', ' ')}
            </span>
            {continuityPass !== null && (
              <span
                data-testid="multimeter-continuity"
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-extrabold ${
                  continuityPass
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-slate-800 text-slate-400'
                }`}
              >
                <Volume2 className="h-3 w-3" />
                {continuityPass ? 'BEEP / PASS (<50Ω)' : 'NO CONTINUITY'}
              </span>
            )}
          </div>

          <div className="my-2 flex items-baseline justify-end gap-2 font-mono">
            <span
              data-testid="multimeter-value"
              className={`text-3xl font-extrabold tracking-tight ${
                errorMsg ? 'text-rose-400' : 'text-emerald-300'
              }`}
            >
              {lcdPrimary}
            </span>
            {lcdUnit && <span className="text-sm font-bold text-emerald-500">{lcdUnit}</span>}
          </div>

          <div className="truncate font-mono text-[11px] text-slate-400">{lcdSub}</div>
        </div>

        {errorMsg && (
          <div
            data-testid="multimeter-error"
            className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>
    </div>
  );
};
