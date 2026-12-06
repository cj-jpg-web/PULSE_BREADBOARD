import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Cpu, Layers, ShieldCheck, Wrench } from 'lucide-react';
import type { EngineStatus } from '../schema/types';
import { getWasmEngineStatus, sharedSimClient } from '../sim/wasmBridge';

declare global {
  interface Window {
    __PULSE_SIM_BRIDGE__?: typeof sharedSimClient;
  }
}

interface CircuitStudioShellProps {
  onOpenLegacyPulse: () => void;
}

export const CircuitStudioShell: React.FC<CircuitStudioShellProps> = ({
  onOpenLegacyPulse,
}) => {
  const [status, setStatus] = useState<EngineStatus | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__PULSE_SIM_BRIDGE__ = sharedSimClient;
    }
    let cancelled = false;
    getWasmEngineStatus()
      .then((res) => {
        if (!cancelled) {
          setStatus(res);
          setWorkerError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setWorkerError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="cad-grid flex h-full w-full items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-4xl space-y-5 rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-sky-700">
              <Cpu className="h-3.5 w-3.5" /> Milestone 1.3 • WASM &amp; Worker Runtime
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              Circuit Studio — Universal Electronics Platform
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Browser-first workspace running the Rust MNA DC &amp; RC transient engine inside a
              dedicated WebAssembly Web Worker. Interactive editor &amp; instruments follow in M1.4–M1.5.
            </p>
          </div>

          <button
            onClick={onOpenLegacyPulse}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
          >
            Open Legacy PULSE v4 Bench <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Rust/WASM Worker Handshake Card */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <ShieldCheck className="h-4 w-4 text-emerald-600" /> Rust / WASM Web Worker Status
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                status
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : workerError
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-slate-300 bg-white text-slate-600'
              }`}
            >
              {status ? 'CONNECTED' : workerError ? 'UNAVAILABLE IN ENV' : 'CONNECTING...'}
            </span>
          </div>

          {status ? (
            <div className="grid grid-cols-2 gap-3 font-mono text-xs text-slate-700 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-400">ENGINE</div>
                <div className="font-bold text-slate-900">{status.engineName}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-400">VERSION / STAGE</div>
                <div className="font-bold text-slate-900">
                  v{status.engineVersion} ({status.stage})
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-400">PROJECT SCHEMA</div>
                <div className="font-bold text-slate-900">v{status.schemaVersion}</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                <div className="text-[10px] text-slate-400">MNA SOLVER</div>
                <div className="font-bold text-emerald-700">
                  {status.mnaSolverReady ? 'READY IN WORKER' : 'PENDING'}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-600">
              {workerError
                ? `Worker notice: ${workerError}`
                : 'Initializing Rust WebAssembly simulation worker...'}
            </p>
          )}
        </div>

        {/* M1.3 Scope & Next Milestones */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Verified through M1.3
            </div>
            <ul className="space-y-1 text-xs text-slate-600">
              <li>• M1.1: Repository transition, legacy mode switch &amp; project schema</li>
              <li>• M1.2: Authoritative circuit graph, MNA DC, Shockley LED &amp; RC transient</li>
              <li>• M1.3: Stateful WASM API, deterministic Web Worker clock &amp; live updates</li>
              <li>• M1.3: Configurable breadboard profiles &amp; real-browser verification</li>
            </ul>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Wrench className="h-4 w-4 text-sky-600" /> Next Up: M1.4 – M1.6 (Milestone 1)
            </div>
            <ul className="space-y-1 text-xs text-slate-600">
              <li>• M1.4: Universal Component Registry &amp; drag/drop breadboard editor</li>
              <li>• M1.5: Physics-driven visuals, Multimeter, 2-Ch Scope &amp; JSON I/O</li>
              <li>• M1.6: End-to-end BUILD → CONNECT → RUN → MEASURE → SAVE verification</li>
            </ul>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-slate-400" /> Architecture documented in{' '}
            <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-700">
              docs/ARCHITECTURE.md
            </code>
          </span>
          <span>No backend required for core local simulation</span>
        </div>
      </div>
    </div>
  );
};
