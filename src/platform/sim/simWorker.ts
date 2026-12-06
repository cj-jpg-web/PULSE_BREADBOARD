import init, {
  WasmTransientSession,
  engine_info_json,
  measure_impedance_json,
  solve_dc_json,
  validate_project_envelope_json,
} from './wasm-pkg/circuit_wasm.js';
import type {
  BatchStepOutcome,
  ParameterUpdateOutcome,
  SolverDiagnostic,
  TransientSampleData,
  WasmEnvelope,
  WorkerCommandResponse,
  WorkerCommandType,
  WorkerRequest,
} from './protocol';

let initPromise: Promise<void> | null = null;
let session: WasmTransientSession | null = null;
let sessionEpoch = 0;
let running = false;
let defaultDtS = 0.001;
let stepsPerBatch = 10;
let maxWaveformSamples = 64;
let tickDelayMs = 16;
let loopTimer: ReturnType<typeof setTimeout> | null = null;

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = init().then(() => undefined);
  }
  return initPromise;
}

function clearLoopTimer(): void {
  if (loopTimer !== null) {
    clearTimeout(loopTimer);
    loopTimer = null;
  }
}

function disposeSession(): void {
  clearLoopTimer();
  running = false;
  if (session) {
    session.free();
    session = null;
  }
}

function postResponse<T>(
  requestId: number,
  commandType: WorkerCommandType,
  ok: boolean,
  data?: T,
  error?: string,
  diagnostics?: SolverDiagnostic[]
): void {
  const msg: WorkerCommandResponse<T> = {
    kind: 'RESPONSE',
    requestId,
    commandType,
    sessionEpoch,
    ok,
    data,
    error,
    diagnostics,
  };
  self.postMessage(msg);
}

function parseEnvelope<T>(rawJson: string): WasmEnvelope<T> {
  return JSON.parse(rawJson) as WasmEnvelope<T>;
}

function scheduleNextBatch(expectedEpoch: number): void {
  clearLoopTimer();
  if (!running || !session || expectedEpoch !== sessionEpoch) return;

  loopTimer = setTimeout(() => {
    loopTimer = null;
    if (!running || !session || expectedEpoch !== sessionEpoch) return;

    const t0 = performance.now();
    const env = parseEnvelope<BatchStepOutcome>(
      session.run_batch_json(stepsPerBatch, defaultDtS, maxWaveformSamples)
    );
    const computeMs = performance.now() - t0;

    if (!running || expectedEpoch !== sessionEpoch) return;

    if (!env.ok || !env.data) {
      running = false;
      clearLoopTimer();
      self.postMessage({
        kind: 'RESPONSE',
        requestId: -1,
        commandType: 'STEP',
        sessionEpoch,
        ok: false,
        error: env.error ?? 'Transient loop aborted due to solver error.',
        diagnostics: env.diagnostics,
      } satisfies WorkerCommandResponse);
      return;
    }

    self.postMessage({
      kind: 'TELEMETRY_BATCH',
      sessionEpoch,
      simTimeS: env.data.latestSample.timeS,
      stepsExecuted: env.data.stepsExecuted,
      latestSample: env.data.latestSample,
      waveformSamples: env.data.waveformSamples,
      batchComputeMs: computeMs,
      diagnostics: env.diagnostics,
    });

    if (running && expectedEpoch === sessionEpoch) {
      scheduleNextBatch(expectedEpoch);
    }
  }, tickDelayMs);
}

