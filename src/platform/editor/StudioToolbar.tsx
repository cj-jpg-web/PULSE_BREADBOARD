import React, { useRef, useState } from 'react';
import {
  Activity,
  Cable,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  MousePointer2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Save,
  Square,
  Trash2,
  Upload,
  Wrench,
  Cpu,
} from 'lucide-react';
import type { SavedProjectRecord } from '../projects/projectStorage';

export const STUDIO_WIRE_COLORS = [
  { id: '#dc2626', name: 'Red (+)' },
  { id: '#1e293b', name: 'Black (GND)' },
  { id: '#2563eb', name: 'Blue (-)' },
  { id: '#0284c7', name: 'Cyan' },
  { id: '#9333ea', name: 'Purple' },
  { id: '#059669', name: 'Green' },
  { id: '#ea580c', name: 'Orange' },
  { id: '#d97706', name: 'Amber' },
];

export type StudioToolMode = 'select' | 'wire';
export type SimRunStatus = 'stopped' | 'running' | 'paused' | 'error';

interface StudioToolbarProps {
  projectName: string;
  onRenameProject: (name: string) => void;
  toolMode: StudioToolMode;
  onSetToolMode: (mode: StudioToolMode) => void;
  wireColor: string;
  onSetWireColor: (color: string) => void;
  wireKind: 'ideal' | 'resistive' | 'current_probe';
  onSetWireKind: (kind: 'ideal' | 'resistive' | 'current_probe') => void;
  hasSelection: boolean;
  canRotate: boolean;
  onRotateSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  simStatus: SimRunStatus;
  simMode: 'dc' | 'transient';
  onSetSimMode: (mode: 'dc' | 'transient') => void;
  onRun: () => void;
  onPause: () => void;
  onStop: () => void;
  onReset: () => void;
  onNewProject: () => void;
  onLoadPulsePreset?: () => void;
  onRepairBurned?: () => void;
  showRepairBurned?: boolean;
  hasLatchedBurn?: boolean;
  onSaveProject: () => void;
  savedProjects: SavedProjectRecord[];
  onLoadProject: (id: string) => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  workerReady: boolean;
  statusBanner: string;
  showVoltageOverlay: boolean;
  onToggleVoltageOverlay: () => void;
  showInstruments: boolean;
  onToggleInstruments: () => void;
}

