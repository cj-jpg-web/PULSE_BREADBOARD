import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert, Trash2 } from 'lucide-react';
import type {
  CircuitProjectV1,
  ComponentDefinition,
  PlacedComponentV1,
  WireConnectionV1,
} from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';
import type {
  ComponentOperatingStateData,
  DcSolutionData,
  SolverDiagnostic,
  TransientSampleData,
} from '../sim/protocol';
import type { GraphCompileResult } from './graphCompiler';
import { getDefaultBreadboardProfile, isBreadboardDefinition } from './geometry';
import { PULSE_DEF_PHOTO_MAP } from '../pulse/pulseAssets';
import { STUDIO_WIRE_COLORS } from './StudioToolbar';

interface PropertyInspectorProps {
  project: CircuitProjectV1;
  registry: ComponentRegistry;
  selectedComponent: PlacedComponentV1 | null;
  selectedWire: WireConnectionV1 | null;
  compileResult: GraphCompileResult;
  dcSolution: DcSolutionData | null;
  transientSample: TransientSampleData | null;
  solverError: string | null;
  solverDiagnostics: SolverDiagnostic[];
  onUpdateComponentLabel: (instanceId: string, label: string) => void;
  onUpdateComponentParam: (
    instanceId: string,
    key: string,
    value: number | string | boolean
  ) => void;
  onUpdateBreadboardMode: (instanceId: string, railMode: string) => void;
  onUpdateWire: (wireId: string, patch: Partial<WireConnectionV1>) => void;
  onDeleteWire: (wireId: string) => void;
  onClearWireWaypoints: (wireId: string) => void;
}

