import React, { useState } from 'react';
import {
  Activity,
  Cable,
  CheckCircle2,
  ChevronDown,
  Eye,
  Maximize2,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import { SimFaultState, SimResult } from '../engine/types';
import { ViewOptions, ZoomZone } from './UnifiedCanvas';

export const WIRE_COLORS = [
  { id: '#dc2626', name: 'Red (+/L)' },
  { id: '#1e293b', name: 'Black (GND)' },
  { id: '#2563eb', name: 'Blue (N)' },
  { id: '#0284c7', name: 'Cyan (SCL)' },
  { id: '#9333ea', name: 'Purple (SDA)' },
  { id: '#059669', name: 'Green (P0)' },
  { id: '#ea580c', name: 'Orange (P1)' },
  { id: '#d97706', name: 'Amber (AC)' },
];

interface TopSimBarProps {
  state: SimFaultState;
  res: SimResult;
  zoomZone: ZoomZone;
  viewOpts: ViewOptions;
  wireColor: string;
  wireStartLabel: string | null;
  selectedWireId: string | null;
  onSetWireColor: (color: string) => void;
  onDeleteSelectedWire: () => void;
  onStripWires: () => void;
  onRestoreWires: () => void;
  onToggleSim: () => void;
  onSelectZoom: (zone: ZoomZone) => void;
  onSetViewOpts: (next: ViewOptions) => void;
  onRepair: () => void;
  onResetNominal: () => void;
}

const ZOOM_ZONES: { id: ZoomZone; label: string }[] = [
  { id: 'all', label: 'Whole Circuit (Fit All)' },
  { id: 'hv', label: 'Zone 1 • Wall Plug + WAGO + 3W Tx' },
  { id: 'bb1', label: 'Zone 2 • UPS + BB1 Protection' },
  { id: 'ipem', label: 'Core • DitroniX IPEM Plus' },
  { id: 'ui', label: 'UI • BB2 (OLED) + BB3 (Buttons)' },
  { id: 'cts', label: 'Stage 3 • Utility + TRS + CTs' },
];

export const TopSimBar: React.FC<TopSimBarProps> = ({
  state,
  res,
  zoomZone,
  viewOpts,
  wireColor,
  wireStartLabel,
  selectedWireId,
  onSetWireColor,
  onDeleteSelectedWire,
  onStripWires,
  onRestoreWires,
  onToggleSim,
  onSelectZoom,
  onSetViewOpts,
  onRepair,
  onResetNominal,
}) => {
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [focusMenuOpen, setFocusMenuOpen] = useState(false);
  const [colorMenuOpen, setColorMenuOpen] = useState(false);

  const hasBurn = res.diagnostics.some((d) => d.severity === 'burn');
  const hasCrit = res.diagnostics.some((d) => d.severity === 'crit');
  const faultCount = res.diagnostics.filter((d) => d.severity !== 'ok').length;
  const anyBurned =
    state.burnedD17 ||
    state.burnedAp63203 ||
    state.burnedOled ||
    state.blownF1 ||
    state.blownFAc ||
    state.blownFMainL ||
    state.blownFMainN;

  const badgeClass = hasBurn
    ? 'border-rose-300 bg-rose-50 text-rose-700'
    : hasCrit
      ? 'border-amber-300 bg-amber-50 text-amber-800'
      : faultCount > 0
        ? 'border-orange-300 bg-orange-50 text-orange-800'
        : 'border-emerald-300 bg-emerald-50 text-emerald-700';

  const statusText = !state.simRunning
    ? 'STOPPED'
    : hasBurn
      ? `HARDWARE BURN (${faultCount})`
      : faultCount > 0
        ? `${faultCount} NOTICE${faultCount > 1 ? 'S' : ''}`
        : `NOMINAL • ${res.measuredWTotal.toFixed(0)} W`;

  const activeZoomLabel = ZOOM_ZONES.find((z) => z.id === zoomZone)?.label.split('•')[0].trim() ?? 'Fit All';

  return (
    <header className="relative z-40 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {/* Left: Brand + Sim + Status + Wiring State */}
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs font-extrabold text-sky-700">
            P4
          </div>
          <div>
            <h1 className="text-xs font-bold leading-tight text-slate-900">
              PULSE v4 Interactive Bench
            </h1>
            <p className="text-[10px] leading-tight text-slate-500">
              {wireStartLabel
                ? `Wiring from ${wireStartLabel} → click destination socket (Esc cancels)`
                : 'Click any hole/pin to wire • Click component for photo & specs'}
            </p>
          </div>
        </div>

        <div className="mx-0.5 h-5 w-px bg-slate-200" />

        <button
          onClick={onToggleSim}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
            state.simRunning
              ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
              : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
          }`}
        >
          {state.simRunning ? (
            <>
              <Square className="h-3 w-3 fill-current" /> Stop Sim
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" /> Start Sim
            </>
          )}
        </button>

        <button
          onClick={() =>
            onSetViewOpts({ ...viewOpts, showDiagnostics: !viewOpts.showDiagnostics })
          }
          title="Click to toggle docked Scope & Diagnostics"
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${badgeClass}`}
        >
          {faultCount > 0 ? (
            <ShieldAlert className="h-3.5 w-3.5" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          {statusText}
        </button>

        {anyBurned && (
          <button
            onClick={onRepair}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
          >
            <Wrench className="h-3 w-3" /> Repair Burned
          </button>
        )}
      </div>

      {/* Right: Wire Color / Edit Tools + Focus + Display + Reset */}
      <div className="relative flex items-center gap-1.5">
        {selectedWireId && (
          <button
            onClick={onDeleteSelectedWire}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            title="Remove selected wire (Del)"
          >
            <Trash2 className="h-3.5 w-3.5" /> Unplug Wire
          </button>
        )}

        {/* Wire Color Palette Picker */}
        <div className="relative">
          <button
            onClick={() => {
              setColorMenuOpen((v) => !v);
              setFocusMenuOpen(false);
              setViewMenuOpen(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            title="Active jumper wire color & wiring presets"
          >
            <span className="h-3 w-3 rounded-full border border-white ring-1 ring-slate-300" style={{ backgroundColor: wireColor }} />
            <Cable className="h-3.5 w-3.5 text-slate-500" />
            <span>Wire</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {colorMenuOpen && (
            <div
              className="absolute right-0 top-10 z-50 w-56 rounded-xl border border-slate-300 bg-white p-2.5 shadow-xl"
              onMouseLeave={() => setColorMenuOpen(false)}
            >
              <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Jumper Color (Applies to New / Selected)
              </div>
              <div className="mb-2.5 grid grid-cols-4 gap-1.5">
                {WIRE_COLORS.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => onSetWireColor(c.id)}
                    title={c.name}
                    className={`flex h-7 items-center justify-center rounded-md border ${
                      wireColor === c.id ? 'border-slate-900 ring-1 ring-slate-900' : 'border-slate-200'
                    }`}
                  >
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: c.id }} />
                  </button>
                ))}
              </div>
              <div className="space-y-1 border-t border-slate-200 pt-2">
                <button
                  onClick={() => {
                    onStripWires();
                    setColorMenuOpen(false);
                  }}
                  className="w-full rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-rose-800 hover:bg-rose-100"
                >
                  Strip All Wires (Practice Mode)
                </button>
                <button
                  onClick={() => {
                    onRestoreWires();
                    setColorMenuOpen(false);
                  }}
                  className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-left text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Restore Default Working Bench
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Focus Zone Selector */}
        <div className="relative">
          <button
            onClick={() => {
              setFocusMenuOpen((v) => !v);
              setViewMenuOpen(false);
              setColorMenuOpen(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Maximize2 className="h-3.5 w-3.5 text-slate-500" />
            <span>Focus: {activeZoomLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {focusMenuOpen && (
            <div
              className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-slate-300 bg-white p-1.5 shadow-xl"
              onMouseLeave={() => setFocusMenuOpen(false)}
            >
              {ZOOM_ZONES.map((z) => {
                const active = zoomZone === z.id;
                return (
                  <button
                    key={z.id}
                    onClick={() => {
                      onSelectZoom(z.id);
                      setFocusMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium ${
                      active ? 'bg-sky-50 font-bold text-sky-800' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{z.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          onClick={() => onSelectZoom('all')}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
        >
          Fit All
        </button>

        {/* Display Settings */}
        <div className="relative">
          <button
            onClick={() => {
              setViewMenuOpen((v) => !v);
              setFocusMenuOpen(false);
              setColorMenuOpen(false);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              viewMenuOpen || viewOpts.showSideControls || viewOpts.showDiagnostics
                ? 'border-sky-500 bg-sky-50 text-sky-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Eye className="h-3.5 w-3.5" /> Display
            <ChevronDown className="h-3.5 w-3.5 opacity-60" />
          </button>

          {viewMenuOpen && (
            <div
              className="absolute right-0 top-10 z-50 w-64 rounded-xl border border-slate-300 bg-white p-3 shadow-xl"
              onMouseLeave={() => setViewMenuOpen(false)}
            >
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Panels &amp; Overlays
              </div>
              <div className="space-y-2 text-xs text-slate-700">
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50">
                  <span>Show Side Controls</span>
                  <input
                    type="checkbox"
                    checked={viewOpts.showSideControls}
                    onChange={(e) => onSetViewOpts({ ...viewOpts, showSideControls: e.target.checked })}
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50">
                  <span className="inline-flex items-center gap-1">
                    <Activity className="h-3 w-3 text-sky-600" /> Scope &amp; Diagnostics
                  </span>
                  <input
                    type="checkbox"
                    checked={viewOpts.showDiagnostics}
                    onChange={(e) => onSetViewOpts({ ...viewOpts, showDiagnostics: e.target.checked })}
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50">
                  <span>Show Component Labels</span>
                  <input
                    type="checkbox"
                    checked={viewOpts.showLabels}
                    onChange={(e) => onSetViewOpts({ ...viewOpts, showLabels: e.target.checked })}
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50">
                  <span>Breadboard Continuity Hover</span>
                  <input
                    type="checkbox"
                    checked={viewOpts.showContinuity}
                    onChange={(e) => onSetViewOpts({ ...viewOpts, showContinuity: e.target.checked })}
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          onClick={onResetNominal}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          title="Reset all faults & restore working wires"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset
        </button>
      </div>
    </header>
  );
};
