export interface WaveformPoint {
  timeS: number;
  ch1V: number | null;
  ch2V: number | null;
}

export interface DecimatedBucket {
  timeS: number;
  minV: number;
  maxV: number;
  lastV: number;
}

/**
 * Bounded O(1)-push ring buffer storing real transient solver samples with simulation timestamps.
 * Never invents browser wall-clock timestamps and never grows unboundedly during long runs.
 */
export class WaveformRingBuffer {
  readonly capacity: number;
  private buffer: (WaveformPoint | undefined)[];
  private head = 0;
  private count = 0;
  private totalPushed = 0;

  constructor(capacity = 2000) {
    if (!Number.isFinite(capacity) || capacity < 8) {
      throw new Error(`WaveformRingBuffer capacity must be >= 8 (got ${capacity}).`);
    }
    this.capacity = Math.floor(capacity);
    this.buffer = new Array<WaveformPoint | undefined>(this.capacity);
  }

  push(point: WaveformPoint): void {
    const idx = (this.head + this.count) % this.capacity;
    if (this.count < this.capacity) {
      this.buffer[idx] = point;
      this.count += 1;
    } else {
      this.buffer[this.head] = point;
      this.head = (this.head + 1) % this.capacity;
    }
    this.totalPushed += 1;
  }

  pushBatch(points: WaveformPoint[]): void {
    for (let i = 0; i < points.length; i += 1) {
      this.push(points[i]);
    }
  }

  clear(): void {
    this.buffer.fill(undefined);
    this.head = 0;
    this.count = 0;
    this.totalPushed = 0;
  }

  get length(): number {
    return this.count;
  }

  get totalSamplesSeen(): number {
    return this.totalPushed;
  }

  get retainedFraction(): number {
    if (this.totalPushed === 0) return 1;
    return this.count / this.totalPushed;
  }

  toArray(): WaveformPoint[] {
    const out: WaveformPoint[] = new Array(this.count);
    for (let i = 0; i < this.count; i += 1) {
      out[i] = this.buffer[(this.head + i) % this.capacity]!;
    }
    return out;
  }

  /**
   * Returns points within `[startTimeS, endTimeS]`, preserving extreme values via
   * min/max bucket decimation when point density exceeds `maxBuckets`.
   */
  getWindowDecimated(
    channel: 'ch1' | 'ch2',
    startTimeS: number,
    endTimeS: number,
    maxBuckets = 360
  ): DecimatedBucket[] {
    if (this.count === 0 || endTimeS <= startTimeS) return [];

    const filtered: Array<{ timeS: number; v: number }> = [];
    for (let i = 0; i < this.count; i += 1) {
      const pt = this.buffer[(this.head + i) % this.capacity]!;
      if (pt.timeS < startTimeS || pt.timeS > endTimeS) continue;
      const v = channel === 'ch1' ? pt.ch1V : pt.ch2V;
      if (typeof v === 'number' && Number.isFinite(v)) {
        filtered.push({ timeS: pt.timeS, v });
      }
    }

    if (filtered.length === 0) return [];
    if (filtered.length <= maxBuckets) {
      return filtered.map((p) => ({
        timeS: p.timeS,
        minV: p.v,
        maxV: p.v,
        lastV: p.v,
      }));
    }

    const span = endTimeS - startTimeS;
    const buckets: DecimatedBucket[] = [];
    let currentBucket = -1;
    let bMin = Infinity;
    let bMax = -Infinity;
    let bLast = 0;
    let bTime = 0;

    for (let i = 0; i < filtered.length; i += 1) {
      const p = filtered[i];
      const bucketIdx = Math.min(
        maxBuckets - 1,
        Math.max(0, Math.floor(((p.timeS - startTimeS) / span) * maxBuckets))
      );
      if (bucketIdx !== currentBucket) {
        if (currentBucket !== -1) {
          buckets.push({ timeS: bTime, minV: bMin, maxV: bMax, lastV: bLast });
        }
        currentBucket = bucketIdx;
        bMin = p.v;
        bMax = p.v;
        bLast = p.v;
        bTime = p.v === p.v ? p.timeS : 0;
      } else {
        if (p.v < bMin) bMin = p.v;
        if (p.v > bMax) bMax = p.v;
        bLast = p.v;
        bTime = p.timeS;
      }
    }
    if (currentBucket !== -1) {
      buckets.push({ timeS: bTime, minV: bMin, maxV: bMax, lastV: bLast });
    }
    return buckets;
  }

  /** Returns the nearest captured sample at or near `targetTimeS` for cursor readout. */
  findNearest(targetTimeS: number): WaveformPoint | null {
    if (this.count === 0) return null;
    let best: WaveformPoint | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.count; i += 1) {
      const pt = this.buffer[(this.head + i) % this.capacity]!;
      const d = Math.abs(pt.timeS - targetTimeS);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
      }
    }
    return best;
  }
}
