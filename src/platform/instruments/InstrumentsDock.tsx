import React from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Cpu,
  Gauge,
  Waves,
} from 'lucide-react';
import type { CircuitProjectV1, MeasurementMode } from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';
import type {
  ComponentOperatingStateData,
  ImpedanceMeasurementData,
  IntegrationMethod,
  SolverDiagnostic,
} from '../sim/protocol';
import type { WaveformRingBuffer } from '../sim/waveformBuffer';
import type { TerminalEndpoint } from '../editor/StudioCanvas';
import { formatCurrentCompact } from '../editor/vizMath';
import { MultimeterPanel } from './MultimeterPanel';
import { OscilloscopePanel } from './OscilloscopePanel';
import { PulsePeripheralsPanel } from './PulsePeripheralsPanel';
import { isPulseV4Project } from '../pulse/defaultPulseProject';
import type { PulsePeripheralTelemetry } from '../pulse/pulseTelemetryTypes';

export type InstrumentTab = 'pulse' | 'multimeter' | 'oscilloscope' | 'diagnostics';

interface InstrumentsDockProps {
  open: boolean;
  onToggleOpen: () => void;
  activeTab: InstrumentTab;
  onChangeTab: (tab: InstrumentTab) => void;
  heightPx: number;
  onChangeHeightPx: (h: number) => void;

  project: CircuitProjectV1;
  registry: ComponentRegistry;
  simStatus: 'stopped' | 'running' | 'paused' | 'error';
  simTimeS: number;

  // Multimeter props
  mmMode: MeasurementMode;
  onChangeMmMode: (mode: MeasurementMode) => void;
  probeRed: TerminalEndpoint | null;
  probeBlack: TerminalEndpoint | null;
  probePickActive: 'red' | 'black' | null;
  onStartProbePick: (probe: 'red' | 'black') => void;
  onSwapProbes: () => void;
  onClearProbes: () => void;
  selectedCurrentTarget: string;
  onChangeCurrentTarget: (targetKey: string) => void;
  impedanceResult: ImpedanceMeasurementData | null;
  impedanceLoading: boolean;
  onMeasureImpedance: () => void;
  onConvertWireToCurrentProbe: (wireId: string) => void;

  // Solved telemetry
  terminalVoltages?: Record<string, number> | null;
  wireCurrents?: Record<string, number> | null;
  branchCurrents?: Record<string, number> | null;
  operatingStates: Record<string, ComponentOperatingStateData>;
  diagnostics: SolverDiagnostic[];
  solverError: string | null;

  // Oscilloscope props
  waveformBuffer: WaveformRingBuffer;
  waveformRevision: number;
  ch1Terminal: string;
  ch2Terminal: string;
  onChangeCh1: (termKey: string) => void;
  onChangeCh2: (termKey: string) => void;
  dtS: number;
  onChangeDtS: (dt: number) => void;
  method: IntegrationMethod;
  onChangeMethod: (method: IntegrationMethod) => void;
  onRunPause: () => void;
  onStep: () => void;
  onRunFixedBatch: (steps: number) => void;
  onReset: () => void;

  // PULSE v4 peripheral telemetry
  pulseTelemetry?: PulsePeripheralTelemetry | null;
  onTriggerPulseButton?: (role: 'up' | 'select' | 'down', pressed: boolean) => void;
  hasLatchedBurn?: boolean;
  onRepairBurned?: () => void;
}

