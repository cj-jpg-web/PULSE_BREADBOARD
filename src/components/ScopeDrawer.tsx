import React from 'react';
import { Activity, AlertTriangle, BookOpen, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { SimFaultState, SimResult } from '../engine/types';

interface ScopeDrawerProps {
  open: boolean;
  state: SimFaultState;
  res: SimResult;
  onClose: () => void;
  onPatch: (patch: Partial<SimFaultState>) => void;
  onResetNominal: () => void;
  onShowBasis: (basisId: string) => void;
}

export const ScopeDrawer: React.FC<ScopeDrawerProps> = ({
  open,
  state,
  res,
  onClose,
  onPatch,
  onResetNominal,
  onShowBasis,
}) => {
  if (!open) return null;

  const W = 540;
  const H = 165;
  const PL = 42;
  const PR = 42;
  const PT = 14;
  const PB = 22;
  const PW = W - PL - PR;
  const PH = H - PT - PB;

  const yMaxA = Math.max(10, Math.ceil(res.hotPlugD17PeakA / 2) * 2 + 2);
  const vMax = 16;

  const toX = (tMs: number) => PL + (tMs / 5.0) * PW;
  const toYA = (amps: number) => PT + PH - Math.min(1, Math.max(0, amps / yMaxA)) * PH;
  const toYV = (volts: number) => PT + PH - Math.min(1, Math.max(0, volts / vMax)) * PH;

  const ptsI = res.waveformInrush
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.tMs).toFixed(1)} ${toYA(p.iD17).toFixed(1)}`)
    .join(' ');

  const ptsV = res.waveformInrush
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${toX(p.tMs).toFixed(1)} ${toYV(p.vCap).toFixed(1)}`)
    .join(' ');

  const limit5Y = toYA(5.0);

  return (
    <section className="z-30 shrink-0 border-t border-slate-300 bg-white px-4 py-2.5 shadow-[0_-4px_14px_rgba(15,23,42,0.06)]">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-sky-600" />
          <span className="text-xs font-bold text-slate-900">
            Transient Oscilloscope &amp; Netlist Diagnostics
          </span>
          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
            dt = 10 µs ODE • {state.simRunning ? 'RUNNING' : 'PAUSED'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onResetNominal}
            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-3 w-3" /> Reset Nominal
          </button>
          <button
            onClick={onClose}
            className="rounded border border-slate-200 p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
        <div className="md:col-span-5 rounded-lg border border-slate-200 bg-slate-50/70 p-2">
          <div className="mb-1 flex items-center justify-between px-1 text-[10px] font-semibold text-slate-600">
            <div className="flex items-center gap-3">
              <span className="text-sky-700">
                I_inrush peak: <b className="font-mono">{res.hotPlugD17PeakA.toFixed(2)} A</b>
              </span>
              <span className="text-emerald-700">
                V_C1: <b className="font-mono">{res.vProtected12.toFixed(2)} V</b>
              </span>
              <span className="text-slate-600">
                I²t: <b className="font-mono">{res.d17I2t.toFixed(4)} A²s</b>
              </span>
            </div>
            <button
              onClick={() => onShowBasis('d17_inrush')}
              className="inline-flex items-center gap-1 text-sky-700 hover:underline"
            >
              <BookOpen className="h-3 w-3" /> Basis
            </button>
          </div>

          <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-slate-200 bg-white">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const y = PT + PH * (1 - f);
              const valA = (yMaxA * f).toFixed(0);
              const valV = (vMax * f).toFixed(0);
              return (
                <g key={`h-${f}`}>
                  <line x1={PL} y1={y} x2={PL + PW} y2={y} stroke="#e2e8f0" strokeWidth={0.8} />
                  <text x={PL - 5} y={y + 3} textAnchor="end" fontSize="8.5" fill="#0284c7" fontFamily="monospace">
                    {valA}A
                  </text>
                  <text x={PL + PW + 5} y={y + 3} textAnchor="start" fontSize="8.5" fill="#059669" fontFamily="monospace">
                    {valV}V
                  </text>
                </g>
              );
            })}

            {[0, 1, 2, 3, 4, 5].map((ms) => {
              const x = toX(ms);
              return (
                <g key={`v-${ms}`}>
                  <line x1={x} y1={PT} x2={x} y2={PT + PH} stroke="#e2e8f0" strokeWidth={0.8} />
                  <text x={x} y={H - 6} textAnchor="middle" fontSize="8.5" fill="#64748b" fontFamily="monospace">
                    {ms}ms
                  </text>
                </g>
              );
            })}

            <line x1={PL} y1={limit5Y} x2={PL + PW} y2={limit5Y} stroke="#dc2626" strokeWidth={1.1} strokeDasharray="4 3" />
            <text x={PL + PW - 4} y={limit5Y - 4} textAnchor="end" fontSize="8.5" fontWeight="700" fill="#dc2626">
              D17 I_FSM Max = 5.0 A
            </text>

            <path d={ptsV} fill="none" stroke="#10b981" strokeWidth={1.8} />
            <path d={ptsI} fill="none" stroke={res.hotPlugD17PeakA > 5.0 ? '#dc2626' : '#0284c7'} strokeWidth={2} />
          </svg>
        </div>

        <div className="md:col-span-7 flex flex-col justify-between gap-2">
          <div className="max-h-[145px] space-y-1.5 overflow-y-auto pr-1">
            {res.diagnostics.map((d) => {
              const sevClass =
                d.severity === 'burn'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : d.severity === 'crit'
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : d.severity === 'warn'
                      ? 'border-orange-200 bg-orange-50 text-orange-900'
                      : 'border-emerald-200 bg-emerald-50/70 text-emerald-900';
              return (
                <div key={d.id} className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${sevClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-bold">
                      {d.severity === 'ok' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                      )}
                      {d.title}
                    </span>
                    {d.basisId && (
                      <button
                        onClick={() => onShowBasis(d.basisId!)}
                        className="shrink-0 rounded border border-current/25 bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold hover:bg-white"
                      >
                        Basis
                      </button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[10.5px] opacity-90">{d.detail}</p>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200 pt-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Quick Lab:</span>
            <button
              onClick={() => onPatch({ rLimMode: '0r_short' })}
              className="rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
            >
              0 Ω Surge (Burn D17)
            </button>
            <button
              onClick={() => onPatch({ switchType: 'spst', switchClosed: false, plugFlipped: true })}
              className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100"
            >
              SPST + Flip Plug
            </button>
            <button
              onClick={() => onPatch({ pcfVariant: 'pcf8574at_0x3c' })}
              className="rounded border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 hover:bg-orange-100"
            >
              0x3C I2C Clash
            </button>
            <button
              onClick={() => onPatch({ ctClampWiring: 'l_plus_n' })}
              className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-200"
            >
              L+N CT Cancel
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
