import type { EngineStatus } from '../schema/types';

interface WorkerResponse {
  id: number;
  ok: boolean;
  data?: unknown;
  error?: string;
}

class SimulationWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void }
  >();

  private getOrCreateWorker(): Worker {
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are unavailable in this environment.');
    }
    if (!this.worker) {
      this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        if (res.ok) {
          entry.resolve(res.data);
        } else {
          entry.reject(new Error(res.error ?? 'Worker execution failed.'));
        }
      };
      this.worker.onerror = (err) => {
        const message = err.message || 'Simulation Web Worker crashed.';
        for (const [, entry] of this.pending) {
          entry.reject(new Error(message));
        }
        this.pending.clear();
      };
    }
    return this.worker;
  }

  private request<T>(type: string, payload?: string): Promise<T> {
    const worker = this.getOrCreateWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      worker.postMessage(payload !== undefined ? { id, type, payload } : { id, type });
    });
  }

  getEngineStatus(): Promise<EngineStatus> {
    return this.request<EngineStatus>('GET_ENGINE_INFO');
  }

  validateProjectJson(
    json: string
  ): Promise<{ ok: boolean; schemaVersion: number | null; errors: string[] }> {
    return this.request('VALIDATE_PROJECT', json);
  }
}

const sharedClient = new SimulationWorkerClient();

export function getWasmEngineStatus(): Promise<EngineStatus> {
  return sharedClient.getEngineStatus();
}

export function validateProjectViaWasm(json: string) {
  return sharedClient.validateProjectJson(json);
}
