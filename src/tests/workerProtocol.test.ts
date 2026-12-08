import { describe, expect, it } from 'vitest';
import type { TelemetryBatchEvent, WorkerRequest } from '../platform/sim/protocol';
import {
  SimulationWorkerClient,
  WorkerSimulationError,
} from '../platform/sim/wasmBridge';

class MockWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: WorkerRequest[] = [];
  terminated = false;

  postMessage(msg: WorkerRequest): void {
    this.posted.push(msg);
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('SimulationWorkerClient protocol & epoch filtering', () => {
  it('correlates commands by requestId and filters stale sessionEpoch telemetry', async () => {
    const mock = new MockWorker();
    const client = new SimulationWorkerClient(() => mock as unknown as Worker);

    const received: TelemetryBatchEvent[] = [];
    client.onTelemetry((ev) => received.push(ev));

    const startPromise = client.start({
      graph: { components: [], wires: [] },
      method: 'trapezoidal',
      dtS: 0.001,
    });
    expect(mock.posted[0].type).toBe('START');
    mock.emit({
      kind: 'RESPONSE',
      requestId: mock.posted[0].requestId,
      commandType: 'START',
      sessionEpoch: 2,
      ok: true,
      data: {
        sessionEpoch: 2,
        initialSample: {
          timeS: 0,
          nodeVoltages: { '0': 0 },
          terminalVoltages: {},
          branchCurrents: {},
          wireCurrents: {},
          capacitorVoltages: {},
          componentStates: {},
          newtonIterations: 1,
          maxResidual: 0,
        },
      },
    });
    const startRes = await startPromise;
    expect(startRes.sessionEpoch).toBe(2);
    expect(client.getActiveEpoch()).toBe(2);

    // Emit stale epoch 1 telemetry -> MUST be dropped
    mock.emit({
      kind: 'TELEMETRY_BATCH',
      sessionEpoch: 1,
      simTimeS: 0.999,
      stepsExecuted: 10,
      latestSample: startRes.initialSample,
      waveformSamples: [startRes.initialSample],
      batchComputeMs: 0.2,
      diagnostics: [],
    });
    expect(received).toHaveLength(0);

    // Emit active epoch 2 telemetry -> MUST be delivered
    mock.emit({
      kind: 'TELEMETRY_BATCH',
      sessionEpoch: 2,
      simTimeS: 0.01,
      stepsExecuted: 10,
      latestSample: { ...startRes.initialSample, timeS: 0.01 },
      waveformSamples: [{ ...startRes.initialSample, timeS: 0.01 }],
      batchComputeMs: 0.3,
      diagnostics: [],
    });
    expect(received).toHaveLength(1);
    expect(received[0].simTimeS).toBe(0.01);

    client.terminate();
    expect(mock.terminated).toBe(true);
  });

  it('rejects failed commands with WorkerSimulationError and diagnostics instead of silent fallback', async () => {
    const mock = new MockWorker();
    const client = new SimulationWorkerClient(() => mock as unknown as Worker);

    const dcPromise = client.solveDc({ components: [], wires: [] });
    mock.emit({
      kind: 'RESPONSE',
      requestId: mock.posted[0].requestId,
      commandType: 'SOLVE_DC',
      sessionEpoch: 0,
      ok: false,
      error: 'Direct short circuit detected.',
      diagnostics: [
        {
          code: 'direct_short_circuit',
          severity: 'error',
          message: 'Direct short circuit across v1.',
          componentId: 'v1',
          nodeId: 0,
        },
      ],
    });

    await expect(dcPromise).rejects.toBeInstanceOf(WorkerSimulationError);
    await expect(dcPromise).rejects.toMatchObject({
      message: 'Direct short circuit detected.',
      diagnostics: [{ code: 'direct_short_circuit' }],
    });
  });
});
