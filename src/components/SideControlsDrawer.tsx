import React from 'react';
import { BookOpen, SlidersHorizontal, X } from 'lucide-react';
import { SimFaultState, SimResult } from '../engine/types';
import { PartId } from './ComponentPopover';

interface SideControlsDrawerProps {
  open: boolean;
  state: SimFaultState;
  res: SimResult;
  onClose: () => void;
  onPatch: (patch: Partial<SimFaultState>) => void;
  onSelectPart: (part: PartId) => void;
  onShowBasis: (basisId: string) => void;
}

export const SideControlsDrawer: React.FC<SideControlsDrawerProps> = ({
  open,
  state,
  res,
  onClose,
  onPatch,
  onSelectPart,
  onShowBasis,
}) => {
  if (!open) return null;

  return (
    <aside className="fixed right-3 top-14 z-30 flex max-h-[calc(100vh-4.5rem)] w-72 flex-col rounded-xl border border-slate-300 bg-white/98 shadow-xl backdrop-blur">
      <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-sky-600" />
          <span className="text-xs font-bold text-slate-900">Quick Lab &amp; Telemetry</span>
        </div>
        <button
          onClick={onClose}
          className="rounded border border-slate-200 p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="space-y-3 overflow-y-auto p-3 text-xs">
        {/* Live Telemetry Summary */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[10.5px] text-slate-700">
          <div className="flex justify-between">
            <span>IPEM DC_IN:</span>
            <b className="text-slate-900">{res.vProtected12.toFixed(2)} V</b>
          </div>
          <div className="flex justify-between">
            <span>AP63203 +3V3:</span>
            <b className="text-slate-900">{res.v3v3Rail.toFixed(2)} V</b>
          </div>
          <div className="flex justify-between">
            <span>D17 Peak Surge:</span>
            <b className={res.hotPlugD17PeakA > 5 ? 'text-rose-700' : 'text-emerald-700'}>
              {res.hotPlugD17PeakA.toFixed(2)} A / 5.0 A
            </b>
          </div>
          <div className="flex justify-between">
            <span>Total Power:</span>
            <b className="text-slate-900">{res.measuredWTotal.toFixed(0)} W</b>
          </div>
        </div>

        {/* Mains & Switch */}
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <span>Zone 1 • Mains &amp; Switch</span>
            <button onClick={() => onSelectPart('breaker')} className="text-sky-700 hover:underline">
              Inspect
            </button>
          </div>
          <label className="flex items-center justify-between">
            <span>Wall AC ({state.gridVoltage} V)</span>
            <input
              type="checkbox"
              checked={state.wallAcOn}
              onChange={(e) => onPatch({ wallAcOn: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Switch Closed</span>
            <input
              type="checkbox"
              checked={state.switchClosed}
              onChange={(e) => onPatch({ switchClosed: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>Flip Wall Plug (L↔N)</span>
            <input
              type="checkbox"
              checked={state.plugFlipped}
              onChange={(e) => onPatch({ plugFlipped: e.target.checked })}
            />
          </label>
          <div className="flex gap-1 pt-1">
            {(['dpst', 'spst'] as const).map((sw) => (
              <button
                key={sw}
                onClick={() => onPatch({ switchType: sw })}
                className={`flex-1 rounded border py-1 text-[10.5px] font-bold ${
                  state.switchType === sw
                    ? 'border-sky-600 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {sw.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* BB1 Inrush Protection */}
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
            <span>Zone 2 • BB1 R_lim</span>
            <button onClick={() => onShowBasis('d17_inrush')} className="inline-flex items-center gap-0.5 text-sky-700 hover:underline">
              <BookOpen className="h-2.5 w-2.5" /> Basis
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {[
              { id: '2r2', label: '2.2 Ω (Spec)' },
              { id: '0r_short', label: '0 Ω (Burn!)' },
              { id: '2k2_wrong', label: '2.2 kΩ (UVLO)' },
              { id: 'open', label: 'Open' },
            ].map((o) => (
              <button
                key={o.id}
                onClick={() => onPatch({ rLimMode: o.id as SimFaultState['rLimMode'] })}
                className={`rounded border py-1 text-[10px] font-semibold ${
                  state.rLimMode === o.id
                    ? o.id === '2r2'
                      ? 'border-sky-600 bg-sky-50 text-sky-800'
                      : 'border-rose-500 bg-rose-50 text-rose-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        {/* UI Bus */}
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            UI • BB2 &amp; BB3
          </div>
          <label className="flex items-center justify-between">
            <span>Swap OLED Pin 1/2 (Destruct!)</span>
            <input
              type="checkbox"
              checked={state.oledPinSwapped}
              onChange={(e) => onPatch({ oledPinSwapped: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between">
            <span>PCF8574AT (0x3C Clash)</span>
            <input
              type="checkbox"
              checked={state.pcfVariant === 'pcf8574at_0x3c'}
              onChange={(e) =>
                onPatch({ pcfVariant: e.target.checked ? 'pcf8574at_0x3c' : 'pcf8574t_0x20' })
              }
            />
          </label>
          <label className="flex items-center justify-between">
            <span>R1–R3 10 kΩ Pull-Ups</span>
            <input
              type="checkbox"
              checked={state.rPullupsPresent}
              onChange={(e) => onPatch({ rPullupsPresent: e.target.checked })}
            />
          </label>
        </div>

        {/* Stage 3 Loads */}
        <div className="space-y-1.5 rounded-lg border border-slate-200 p-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Stage 3 • Loads &amp; CTs
          </div>
          <div className="grid grid-cols-2 gap-1">
            {[
              { id: 'idle', label: 'Idle (0 W)' },
              { id: 'fan', label: 'Fan (65 W)' },
              { id: 'kettle', label: 'Kettle (1250 W)' },
              { id: 'both', label: 'Both (1315 W)' },
            ].map((l) => (
              <button
                key={l.id}
                onClick={() => onPatch({ loadPreset: l.id as SimFaultState['loadPreset'] })}
                className={`rounded border py-1 text-[10px] font-semibold ${
                  state.loadPreset === l.id
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
};