export const StudioToolbar: React.FC<StudioToolbarProps> = ({
  projectName,
  onRenameProject,
  toolMode,
  onSetToolMode,
  wireColor,
  onSetWireColor,
  wireKind,
  onSetWireKind,
  hasSelection,
  canRotate,
  onRotateSelected,
  onDuplicateSelected,
  onDeleteSelected,
  simStatus,
  simMode,
  onSetSimMode,
  onRun,
  onPause,
  onStop,
  onReset,
  onNewProject,
  onLoadPulsePreset,
  onRepairBurned,
  showRepairBurned = false,
  hasLatchedBurn = false,
  onSaveProject,
  savedProjects,
  onLoadProject,
  onExportJson,
  onImportJson,
  workerReady,
  statusBanner,
  showVoltageOverlay,
  onToggleVoltageOverlay,
  showInstruments,
  onToggleInstruments,
}) => {
  const [loadMenuOpen, setLoadMenuOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const badgeCls =
    simStatus === 'error'
      ? 'border-rose-300 bg-rose-50 text-rose-700'
      : simStatus === 'running'
        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
        : simStatus === 'paused'
          ? 'border-amber-300 bg-amber-50 text-amber-800'
          : 'border-slate-300 bg-slate-50 text-slate-700';

  return (
    <header className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-1.5">
      {/* Left: Project Name & Tool Modes */}
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="text"
          aria-label="Project Name"
          value={projectName}
          onChange={(e) => onRenameProject(e.target.value)}
          className="w-40 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-slate-900 focus:border-sky-500 focus:bg-white focus:outline-none"
        />

        <div className="mx-0.5 h-5 w-px bg-slate-200" />

        <button
          type="button"
          onClick={() => onSetToolMode('select')}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${
            toolMode === 'select'
              ? 'border-sky-600 bg-sky-50 text-sky-800'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <MousePointer2 className="h-3.5 w-3.5" /> Select
        </button>

        <button
          type="button"
          onClick={() => onSetToolMode('wire')}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${
            toolMode === 'wire'
              ? 'border-sky-600 bg-sky-50 text-sky-800'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Cable className="h-3.5 w-3.5" /> Wire
        </button>

        {/* Wire color swatches */}
        <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1">
          {STUDIO_WIRE_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={c.name}
              onClick={() => onSetWireColor(c.id)}
              className={`h-3.5 w-3.5 rounded-full border transition ${
                wireColor === c.id ? 'scale-110 border-slate-900 ring-1 ring-sky-500' : 'border-white'
              }`}
              style={{ backgroundColor: c.id }}
            />
          ))}
          <select
            aria-label="Wire Model"
            value={wireKind}
            onChange={(e) =>
              onSetWireKind(e.target.value as 'ideal' | 'resistive' | 'current_probe')
            }
            className="ml-1 rounded border border-slate-200 bg-white px-1 py-0.5 text-[10.5px] font-semibold text-slate-700"
          >
            <option value="ideal">Ideal</option>
            <option value="resistive">Resistive</option>
            <option value="current_probe">Probe</option>
          </select>
        </div>

        <div className="mx-0.5 h-5 w-px bg-slate-200" />

        <button
          type="button"
          disabled={!canRotate}
          onClick={onRotateSelected}
          title="Rotate 90° (R)"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <RotateCw className="h-3.5 w-3.5" /> Rotate
        </button>

        <button
          type="button"
          disabled={!canRotate}
          onClick={onDuplicateSelected}
          title="Duplicate Selected"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          disabled={!hasSelection}
          onClick={onDeleteSelected}
          title="Delete Selected (Del)"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
      </div>

      {/* Center: Simulation Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Analysis Mode"
          value={simMode}
          onChange={(e) => onSetSimMode(e.target.value as 'dc' | 'transient')}
          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700"
        >
          <option value="dc">DC Operating Point</option>
          <option value="transient">RC Transient</option>
        </select>

        <button
          type="button"
          disabled={!workerReady}
          onClick={onRun}
          className="inline-flex items-center gap-1 rounded-md border border-emerald-600 bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          <Play className="h-3 w-3 fill-current" /> Run
        </button>

        <button
          type="button"
          disabled={simStatus !== 'running'}
          onClick={onPause}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Pause className="h-3 w-3" /> Pause
        </button>

        <button
          type="button"
          disabled={simStatus === 'stopped'}
          onClick={onStop}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <Square className="h-3 w-3 fill-current" /> Stop
        </button>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-3 w-3" /> Reset
        </button>

        {showRepairBurned && onRepairBurned && (
          <button
            type="button"
            data-testid="btn-repair-burned"
            onClick={onRepairBurned}
            title="Replace / Repair Burned Components (F1, D17, AP63203, OLED)"
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-bold ${
              hasLatchedBurn
                ? 'border-rose-500 bg-rose-600 text-white hover:bg-rose-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Wrench className="h-3 w-3" /> Repair Burned
          </button>
        )}

        <span
          data-testid="sim-status-badge"
          className={`rounded-md border px-2 py-1 font-mono text-[11px] font-bold ${badgeCls}`}
        >
          {statusBanner}
        </span>

        <button
          type="button"
          data-testid="toggle-voltage-overlay"
          onClick={onToggleVoltageOverlay}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${
            showVoltageOverlay
              ? 'border-sky-600 bg-sky-50 text-sky-900'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
          title="Toggle Node Voltage Overlay"
        >
          <Eye className="h-3.5 w-3.5" /> Voltages
        </button>

        <button
          type="button"
          data-testid="toggle-instruments"
          onClick={onToggleInstruments}
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-semibold ${
            showInstruments
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
          title="Toggle Virtual Instruments Dock"
        >
          <Activity className="h-3.5 w-3.5" /> Instruments
        </button>
      </div>

      {/* Right: Project Persistence */}
      <div className="relative flex items-center gap-1">
        <button
          type="button"
          onClick={onNewProject}
          title="New Empty Circuit"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <FilePlus2 className="h-3.5 w-3.5" /> New
        </button>

        {onLoadPulsePreset && (
          <button
            type="button"
            data-testid="btn-load-pulse"
            onClick={onLoadPulsePreset}
            title="Load Complete 5-Zone PULSE v4 Hardware Bench"
            className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <Cpu className="h-3.5 w-3.5" /> PULSE v4
          </button>
        )}

        <button
          type="button"
          onClick={onSaveProject}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Save className="h-3.5 w-3.5" /> Save
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setLoadMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FolderOpen className="h-3.5 w-3.5" /> Load
          </button>

          {loadMenuOpen && (
            <div className="absolute right-0 top-8 z-50 w-64 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Saved Browser Projects ({savedProjects.length})
              </div>
              {savedProjects.length === 0 ? (
                <div className="px-2 py-2 text-xs text-slate-500">
                  No saved projects yet.
                </div>
              ) : (
                <div className="max-h-56 space-y-1 overflow-y-auto">
                  {savedProjects.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      data-testid={`load-project-${rec.id}`}
                      onClick={() => {
                        onLoadProject(rec.id);
                        setLoadMenuOpen(false);
                      }}
                      className="flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-sky-50"
                    >
                      <span className="text-xs font-bold text-slate-800">{rec.name}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {rec.project.components.length} parts • {rec.project.connections.length} wires
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onExportJson}
          title="Export Project JSON"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Download className="h-3.5 w-3.5" /> Export
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Import Project JSON"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Upload className="h-3.5 w-3.5" /> Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            file.text().then((txt) => onImportJson(txt));
            e.target.value = '';
          }}
        />
      </div>
    </header>
  );
};
