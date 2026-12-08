import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import type { CircuitProjectV1 } from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';
import type { IntegrationMethod } from '../sim/protocol';
import type { WaveformRingBuffer } from '../sim/waveformBuffer';
import { isPulseV4Project } from '../pulse/defaultPulseProject';

export interface OscilloscopePanelProps {
  project: CircuitProjectV1;
  registry: ComponentRegistry;
  waveformBuffer: WaveformRingBuffer;
  waveformRevision: number;
  simStatus: 'stopped' | 'running' | 'paused' | 'error';
  simTimeS: number;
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
}

const TIMEBASE_MS_OPTIONS = [1, 5, 10, 25, 50, 100, 250, 500];
const V_PER_DIV_OPTIONS = [0.5, 1, 2, 5, 10];
const DT_OPTIONS: { label: string; value: number }[] = [
  { label: '0.1 ms', value: 0.0001 },
  { label: '0.5 ms', value: 0.0005 },
  { label: '1.0 ms', value: 0.001 },
  { label: '2.0 ms', value: 0.002 },
];

export const OscilloscopePanel: React.FC<OscilloscopePanelProps> = ({
  project,
  registry,
  waveformBuffer,
  waveformRevision,
  simStatus,
  simTimeS,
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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [msPerDiv, setMsPerDiv] = useState<number>(25);
  const [vPerDiv, setVPerDiv] = useState<number>(2);
  const [cursorTimeS, setCursorTimeS] = useState<number | null>(null);

  useEffect(() => {
    if (simStatus === 'stopped') {
      setCursorTimeS(null);
    }
  }, [simStatus]);

  const terminalOptions = useMemo(() => {
    const out: { key: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const c of project.components) {
      const def = registry.get(c.definitionId);
      if (!def || def.category === 'breadboard') continue;
      for (const pin of def.footprint.pins) {
        const key = `${c.instanceId}:${pin.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, label: `${c.label ?? c.instanceId}:${pin.id}` });
      }
    }
    for (const w of project.connections) {
      for (const ep of [w.from, w.to]) {
        const key = `${ep.componentInstanceId}:${ep.pinId}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ key, label: key });
        }
      }
    }
    return out;
  }, [project.components, project.connections, registry]);

  const spanS = (msPerDiv * 10) / 1000;
  const endS = Math.max(spanS, simTimeS);
  const startS = Math.max(0, endS - spanS);

  const latestArr = waveformBuffer.toArray();
  const latestPoint = latestArr.length > 0 ? latestArr[latestArr.length - 1] : null;
  const cursorSample =
    cursorTimeS !== null ? waveformBuffer.findNearest(cursorTimeS) : latestPoint;

  // Draw live HTML5 Canvas oscilloscope grid + decimated CH1/CH2 traces + simulation cursor
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    // Dark oscilloscope CRT/LCD background
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, width, height);

    // 10 horizontal x 8 vertical divisions
    const divsX = 10;
    const divsY = 8;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    for (let ix = 1; ix < divsX; ix += 1) {
      const x = (ix / divsX) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let iy = 1; iy < divsY; iy += 1) {
      const y = (iy / divsY) * height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Center 0V axis at row 6/8 (leaves +6 divs above 0V, -2 divs below 0V for standard 0..5V..12V)
    const zeroY = height * 0.75;
    const pxPerVolt = (height / divsY) / vPerDiv;
    ctx.strokeStyle = '#334155';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, zeroY);
    ctx.lineTo(width, zeroY);
    ctx.stroke();
    ctx.setLineDash([]);

    const drawChannel = (channel: 'ch1' | 'ch2', color: string) => {
      const buckets = waveformBuffer.getWindowDecimated(channel, startS, endS, width);
      if (buckets.length === 0) return;

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;

      for (let i = 0; i < buckets.length; i += 1) {
        const b = buckets[i];
        const x = ((b.timeS - startS) / spanS) * width;
        const yLast = zeroY - b.lastV * pxPerVolt;
        if (!started) {
          ctx.moveTo(x, yLast);
          started = true;
        } else {
          ctx.lineTo(x, yLast);
        }
        if (Math.abs(b.maxV - b.minV) > 1e-4) {
          ctx.lineTo(x, zeroY - b.maxV * pxPerVolt);
          ctx.lineTo(x, zeroY - b.minV * pxPerVolt);
          ctx.lineTo(x, yLast);
        }
      }
      ctx.stroke();
    };

    drawChannel('ch1', '#38bdf8');
    drawChannel('ch2', '#f59e0b');

    // Vertical simulation-time cursor
    if (cursorSample && cursorSample.timeS >= startS && cursorSample.timeS <= endS) {
      const cx = ((cursorSample.timeS - startS) / spanS) * width;
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [waveformBuffer, waveformRevision, startS, endS, spanS, vPerDiv, cursorSample]);

  const handleCanvasPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setCursorTimeS(startS + ratio * spanS);
  };

  const isPulseBench = useMemo(() => isPulseV4Project(project), [project]);
  const retPct = Math.round(waveformBuffer.retainedFraction * 100);

  const applyPulsePreset = (ch1: string, ch2: string, nextVPerDiv: number) => {
    onChangeCh1(ch1);
    onChangeCh2(ch2);
    setVPerDiv(nextVPerDiv);
  };

  return (
    <div
      data-testid="oscilloscope-panel"
      className="grid h-full grid-cols-1 gap-3 p-3 lg:grid-cols-12"
    >
      {/* Left: Channel & Timebase Controls */}
      <div className="flex flex-col gap-2 lg:col-span-4">
        {isPulseBench && (
          <div data-testid="scope-pulse-presets" className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => applyPulsePreset('ipem:DC+', 'ipem:JP4_3V3', 2)}
              className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-900 hover:bg-sky-100"
            >
              12V &amp; 3.3V
            </button>
            <button
              type="button"
              onClick={() => applyPulsePreset('ipem:AC1', 'tx3w:s1', 10)}
              className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
            >
              TB11 &amp; Tx
            </button>
            <button
              type="button"
              onClick={() => applyPulsePreset('ipem:CT1P', 'ipem:CT3P', 0.5)}
              className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100"
            >
              CT1 &amp; CT3
            </button>
            <button
              type="button"
              onClick={() => applyPulsePreset('ipem:JP4_SDA', 'ipem:JP4_SCL', 1)}
              className="rounded border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[10px] font-bold text-purple-900 hover:bg-purple-100"
            >
              SDA &amp; SCL
            </button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] font-bold uppercase text-sky-700">CH1 (Blue)</label>
            <select
              data-testid="scope-ch1-select"
              value={ch1Terminal}
              onChange={(e) => onChangeCh1(e.target.value)}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
            >
              <option value="">Off</option>
              {terminalOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-amber-700">CH2 (Amber)</label>
            <select
              data-testid="scope-ch2-select"
              value={ch2Terminal}
              onChange={(e) => onChangeCh2(e.target.value)}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
            >
              <option value="">Off</option>
              {terminalOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] font-bold text-slate-600">Timebase</label>
            <select
              data-testid="scope-timebase-select"
              value={msPerDiv}
              onChange={(e) => setMsPerDiv(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
            >
              {TIMEBASE_MS_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v} ms/div
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600">Vertical Scale</label>
            <select
              data-testid="scope-vdiv-select"
              value={vPerDiv}
              onChange={(e) => setVPerDiv(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
            >
              {V_PER_DIV_OPTIONS.map((v) => (
                <option key={v} value={v}>
                  {v} V/div
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] font-bold text-slate-600">Solver dt</label>
            <select
              data-testid="scope-dt-select"
              value={dtS}
              onChange={(e) => onChangeDtS(Number(e.target.value))}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
            >
              {DT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-600">Method</label>
            <select
              data-testid="scope-method-select"
              value={method}
              onChange={(e) => onChangeMethod(e.target.value as IntegrationMethod)}
              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-1.5 py-1 font-mono text-[11px]"
            >
              <option value="trapezoidal">Trapezoidal</option>
              <option value="backward_euler">Backward Euler</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="scope-run-pause-btn"
            onClick={onRunPause}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
          >
            {simStatus === 'running' ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {simStatus === 'running' ? 'Pause' : simStatus === 'paused' ? 'Resume' : 'Run'}
          </button>
          <button
            type="button"
            data-testid="scope-step-btn"
            onClick={onStep}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <StepForward className="h-3 w-3" /> Step
          </button>
          <button
            type="button"
            data-testid="scope-batch100-btn"
            onClick={() => onRunFixedBatch(100)}
            className="rounded-md border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
            title="Advance exact 100 transient steps"
          >
            +100 steps
          </button>
          <button
            type="button"
            data-testid="scope-reset-btn"
            onClick={() => {
              setCursorTimeS(null);
              onReset();
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3 w-3" /> Reset
          </button>
        </div>
      </div>

      {/* Right: Waveform Plot & Cursor Readout */}
      <div className="flex flex-col gap-1.5 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900 px-3 py-1 font-mono text-[11px] text-slate-200">
          <div className="flex items-center gap-3">
            <span data-testid="scope-ch1-readout" className="text-sky-400">
              CH1: {typeof cursorSample?.ch1V === 'number' ? `${cursorSample.ch1V.toFixed(4)}V` : '---'}
            </span>
            <span data-testid="scope-ch2-readout" className="text-amber-400">
              CH2: {typeof cursorSample?.ch2V === 'number' ? `${cursorSample.ch2V.toFixed(4)}V` : '---'}
            </span>
            <span data-testid="scope-cursor-readout" className="text-slate-300">
              t = {cursorSample ? `${(cursorSample.timeS * 1000).toFixed(2)} ms` : '0.00 ms'}
              {cursorTimeS !== null ? ' (cursor)' : ' (live)'}
            </span>
          </div>
          <div className="text-[10px] text-slate-400">
            Buf {waveformBuffer.length}/{waveformBuffer.capacity} ({retPct}% kept)
          </div>
        </div>

        <canvas
          ref={canvasRef}
          width={680}
          height={155}
          data-testid="oscilloscope-canvas"
          onClick={handleCanvasPointer}
          className="h-[155px] w-full cursor-crosshair rounded-lg border border-slate-800 bg-[#090d16]"
        />
      </div>
    </div>
  );
};