async function runChunkedBatch(
  totalSteps: number,
  dtS: number,
  maxSamples: number,
  expectedEpoch: number
): Promise<WasmEnvelope<BatchStepOutcome>> {
  if (!session) {
    return {
      responseSchemaVersion: 1,
      ok: false,
      data: null,
      error: 'No active transient session.',
      diagnostics: [],
    };
  }

  const chunkLimit = 250;
  if (totalSteps <= chunkLimit) {
    const t0 = performance.now();
    const env = parseEnvelope<BatchStepOutcome>(
      session.run_batch_json(totalSteps, dtS, maxSamples)
    );
    if (env.ok && env.data) {
      env.data.computeMs = performance.now() - t0;
    }
    return env;
  }

  let remaining = totalSteps;
  let executedTotal = 0;
  const collectedSamples: TransientSampleData[] = [];
  let latestSample: TransientSampleData | null = null;
  let lastDiags: SolverDiagnostic[] = [];
  const tStart = performance.now();

  while (remaining > 0) {
    if (!session || expectedEpoch !== sessionEpoch) {
      return {
        responseSchemaVersion: 1,
        ok: false,
        data: null,
        error: 'Batch interrupted by session reset or stop.',
        diagnostics: [],
      };
    }

    const chunk = Math.min(remaining, chunkLimit);
    const chunkKeep = Math.max(2, Math.ceil((maxSamples * chunk) / totalSteps));
    const env = parseEnvelope<BatchStepOutcome>(session.run_batch_json(chunk, dtS, chunkKeep));
    if (!env.ok || !env.data) {
      return env;
    }

    executedTotal += env.data.stepsExecuted;
    latestSample = env.data.latestSample;
    lastDiags = env.diagnostics;
    collectedSamples.push(...env.data.waveformSamples);
    remaining -= chunk;

    if (remaining > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  // Decimate collectedSamples down to maxSamples while preserving final sample
  const bounded: TransientSampleData[] = [];
  const target = Math.max(1, maxSamples);
  if (collectedSamples.length <= target) {
    bounded.push(...collectedSamples);
  } else {
    const stride = Math.max(1, Math.floor(collectedSamples.length / target));
    for (let i = 0; i < collectedSamples.length && bounded.length < target - 1; i += stride) {
      bounded.push(collectedSamples[i]);
    }
    if (latestSample) {
      bounded.push(latestSample);
    }
  }

  return {
    responseSchemaVersion: 1,
    ok: true,
    data: {
      stepsExecuted: executedTotal,
      latestSample: latestSample!,
      waveformSamples: bounded,
      diagnostics: lastDiags,
      computeMs: performance.now() - tStart,
    },
    error: null,
    diagnostics: lastDiags,
  };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    await ensureInitialized();

    switch (msg.type) {
      case 'INIT': {
        const info = JSON.parse(engine_info_json());
        postResponse(msg.requestId, 'INIT', true, info);
        return;
      }

      case 'VALIDATE_PROJECT': {
        const res = JSON.parse(validate_project_envelope_json(msg.payload));
        postResponse(msg.requestId, 'VALIDATE_PROJECT', true, res);
        return;
      }

      case 'SOLVE_DC': {
        const env = parseEnvelope(
          solve_dc_json(
            JSON.stringify(msg.graph),
            msg.solverConfig ? JSON.stringify(msg.solverConfig) : ''
          )
        );
        postResponse(
          msg.requestId,
          'SOLVE_DC',
          env.ok,
          env.data ?? undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      case 'MEASURE_IMPEDANCE': {
        const cfgPayload = msg.config
          ? JSON.stringify({
              testVoltageV: msg.config.testVoltageV ?? 1.0,
              continuityThresholdOhms: msg.config.continuityThresholdOhms ?? 50.0,
              circuitEnergized: msg.config.circuitEnergized ?? false,
            })
          : '';
        const env = parseEnvelope(
          measure_impedance_json(
            JSON.stringify(msg.graph),
            JSON.stringify(msg.probePos),
            JSON.stringify(msg.probeNeg),
            msg.mode,
            cfgPayload
          )
        );
        postResponse(
          msg.requestId,
          'MEASURE_IMPEDANCE',
          env.ok,
          env.data ?? undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      case 'START': {
        disposeSession();
        sessionEpoch += 1;
        const {
          graph,
          method,
          dtS,
          stepsPerBatch: spb = 10,
          maxWaveformSamples: mws = 64,
          tickDelayMs: tdm = 16,
          autoRun = true,
          solverConfig,
        } = msg.options;

        defaultDtS = dtS;
        stepsPerBatch = Math.max(1, Math.floor(spb));
        maxWaveformSamples = Math.max(1, Math.floor(mws));
        tickDelayMs = Math.max(0, Math.floor(tdm));

        const nextSession = new WasmTransientSession(
          JSON.stringify(graph),
          method,
          solverConfig ? JSON.stringify(solverConfig) : ''
        );
        const initEnv = parseEnvelope<TransientSampleData>(nextSession.initial_state_json());
        if (!nextSession.is_valid() || !initEnv.ok || !initEnv.data) {
          nextSession.free();
          postResponse(
            msg.requestId,
            'START',
            false,
            undefined,
            initEnv.error ?? 'Failed to initialize transient session.',
            initEnv.diagnostics
          );
          return;
        }

        session = nextSession;
        running = autoRun;
        postResponse(
          msg.requestId,
          'START',
          true,
          { sessionEpoch, initialSample: initEnv.data },
          undefined,
          initEnv.diagnostics
        );

        if (running) {
          scheduleNextBatch(sessionEpoch);
        }
        return;
      }

      case 'PAUSE': {
        running = false;
        clearLoopTimer();
        postResponse(msg.requestId, 'PAUSE', true, { sessionEpoch, paused: true });
        return;
      }

      case 'RESUME': {
        if (!session || !session.is_valid()) {
          postResponse(
            msg.requestId,
            'RESUME',
            false,
            undefined,
            'No active transient session to resume.'
          );
          return;
        }
        running = true;
        postResponse(msg.requestId, 'RESUME', true, { sessionEpoch, resumed: true });
        scheduleNextBatch(sessionEpoch);
        return;
      }

      case 'STEP': {
        if (!session || !session.is_valid()) {
          postResponse(
            msg.requestId,
            'STEP',
            false,
            undefined,
            'No active transient session to step.'
          );
          return;
        }
        running = false;
        clearLoopTimer();
        const stepDt = msg.dtS ?? defaultDtS;
        const env = parseEnvelope<TransientSampleData>(session.step_json(stepDt));
        postResponse(
          msg.requestId,
          'STEP',
          env.ok,
          env.data ?? undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      case 'RUN_BATCH': {
        if (!session || !session.is_valid()) {
          postResponse(
            msg.requestId,
            'RUN_BATCH',
            false,
            undefined,
            'No active transient session for batch execution.'
          );
          return;
        }
        const dt = msg.dtS ?? defaultDtS;
        const maxKeep = msg.maxWaveformSamples ?? maxWaveformSamples;
        const epochAtStart = sessionEpoch;
        const env = await runChunkedBatch(msg.steps, dt, maxKeep, epochAtStart);
        postResponse(
          msg.requestId,
          'RUN_BATCH',
          env.ok,
          env.data ?? undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      case 'UPDATE_PARAMETER': {
        if (!session || !session.is_valid()) {
          postResponse(
            msg.requestId,
            'UPDATE_PARAMETER',
            false,
            undefined,
            'No active transient session for parameter update.'
          );
          return;
        }
        const env = parseEnvelope<ParameterUpdateOutcome>(
          session.update_parameter_json(msg.componentId, JSON.stringify(msg.update))
        );
        postResponse(
          msg.requestId,
          'UPDATE_PARAMETER',
          env.ok,
          env.data ?? undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      case 'RESET': {
        if (!session) {
          postResponse(
            msg.requestId,
            'RESET',
            false,
            undefined,
            'No active transient session to reset.'
          );
          return;
        }
        running = false;
        clearLoopTimer();
        sessionEpoch += 1;
        const env = parseEnvelope<TransientSampleData>(session.reset_json());
        postResponse(
          msg.requestId,
          'RESET',
          env.ok,
          env.ok && env.data ? { sessionEpoch, initialSample: env.data } : undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      case 'STOP': {
        disposeSession();
        sessionEpoch += 1;
        postResponse(msg.requestId, 'STOP', true, { sessionEpoch, stopped: true });
        return;
      }

      case 'INSPECT_STATE': {
        if (!session) {
          postResponse(
            msg.requestId,
            'INSPECT_STATE',
            false,
            undefined,
            'No active transient session.'
          );
          return;
        }
        const env = parseEnvelope(session.inspect_state_json());
        postResponse(
          msg.requestId,
          'INSPECT_STATE',
          env.ok,
          env.data ?? undefined,
          env.error ?? undefined,
          env.diagnostics
        );
        return;
      }

      default:
        postResponse(
          (msg as { requestId: number }).requestId,
          'INIT',
          false,
          undefined,
          'Unknown worker request type.'
        );
    }
  } catch (err) {
    postResponse(
      msg.requestId,
      msg.type,
      false,
      undefined,
      err instanceof Error ? err.message : String(err)
    );
  }
};
