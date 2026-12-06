import init, {
  engine_info_json,
  validate_project_envelope_json,
} from './wasm-pkg/circuit_wasm.js';

type WorkerRequest =
  | { id: number; type: 'GET_ENGINE_INFO' }
  | { id: number; type: 'VALIDATE_PROJECT'; payload: string };

let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = init().then(() => undefined);
  }
  return initPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    await ensureInitialized();
    if (msg.type === 'GET_ENGINE_INFO') {
      const resultJson = engine_info_json();
      self.postMessage({ id: msg.id, ok: true, data: JSON.parse(resultJson) });
      return;
    }
    if (msg.type === 'VALIDATE_PROJECT') {
      const resultJson = validate_project_envelope_json(msg.payload);
      self.postMessage({ id: msg.id, ok: true, data: JSON.parse(resultJson) });
      return;
    }
    self.postMessage({
      id: (msg as { id: number }).id,
      ok: false,
      error: 'Unknown worker request type.',
    });
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
