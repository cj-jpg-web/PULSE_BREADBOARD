import React from 'react';
import { BookOpen, X } from 'lucide-react';
import { BASIS_DB } from '../engine/basis';

interface BasisModalProps {
  basisId: string | null;
  onClose: () => void;
}

export const BasisModal: React.FC<BasisModalProps> = ({ basisId, onClose }) => {
  if (!basisId || !BASIS_DB[basisId]) return null;
  const b = BASIS_DB[basisId];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-300 bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3.5 flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <div className="mb-1 inline-flex items-center gap-1.5 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-700">
              <BookOpen className="h-3 w-3" /> {b.category}
            </div>
            <h2 className="text-base font-bold text-slate-900">{b.title}</h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-800"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Official Source / Datasheet / Schematic
            </div>
            <p className="text-xs font-medium text-slate-800">{b.source}</p>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Governing Formula / Limit
            </div>
            <code className="block font-mono text-xs text-emerald-900">{b.formulaOrSpec}</code>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-700">
            {b.explanation}
          </div>
        </div>
      </div>
    </div>
  );
};