export const PropertyInspector: React.FC<PropertyInspectorProps> = ({
  project,
  registry,
  selectedComponent,
  selectedWire,
  compileResult,
  dcSolution,
  transientSample,
  solverError,
  solverDiagnostics,
  onUpdateComponentLabel,
  onUpdateComponentParam,
  onUpdateBreadboardMode,
  onUpdateWire,
  onDeleteWire,
  onClearWireWaypoints,
}) => {
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [paramError, setParamError] = useState<string | null>(null);

  useEffect(() => {
    setDraftValues({});
    setParamError(null);
  }, [selectedComponent?.instanceId]);

  const terminalVoltages =
    transientSample?.terminalVoltages ?? dcSolution?.terminalVoltages ?? {};
  const componentStates =
    transientSample?.componentStates ?? dcSolution?.componentStates ?? {};
  const wireCurrents =
    transientSample?.wireCurrents ?? dcSolution?.wireCurrents ?? {};

  if (selectedWire) {
    const solvedCurrent = wireCurrents[selectedWire.id];
    const wKind = selectedWire.wireKind ?? 'ideal';

    return (
      <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white p-3.5 text-xs">
        <div className="mb-3 border-b border-slate-200 pb-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-700">
            Selected Wire
          </div>
          <h3 className="font-mono text-sm font-bold text-slate-900">{selectedWire.id}</h3>
          <div className="mt-1 font-mono text-[11px] text-slate-600">
            {selectedWire.from.componentInstanceId}:{selectedWire.from.pinId} →{' '}
            {selectedWire.to.componentInstanceId}:{selectedWire.to.pinId}
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Wire Color
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STUDIO_WIRE_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onUpdateWire(selectedWire.id, { color: c.id })}
                  className={`h-5 w-5 rounded-full border ${
                    selectedWire.color === c.id
                      ? 'border-slate-900 ring-2 ring-sky-400'
                      : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: c.id }}
                  title={c.name}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Electrical Wire Model
            </label>
            <select
              value={wKind}
              onChange={(e) =>
                onUpdateWire(selectedWire.id, {
                  wireKind: e.target.value as WireConnectionV1['wireKind'],
                  resistanceOhms:
                    e.target.value === 'resistive'
                      ? selectedWire.resistanceOhms ?? 0.05
                      : undefined,
                })
              }
              className="w-full rounded-md border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-800"
            >
              <option value="ideal">Ideal Copper (Merged Node)</option>
              <option value="resistive">Resistive Trace (Identifiable Current)</option>
              <option value="current_probe">0V Series Current Probe</option>
            </select>
          </div>

          {wKind === 'resistive' && (
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Wire Resistance (Ω)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.001"
                value={selectedWire.resistanceOhms ?? 0.05}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    onUpdateWire(selectedWire.id, { resistanceOhms: val });
                  }
                }}
                className="w-full rounded-md border border-slate-200 px-2 py-1 font-mono text-xs"
              />
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Wire Current Measurement
            </div>
            {wKind === 'ideal' ? (
              <p className="mt-1 text-[11px] text-slate-600">
                Ideal copper wires merge into equipotential nodes via Union-Find. Switch wire
                model to <b>Resistive Trace</b> or <b>0V Current Probe</b> for identifiable
                individual wire current.
              </p>
            ) : solvedCurrent !== undefined ? (
              <div className="mt-1 font-mono text-xs font-bold text-emerald-700">
                I = {(solvedCurrent * 1000).toFixed(3)} mA ({solvedCurrent.toFixed(6)} A)
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-slate-500">Run simulation to compute wire current.</p>
            )}
          </div>

          {selectedWire.waypoints && selectedWire.waypoints.length > 0 && (
            <button
              type="button"
              onClick={() => onClearWireWaypoints(selectedWire.id)}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Reset Wire Bend / Straighten
            </button>
          )}

          <button
            type="button"
            onClick={() => onDeleteWire(selectedWire.id)}
            className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete Wire
          </button>
        </div>
      </aside>
    );
  }

  if (selectedComponent) {
    const def: ComponentDefinition | undefined = registry.get(selectedComponent.definitionId);
    const opState: ComponentOperatingStateData | undefined =
      componentStates[selectedComponent.instanceId];

    if (!def) return null;

    const commitNumericParam = (key: string, rawStr: string) => {
      const parsed = Number(rawStr);
      const nextParams = { ...selectedComponent.parameters, [key]: parsed };
      const check = registry.validateParameters(def.id, nextParams);
      if (!check.ok) {
        setParamError(check.errors.join(' '));
        return;
      }
      setParamError(null);
      onUpdateComponentParam(selectedComponent.instanceId, key, parsed);
    };

    return (
      <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white p-3.5 text-xs">
        <div className="mb-3 border-b border-slate-200 pb-2.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700">
              {def.category}
            </span>
            <div className="flex items-center gap-1">
              {def.identity.verificationStatus === 'legacy_unverified' && (
                <span
                  data-testid="inspector-unverified-badge"
                  title="Hardware pinout & ratings carried from legacy PULSE repository; unverified against physical bench Rev 1.2606.104P."
                  className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-900"
                >
                  Legacy Unverified
                </span>
              )}
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                {selectedComponent.rotationDeg}°
              </span>
            </div>
          </div>
          <h3 className="mt-0.5 text-sm font-bold text-slate-900">
            {def.identity.productName}
          </h3>
          <div className="font-mono text-[10.5px] text-slate-500">
            ID: {selectedComponent.instanceId} • ({selectedComponent.x}, {selectedComponent.y})
          </div>
          {PULSE_DEF_PHOTO_MAP[def.id] && (
            <div className="mt-2 flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5">
              <img
                src={PULSE_DEF_PHOTO_MAP[def.id]}
                alt={def.identity.productName}
                className="max-h-20 w-auto object-contain"
              />
            </div>
          )}
        </div>

        {/* Editable Label */}
        <div className="mb-3">
          <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Reference Designator / Label
          </label>
          <input
            type="text"
            value={selectedComponent.label ?? selectedComponent.instanceId}
            onChange={(e) =>
              onUpdateComponentLabel(selectedComponent.instanceId, e.target.value)
            }
            className="w-full rounded-md border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900"
          />
        </div>

        {/* Editable Parameters */}
        {def.parameters.length > 0 && (
          <div className="mb-3 space-y-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Electrical Parameters
            </div>

            {def.parameters.map((spec) => {
              const val =
                selectedComponent.parameters[spec.key] !== undefined
                  ? selectedComponent.parameters[spec.key]
                  : spec.defaultValue;

              if (typeof spec.defaultValue === 'boolean') {
                return (
                  <label
                    key={spec.key}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                  >
                    <span className="font-semibold text-slate-800">{spec.label}</span>
                    <input
                      type="checkbox"
                      data-param-key={spec.key}
                      checked={Boolean(val)}
                      onChange={(e) =>
                        onUpdateComponentParam(
                          selectedComponent.instanceId,
                          spec.key,
                          e.target.checked
                        )
                      }
                    />
                  </label>
                );
              }

              if (spec.options && spec.options.length > 0) {
                return (
                  <div key={spec.key}>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                      {spec.label}
                    </label>
                    <select
                      aria-label={spec.label}
                      data-param-key={spec.key}
                      value={String(val)}
                      onChange={(e) => {
                        if (isBreadboardDefinition(def.id) && spec.key === 'railMode') {
                          onUpdateBreadboardMode(
                            selectedComponent.instanceId,
                            e.target.value
                          );
                        } else {
                          onUpdateComponentParam(
                            selectedComponent.instanceId,
                            spec.key,
                            e.target.value
                          );
                        }
                      }}
                      className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-800"
                    >
                      {spec.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }

              const inputStr = draftValues[spec.key] ?? String(val);

              return (
                <div key={spec.key}>
                  <div className="mb-1 flex items-center justify-between">
                    <label
                      htmlFor={`param-${spec.key}`}
                      className="text-[11px] font-semibold text-slate-700"
                    >
                      {spec.label}
                    </label>
                    {spec.unit && (
                      <span className="font-mono text-[10px] text-slate-400">{spec.unit}</span>
                    )}
                  </div>
                  <input
                    id={`param-${spec.key}`}
                    data-param-key={spec.key}
                    aria-label={spec.label}
                    type="number"
                    step={spec.step ?? 'any'}
                    value={inputStr}
                    onChange={(e) => {
                      const nextStr = e.target.value;
                      setDraftValues((prev) => ({ ...prev, [spec.key]: nextStr }));
                      commitNumericParam(spec.key, nextStr);
                    }}
                    className="w-full rounded-md border border-slate-200 px-2 py-1 font-mono text-xs text-slate-900 focus:border-sky-500 focus:outline-none"
                  />
                  {spec.key === 'wiperPosition' && (
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={Number(val)}
                      onChange={(e) => {
                        const num = Number(e.target.value);
                        setDraftValues((prev) => ({ ...prev, [spec.key]: String(num) }));
                        commitNumericParam(spec.key, String(num));
                      }}
                      className="mt-1 w-full accent-sky-600"
                    />
                  )}
                </div>
              );
            })}

            {paramError && (
              <div className="rounded-md border border-rose-300 bg-rose-50 px-2 py-1.5 text-[11px] font-medium text-rose-700">
                {paramError}
              </div>
            )}
          </div>
        )}

        {/* Breadboard active rail summary */}
        {isBreadboardDefinition(def.id) && (
          <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
            <div className="font-bold text-slate-800">Active Profile</div>
            <div className="mt-0.5 font-mono text-[10.5px]">
              {(() => {
                const prof =
                  selectedComponent.breadboardProfile ??
                  getDefaultBreadboardProfile(
                    def.id,
                    String(selectedComponent.parameters.railMode ?? '')
                  );
                return `${prof.columns} cols • ${prof.railSegmentation.kind}`;
              })()}
            </div>
          </div>
        )}

        {/* Solved Operating State from Rust Engine */}
        {opState && (
          <div
            data-testid="inspector-operating-state"
            className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5"
          >
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-800">
              Solved Operating Point (Rust MNA)
            </div>
            <div className="space-y-0.5 font-mono text-[11px] text-emerald-950">
              {'voltage_drop_v' in opState && typeof opState.voltage_drop_v === 'number' && (
                <div>ΔV = {opState.voltage_drop_v.toFixed(4)} V</div>
              )}
              {'voltage_v' in opState && typeof opState.voltage_v === 'number' && (
                <div>V = {opState.voltage_v.toFixed(4)} V</div>
              )}
              {'junction_voltage_v' in opState && (
                <div>V_j = {opState.junction_voltage_v.toFixed(4)} V</div>
              )}
              {'current_a' in opState && (
                <div>
                  I = {(opState.current_a * 1000).toFixed(3)} mA ({opState.current_a.toFixed(6)} A)
                </div>
              )}
              {'delivered_current_a' in opState && (
                <div>I_out = {(opState.delivered_current_a * 1000).toFixed(3)} mA</div>
              )}
              {'power_w' in opState && (
                <div>P = {(opState.power_w * 1000).toFixed(2)} mW</div>
              )}
              {'region' in opState && opState.region && (
                <div data-testid="inspector-diode-region">
                  Region: {opState.region}
                </div>
              )}
              {'clamping' in opState && (
                <div>Clamping: {opState.clamping ? 'ACTIVE' : 'Standby'}</div>
              )}
              {opState.kind === 'bjt' && (
                <>
                  <div>V_BE = {opState.vbe_v.toFixed(4)} V | V_BC = {opState.vbc_v.toFixed(4)} V</div>
                  <div>V_CE = {opState.vce_v.toFixed(4)} V</div>
                  <div>I_C = {(opState.ic_a * 1000).toFixed(3)} mA</div>
                  <div>I_B = {(opState.ib_a * 1000).toFixed(4)} mA | I_E = {(opState.ie_a * 1000).toFixed(3)} mA</div>
                </>
              )}
              {opState.kind === 'mosfet' && (
                <>
                  <div>V_GS = {opState.vgs_v.toFixed(4)} V | V_DS = {opState.vds_v.toFixed(4)} V</div>
                  <div>I_D = {(opState.id_a * 1000).toFixed(3)} mA | I_S = {(opState.is_a * 1000).toFixed(3)} mA</div>
                  <div>I_G = {opState.ig_a.toExponential(2)} A | I_bd = {(opState.body_diode_current_a * 1000).toFixed(3)} mA</div>
                  <div>g_m = {(opState.gm_s * 1000).toFixed(2)} mS | g_ds = {(opState.gds_s * 1000).toFixed(3)} mS</div>
                  {opState.region === 'saturation' && (
                    <div className="text-[10px] text-sky-800">(Active current-source region)</div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Pin Table */}
        {def.footprint.pins.length > 0 && (
          <div className="mb-3">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Terminals &amp; Node Voltages
            </div>
            <div className="space-y-1">
              {def.footprint.pins.map((pin) => {
                const key = `${selectedComponent.instanceId}:${pin.id}`;
                const mount = selectedComponent.pinMounts?.[pin.id];
                const vNode = terminalVoltages[key];
                return (
                  <div
                    key={pin.id}
                    className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10.5px]"
                  >
                    <div>
                      <span className="font-bold text-slate-800">{pin.id}</span>
                      {mount && (
                        <span className="ml-1.5 text-emerald-700">
                          @{mount.boardInstanceId}:{mount.holeId}
                        </span>
                      )}
                    </div>
                    <span className="text-slate-700">
                      {vNode !== undefined ? `${vNode.toFixed(3)} V` : '—'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Model Fidelity & Limitations */}
        <div className="mt-auto rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Model Fidelity
            </span>
            <span className="rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-sky-800">
              {def.electrical.fidelityClass}
            </span>
          </div>
          <ul className="space-y-1 text-[10.5px] text-slate-600">
            {def.electrical.limitations.map((lim, idx) => (
              <li key={idx}>• {lim}</li>
            ))}
          </ul>
        </div>
      </aside>
    );
  }

  // Default overview when nothing selected
  const allIssues = [
    ...compileResult.errors.map((e) => ({
      id: `${e.code}-${e.message}`,
      sev: 'error' as const,
      msg: e.message,
    })),
    ...(solverError
      ? [{ id: 'solver-err', sev: 'error' as const, msg: solverError }]
      : []),
    ...solverDiagnostics.map((d, i) => ({
      id: `${d.code}-${i}`,
      sev: d.severity,
      msg: d.message,
    })),
  ];

  return (
    <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-slate-200 bg-white p-3.5 text-xs">
      <div className="mb-3 border-b border-slate-200 pb-2.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Circuit Inspector
        </div>
        <h3 className="text-sm font-bold text-slate-900">{project.name}</h3>
        <div className="mt-1 font-mono text-[11px] text-slate-500">
          {project.components.length} components • {project.connections.length} wires
        </div>
      </div>

      <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        <div className="mb-1 flex items-center gap-1 font-bold text-slate-800">
          <Info className="h-3.5 w-3.5 text-sky-600" /> Quick Controls
        </div>
        <ul className="space-y-1">
          <li>• Drag components onto the 2.54 mm grid or breadboard holes.</li>
          <li>• Switch to <b>Wire</b> mode and click pins/holes to connect.</li>
          <li>• Press <b>R</b> to rotate selected part; <b>Del</b> to remove.</li>
        </ul>
      </div>

      <div className="space-y-1.5">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
          Topology &amp; Solver Diagnostics
        </div>

        {allIssues.length === 0 ? (
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {dcSolution?.converged || transientSample
              ? 'Circuit converged with zero errors.'
              : 'Ready. Press Run to evaluate electrical graph.'}
          </div>
        ) : (
          allIssues.map((iss) => (
            <div
              key={iss.id}
              data-testid="diagnostic-item"
              className={`flex items-start gap-1.5 rounded-lg border p-2 text-[11px] ${
                iss.sev === 'error'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : iss.sev === 'warning'
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
              }`}
            >
              {iss.sev === 'error' ? (
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              )}
              <span>{iss.msg}</span>
            </div>
          ))
        )}
      </div>
    </aside>
  );
};
