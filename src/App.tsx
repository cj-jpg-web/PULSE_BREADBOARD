import { useState } from 'react';
import { CircuitBoard, Cpu } from 'lucide-react';
import { LegacyPulseApp } from './LegacyPulseApp';
import { CircuitStudioShell } from './platform/studio/CircuitStudioShell';

export type AppMode = 'studio' | 'legacy-pulse';

interface AppProps {
  initialMode?: AppMode;
}

export function App({ initialMode = 'studio' }: AppProps) {
  const [mode, setMode] = useState<AppMode>(initialMode);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-white text-slate-900">
      <nav
        aria-label="Platform Mode Switcher"
        className="z-50 flex h-10 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-3"
      >
        <div className="flex items-center gap-2">
          <span className="text-xs font-extrabold tracking-tight text-slate-900">
            PULSE Platform
          </span>
          <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500">
            {mode === 'studio' ? 'Circuit Studio' : 'Legacy PULSE v4'}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
          <button
            type="button"
            onClick={() => setMode('studio')}
            aria-pressed={mode === 'studio'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              mode === 'studio'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" /> Circuit Studio
          </button>
          <button
            type="button"
            onClick={() => setMode('legacy-pulse')}
            aria-pressed={mode === 'legacy-pulse'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
              mode === 'legacy-pulse'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <CircuitBoard className="h-3.5 w-3.5" /> Legacy PULSE v4
          </button>
        </div>
      </nav>

      <div className="min-h-0 flex-1 overflow-hidden">
        {mode === 'studio' ? (
          <CircuitStudioShell onOpenLegacyPulse={() => setMode('legacy-pulse')} />
        ) : (
          <LegacyPulseApp />
        )}
      </div>
    </div>
  );
}

export default App;
