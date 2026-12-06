import type { EngineStatus } from '../schema/types';
import type {
  BatchStepOutcome,
  CircuitGraphInput,
  DcSolutionData,
  ImpedanceMeasurementData,
  MultimeterConfigInput,
  ParameterUpdateInput,
  ParameterUpdateOutcome,
  SessionSnapshot,
  SolverConfigInput,
  SolverDiagnostic,
  StartSessionOptions,
  TelemetryBatchEvent,
  TerminalRefInput,
  TransientSampleData,
  WorkerOutboundMessage,
} from './protocol';

export class WorkerSimulationError extends Error {
  readonly diagnostics: SolverDiagnostic[];

  constructor(message: string, diagnostics: SolverDiagnostic[] = []) {
    super(message);
    this.name = 'WorkerSimulationError';
    this.diagnostics = diagnostics;
  }
}

export interface StartSessionResult {
  sessionEpoch: number;
  initialSample: TransientSampleData;
}

export interface ResetSessionResult {
  sessionEpoch: number;
  initialSample: TransientSampleData;
}

export class SimulationWorkerClient {
  private worker: Worker | null = null;
  private readonly workerFactory: () => Worker;
  private nextRequestId = 1;
  private activeEpoch = 0;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void }
  >();
  private telemetryListeners = new Set<(event: TelemetryBatchEvent) => void>();
  private runtimeErrorListeners = new Set<(err: WorkerSimulationError) => void>();

  constructor(workerFactory?: () => Worker) {
    this.workerFactory =
      workerFactory ??
      (() => {
        if (typeof Worker === 'undefined') {
          throw new Error('Web Workers are unavailable in this environment.');
        }
        return new Worker(new URL('./simWorker.ts', import.meta.url), {
          type: 'module',
        });
      });
  }

  private getOrCreateWorker(): Worker {
    if (!this.worker) {
      const worker = this.workerFactory();
      worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        const msg = event.data;
        if (msg.kind === 'TELEMETRY_BATCH') {
          // Discard stale telemetry from superseded sessions/resets/stops
          if (msg.sessionEpoch !== this.activeEpoch) {
            return;
          }
          for (const listener of this.telemetryListeners) {
            listener(msg);
          }
          return;
        }

        if (msg.kind === 'RESPONSE') {
          if (msg.requestId === -1) {
            const err = new WorkerSimulationError(
              msg.error ?? 'Background simulation loop failed.',
              msg.diagnostics ?? []
            );
            for (const listener of this.runtimeErrorListeners) {
              listener(err);
            }
            return;
          }
          const entry = this.pending.get(msg.requestId);
          if (!entry) return;
          this.pending.delete(msg.requestId);
          if (msg.ok) {
            entry.resolve(msg.data);
          } else {
            entry.reject(
              new WorkerSimulationError(
                msg.error ?? 'Worker execution failed.',
                msg.diagnostics ?? []
              )
            );
          }
        }
      };

      worker.onerror = (err) => {
        const message = err.message || 'Simulation Web Worker crashed.';
        for (const [, entry] of this.pending) {
          entry.reject(new WorkerSimulationError(message));
        }
        this.pending.clear();
      };

      this.worker = worker;
    }
    return this.worker;
  }

  private send<T>(payload: Record<string, unknown>): Promise<T> {
    const worker = this.getOrCreateWorker();
    const requestId = this.nextRequestId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      worker.postMessage({ ...payload, requestId });
    });
  }

  getActiveEpoch(): number {
    return this.activeEpoch;
  }

  onTelemetry(listener: (event: TelemetryBatchEvent) => void): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  onRuntimeError(listener: (err: WorkerSimulationError) => void): () => void {
    this.runtimeErrorListeners.add(listener);
    return () => {
      this.runtimeErrorListeners.delete(listener);
    };
  }

  init(): Promise<EngineStatus> {
    return this.send<EngineStatus>({ type: 'INIT' });
  }

  validateProjectJson(
    payload: string
  ): Promise<{ ok: boolean; schemaVersion: number | null; errors: string[] }> {
    return this.send({ type: 'VALIDATE_PROJECT', payload });
  }

  solveDc(
    graph: CircuitGraphInput,
    solverConfig?: SolverConfigInput
  ): Promise<DcSolutionData> {
    return this.send<DcSolutionData>({
      type: 'SOLVE_DC',
      graph,
      solverConfig,
    });
  }

  measureImpedance(
    graph: CircuitGraphInput,
    probePos: TerminalRefInput,
    probeNeg: TerminalRefInput,
    mode: 'resistance_isolated' | 'continuity_deenergized',
    config?: MultimeterConfigInput
  ): Promise<ImpedanceMeasurementData> {
    return this.send<ImpedanceMeasurementData>({
      type: 'MEASURE_IMPEDANCE',
      graph,
      probePos,
      probeNeg,
      mode,
      config,
    });
  }

  async start(options: StartSessionOptions): Promise<StartSessionResult> {
    // Advance optimistic epoch so stale telemetry from any previous run is filtered immediately
    this.activeEpoch += 1;
    const res = await this.send<StartSessionResult>({
      type: 'START',
      options,
    });
    this.activeEpoch = res.sessionEpoch;
    return res;
  }

  pause(): Promise<{ sessionEpoch: number; paused: boolean }> {
    return this.send({ type: 'PAUSE' });
  }

  resume(): Promise<{ sessionEpoch: number; resumed: boolean }> {
    return this.send({ type: 'RESUME' });
  }

  step(dtS?: number): Promise<TransientSampleData> {
    return this.send<TransientSampleData>({ type: 'STEP', dtS });
  }

  runBatch(
    steps: number,
    dtS?: number,
    maxWaveformSamples?: number
  ): Promise<BatchStepOutcome> {
    return this.send<BatchStepOutcome>({
      type: 'RUN_BATCH',
      steps,
      dtS,
      maxWaveformSamples,
    });
  }

  updateParameter(
    componentId: string,
    update: ParameterUpdateInput
  ): Promise<ParameterUpdateOutcome> {
    return this.send<ParameterUpdateOutcome>({
      type: 'UPDATE_PARAMETER',
      componentId,
      update,
    });
  }

  async reset(): Promise<ResetSessionResult> {
    const res = await this.send<ResetSessionResult>({ type: 'RESET' });
    this.activeEpoch = res.sessionEpoch;
    return res;
  }

  async stop(): Promise<{ sessionEpoch: number; stopped: boolean }> {
    this.activeEpoch += 1;
    const res = await this.send<{ sessionEpoch: number; stopped: boolean }>({
      type: 'STOP',
    });
    this.activeEpoch = res.sessionEpoch;
    return res;
  }

  inspectState(): Promise<SessionSnapshot> {
    return this.send<SessionSnapshot>({ type: 'INSPECT_STATE' });
  }

  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pending.clear();
  }
}

export function createSimulationClient(
  workerFactory?: () => Worker
): SimulationWorkerClient {
  return new SimulationWorkerClient(workerFactory);
}

export const sharedSimClient = new SimulationWorkerClient();

export function getWasmEngineStatus(): Promise<EngineStatus> {
  return sharedSimClient.init();
}

export function validateProjectViaWasm(json: string) {
  return sharedSimClient.validateProjectJson(json);
}