export const InstrumentsDock: React.FC<InstrumentsDockProps> = ({
  open,
  onToggleOpen,
  activeTab,
  onChangeTab,
  heightPx,
  onChangeHeightPx,
  project,
  registry,
  simStatus,
  simTimeS,
  mmMode,
  onChangeMmMode,
  probeRed,
  probeBlack,
  probePickActive,
  onStartProbePick,
  onSwapProbes,
  onClearProbes,
  selectedCurrentTarget,
  onChangeCurrentTarget,
  impedanceResult,
  impedanceLoading,
  onMeasureImpedance,
  onConvertWireToCurrentProbe,
  terminalVoltages,
  wireCurrents,
  branchCurrents,
  operatingStates,
  diagnostics,
  solverError,
  waveformBuffer,
  waveformRevision,
  ch1Terminal,
  ch2Terminal,
  onChangeCh1,
  onChangeCh2,
  dtS,
  onChangeDtS,
  method,
  onChangeMethod,
  onRunPause,
  onStep,
  onRunFixedBatch,
  onReset,
  pulseTelemetry,
  onTriggerPulseButton,
  hasLatchedBurn = false,
  onRepairBurned,
}) => {
  const isPulseBench = isPulseV4Project(project);
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = heightPx;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(190, Math.min(440, startH - (ev.clientY - startY)));
      onChangeHeightPx(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <section
      data-testid="instruments-dock"
      className="z-20 shrink-0 border-t border-slate-200 bg-white shadow-[0_-4px_12px_rgba(15,23,42,0.06)]"
    >
      {/* Top Drag Handle & Tabs */}
      {open && (
        <div
          onMouseDown={startResize}
          title="Drag to resize instruments dock"
          className="h-1.5 w-full cursor-row-resize bg-slate-100 hover:bg-sky-200"
        />
      )}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1">
        <div className="flex items-center gap-1">
          {isPulseBench && (
            <button
              type="button"
              data-testid="tab-pulse-monitor"
              onClick={() => {
                if (!open) onToggleOpen();
                onChangeTab('pulse');
              }}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold ${
                open && activeTab === 'pulse'
                  ? 'bg-emerald-700 text-white'
                  : 'text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" /> PULSE Monitor
            </button>
          )}
          <button
            type="button"
            data-testid="tab-multimeter"
            onClick={() => {
              if (!open) onToggleOpen();
              onChangeTab('multimeter');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold ${
              open && activeTab === 'multimeter'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" /> Multimeter
          </button>
          <button
            type="button"
            data-testid="tab-oscilloscope"
            onClick={() => {
              if (!open) onToggleOpen();
              onChangeTab('oscilloscope');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold ${
              open && activeTab === 'oscilloscope'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Waves className="h-3.5 w-3.5" /> Oscilloscope
          </button>
          <button
            type="button"
            data-testid="tab-diagnostics"
            onClick={() => {
              if (!open) onToggleOpen();
              onChangeTab('diagnostics');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold ${
              open && activeTab === 'diagnostics'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Activity className="h-3.5 w-3.5" /> Telemetry & Diagnostics ({diagnostics.length})
          </button>
        </div>

        <button
          type="button"
          data-testid="dock-collapse-btn"
          onClick={onToggleOpen}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
        >
          {open ? (
            <>
              Hide <ChevronDown className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              Show Instruments <ChevronUp className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {open && (
        <div style={{ height: heightPx }} className="overflow-y-auto">
          {activeTab === 'pulse' && pulseTelemetry && (
            <PulsePeripheralsPanel
              telemetry={pulseTelemetry}
              simStatus={simStatus}
              onTriggerButton={onTriggerPulseButton ?? (() => undefined)}
              hasLatchedBurn={hasLatchedBurn}
              onRepairBurned={onRepairBurned ?? (() => undefined)}
            />
          )}

          {activeTab === 'multimeter' && (
            <MultimeterPanel
              project={project}
              registry={registry}
              mode={mmMode}
              onChangeMode={onChangeMmMode}
              probeRed={probeRed}
              probeBlack={probeBlack}
              probePickActive={probePickActive}
              onStartProbePick={onStartProbePick}
              onSwapProbes={onSwapProbes}
              onClearProbes={onClearProbes}
              selectedCurrentTarget={selectedCurrentTarget}
              onChangeCurrentTarget={onChangeCurrentTarget}
              simStatus={simStatus}
              terminalVoltages={terminalVoltages}
              wireCurrents={wireCurrents}
              branchCurrents={branchCurrents}
              operatingStates={operatingStates}
              impedanceResult={impedanceResult}
              impedanceLoading={impedanceLoading}
              onMeasureImpedance={onMeasureImpedance}
              onConvertWireToCurrentProbe={onConvertWireToCurrentProbe}
            />
          )}

          {activeTab === 'oscilloscope' && (
            <OscilloscopePanel
              project={project}
              registry={registry}
              waveformBuffer={waveformBuffer}
              waveformRevision={waveformRevision}
              simStatus={simStatus}
              simTimeS={simTimeS}
              ch1Terminal={ch1Terminal}
              ch2Terminal={ch2Terminal}
              onChangeCh1={onChangeCh1}
              onChangeCh2={onChangeCh2}
              dtS={dtS}
              onChangeDtS={onChangeDtS}
              method={method}
              onChangeMethod={onChangeMethod}
              onRunPause={onRunPause}
              onStep={onStep}
              onRunFixedBatch={onRunFixedBatch}
              onReset={onReset}
            />
          )}

          {activeTab === 'diagnostics' && (
            <div data-testid="diagnostics-table-panel" className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-slate-600">
                  Branch & Wire Telemetry
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="px-2 py-1">Entity</th>
                        <th className="px-2 py-1">State / Current</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {Object.entries(operatingStates).map(([cid, st]) => {
                        let summary: string = st.kind;
                        if ('current_a' in st && typeof st.current_a === 'number') {
                          summary = `I=${formatCurrentCompact(st.current_a)}`;
                        } else if (st.kind === 'voltage_source') {
                          summary = `V=${st.voltage_v.toFixed(2)}V, I=${formatCurrentCompact(st.delivered_current_a)}`;
                        }
                        if (st.kind === 'capacitor') {
                          summary = `V=${st.voltage_v.toFixed(3)}V, ${formatCurrentCompact(st.current_a)}`;
                        } else if (st.kind === 'bjt') {
                          summary = `${st.region} · Ic=${formatCurrentCompact(st.ic_a)}, Ib=${formatCurrentCompact(st.ib_a)}`;
                        } else if (st.kind === 'mosfet') {
                          summary = `${st.region} · Id=${formatCurrentCompact(st.id_a)}, Vgs=${st.vgs_v.toFixed(2)}V`;
                        }
                        return (
                          <tr key={cid}>
                            <td className="px-2 py-1 font-bold text-slate-800">{cid}</td>
                            <td className="px-2 py-1 text-slate-700">{summary}</td>
                          </tr>
                        );
                      })}
                      {wireCurrents &&
                        Object.entries(wireCurrents).map(([wid, iA]) => (
                          <tr key={`w:${wid}`}>
                            <td className="px-2 py-1 text-sky-800">wire:{wid}</td>
                            <td className="px-2 py-1 text-slate-700">I={formatCurrentCompact(iA)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-slate-600">
                  Solver Diagnostics ({diagnostics.length})
                </div>
                {solverError && (
                  <div className="flex items-start gap-1.5 rounded border border-rose-200 bg-rose-50 p-2 text-xs text-rose-900">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                    <span>{solverError}</span>
                  </div>
                )}
                <div className="max-h-44 space-y-1 overflow-y-auto">
                  {diagnostics.length === 0 ? (
                    <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-500">
                      No solver diagnostics emitted.
                    </div>
                  ) : (
                    diagnostics.map((d, idx) => (
                      <div
                        key={`${d.code}-${idx}`}
                        className={`rounded border px-2 py-1 text-[11px] ${
                          d.severity === 'error'
                            ? 'border-rose-200 bg-rose-50 text-rose-900'
                            : d.severity === 'warning'
                              ? 'border-amber-200 bg-amber-50 text-amber-900'
                              : 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="font-mono font-bold">[{d.code}]</span> {d.message}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
