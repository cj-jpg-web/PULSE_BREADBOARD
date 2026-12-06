import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}/`;

function startVitePreview() {
  const viteBin = path.resolve('node_modules/vite/bin/vite.js');
  const child = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out starting vite preview. Output:\n${out}`));
    }, 15000);

    const check = (chunk) => {
      out += chunk.toString();
      if (out.includes(String(PORT))) {
        clearTimeout(timer);
        resolve(child);
      }
    };
    child.stdout.on('data', check);
    child.stderr.on('data', check);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`vite preview exited early (${code}):\n${out}`));
    });
  });
}

async function main() {
  const previewProc = await startVitePreview();
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
      args: ['--enable-precise-memory-info'],
    });
    const context = await browser.newContext();
    const page = await context.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    const httpFailures = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const loc = msg.location();
        if (loc?.url?.endsWith('/favicon.ico')) return;
        consoleErrors.push(`${msg.text()} (${loc?.url ?? 'no-url'})`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        httpFailures.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("STOPPED")', {
      timeout: 15000,
    });

    const report = await page.evaluate(async () => {
      const bridge = window.__PULSE_SIM_BRIDGE__;
      if (!bridge) throw new Error('__PULSE_SIM_BRIDGE__ not exposed');

      const assert = (cond, msg) => {
        if (!cond) throw new Error(`Assertion failed: ${msg}`);
      };

      // 1. WASM initialization inside Worker (INIT)
      const initInfo = await bridge.init();
      assert(initInfo.engineName === 'pulse-circuit-core', 'engineName mismatch');
      assert(initInfo.stage === 'm2.1-advanced-diodes', `unexpected stage ${initInfo.stage}`);
      assert(initInfo.mnaSolverReady === true, 'mnaSolverReady must be true');

      // 2. DC voltage-divider calculation (10V, 1k, 2k -> 6.666667V, 3.333333mA)
      const dividerGraph = {
        components: [
          { id: 'gnd', kind: { type: 'ground' } },
          {
            id: 'v1',
            kind: {
              type: 'voltage_source',
              voltage_v: 10.0,
              internal_resistance_ohms: null,
            },
          },
          { id: 'r1', kind: { type: 'resistor', resistance_ohms: 1000.0 } },
          { id: 'r2', kind: { type: 'resistor', resistance_ohms: 2000.0 } },
        ],
        wires: [
          {
            id: 'w0',
            from: { componentId: 'v1', pinId: 'neg' },
            to: { componentId: 'gnd', pinId: 'gnd' },
            kind: { kind: 'ideal' },
          },
          {
            id: 'w1',
            from: { componentId: 'v1', pinId: 'pos' },
            to: { componentId: 'r1', pinId: 'a' },
            kind: { kind: 'ideal' },
          },
          {
            id: 'w2',
            from: { componentId: 'r1', pinId: 'b' },
            to: { componentId: 'r2', pinId: 'a' },
            kind: { kind: 'ideal' },
          },
          {
            id: 'w3',
            from: { componentId: 'r2', pinId: 'b' },
            to: { componentId: 'gnd', pinId: 'gnd' },
            kind: { kind: 'ideal' },
          },
        ],
      };
      const dcRes = await bridge.solveDc(dividerGraph);
      assert(dcRes.converged === true, 'DC divider did not converge');
      const vDiv = dcRes.terminalVoltages['r2:a'];
      const iDiv = dcRes.branchCurrents['r1'];
      assert(Math.abs(vDiv - 20 / 3) < 1e-11, `V_div=${vDiv}`);
      assert(Math.abs(iDiv - 1 / 300) < 1e-11, `I_div=${iDiv}`);

      // RC Charging circuit: 5V, R1=1k, C1=100uF (tau=0.1s)
      const rcGraph = {
        components: [
          { id: 'gnd', kind: { type: 'ground' } },
          {
            id: 'v1',
            kind: {
              type: 'voltage_source',
              voltage_v: 5.0,
              internal_resistance_ohms: null,
            },
          },
          { id: 'r1', kind: { type: 'resistor', resistance_ohms: 1000.0 } },
          {
            id: 'c1',
            kind: {
              type: 'capacitor',
              capacitance_f: 100e-6,
              initial_voltage_v: 0.0,
            },
          },
        ],
        wires: [
          {
            id: 'w0',
            from: { componentId: 'v1', pinId: 'neg' },
            to: { componentId: 'gnd', pinId: 'gnd' },
            kind: { kind: 'ideal' },
          },
          {
            id: 'w1',
            from: { componentId: 'v1', pinId: 'pos' },
            to: { componentId: 'r1', pinId: 'a' },
            kind: { kind: 'ideal' },
          },
          {
            id: 'w2',
            from: { componentId: 'r1', pinId: 'b' },
            to: { componentId: 'c1', pinId: 'pos' },
            kind: { kind: 'ideal' },
          },
          {
            id: 'w3',
            from: { componentId: 'c1', pinId: 'neg' },
            to: { componentId: 'gnd', pinId: 'gnd' },
            kind: { kind: 'ideal' },
          },
        ],
      };

      // 3 & 4. RC transient session creation + repeated autoRun timestep execution
      const telemetryEvents = [];
      let telemetryBytes = 0;
      const unsub = bridge.onTelemetry((ev) => {
        telemetryEvents.push(ev);
        telemetryBytes += JSON.stringify(ev).length;
      });

      const startInfo = await bridge.start({
        graph: rcGraph,
        method: 'trapezoidal',
        dtS: 0.001,
        stepsPerBatch: 5,
        maxWaveformSamples: 10,
        tickDelayMs: 5,
        autoRun: true,
      });
      assert(startInfo.initialSample.timeS === 0, 'initial time != 0');
      assert(Math.abs(startInfo.initialSample.branchCurrents['c1'] - 0.005) < 1e-12, 'I_C(0) != 5mA');

      // Wait briefly for repeated telemetry batches
      await new Promise((r) => setTimeout(r, 80));
      await bridge.pause();
      assert(telemetryEvents.length >= 2, `expected >=2 telemetry batches, got ${telemetryEvents.length}`);

      // 6. Pause and verify time freezes
      const snapPaused1 = await bridge.inspectState();
      await new Promise((r) => setTimeout(r, 40));
      const snapPaused2 = await bridge.inspectState();
      assert(snapPaused1.timeS === snapPaused2.timeS, 'time advanced while paused');

      // Resume briefly then pause again
      await bridge.resume();
      await new Promise((r) => setTimeout(r, 40));
      await bridge.pause();
      const snapResumed = await bridge.inspectState();
      assert(snapResumed.timeS > snapPaused2.timeS, 'time did not advance after resume');
      unsub();

      // 11. Reset back to t=0, then test 5. Batch + 7. Single Step + 8/9. Live Update
      const resetRes = await bridge.reset();
      assert(resetRes.initialSample.timeS === 0, 'reset time != 0');
      assert(resetRes.initialSample.capacitorVoltages['c1'] === 0, 'reset Vc != 0');

      // 5. Batched simulation: 100 * 1 ms = 100 ms = tau
      const batchTau = await bridge.runBatch(100, 0.001, 25);
      const vcTau = batchTau.latestSample.capacitorVoltages['c1'];
      const exactTau = 5.0 * (1.0 - Math.exp(-1.0));
      assert(Math.abs(vcTau - exactTau) < 0.0005, `batch Vc(tau)=${vcTau} vs ${exactTau}`);
      assert(batchTau.waveformSamples.length === 25, 'waveform decimation mismatch');

      // 7. Single stepping: 5 * 1 ms -> t = 0.105 s
      for (let i = 0; i < 5; i++) {
        await bridge.step(0.001);
      }
      const afterSteps = await bridge.inspectState();
      assert(Math.abs(afterSteps.timeS - 0.105) < 1e-12, `single step time=${afterSteps.timeS}`);
      const vcBeforeEdit = afterSteps.capacitorStates['c1'].voltageV;

      // 8 & 9. Live resistor parameter update (1k -> 2k) + capacitor state preservation
      const upd = await bridge.updateParameter('r1', {
        kind: 'resistance',
        resistance_ohms: 2000.0,
      });
      assert(upd.reconciliation.preservedCapacitors[0] === 'c1', 'c1 not preserved');
      assert(Math.abs(upd.sample.capacitorVoltages['c1'] - vcBeforeEdit) < 1e-12, 'Vc shifted on live edit');
      const expectedICPost = (5.0 - vcBeforeEdit) / 2000.0;
      assert(Math.abs(upd.sample.branchCurrents['c1'] - expectedICPost) < 1e-12, 'Ic did not halve after R=2k');

      // Advance 100 ms under new tau=200ms
      const batchAfter = await bridge.runBatch(100, 0.001, 20);
      const vcAfter = batchAfter.latestSample.capacitorVoltages['c1'];
      const exactAfter = 5.0 - (5.0 - vcBeforeEdit) * Math.exp(-0.1 / 0.2);
      assert(Math.abs(vcAfter - exactAfter) < 0.0005, `post-edit Vc=${vcAfter} vs ${exactAfter}`);

      // 10. Worker error handling (short circuit + invalid resistance; worker stays usable)
      let shortCaught = false;
      try {
        await bridge.solveDc({
          components: [
            { id: 'gnd', kind: { type: 'ground' } },
            {
              id: 'v1',
              kind: { type: 'voltage_source', voltage_v: 5.0, internal_resistance_ohms: null },
            },
          ],
          wires: [
            {
              id: 'w0',
              from: { componentId: 'v1', pinId: 'neg' },
              to: { componentId: 'gnd', pinId: 'gnd' },
              kind: { kind: 'ideal' },
            },
            {
              id: 'w1',
              from: { componentId: 'v1', pinId: 'pos' },
              to: { componentId: 'v1', pinId: 'neg' },
              kind: { kind: 'ideal' },
            },
          ],
        });
      } catch (err) {
        shortCaught = err.diagnostics?.some((d) => d.code === 'direct_short_circuit') ?? false;
      }
      assert(shortCaught, 'short circuit error was not surfaced with diagnostics');

      let badParamCaught = false;
      try {
        await bridge.updateParameter('r1', { kind: 'resistance', resistance_ohms: -10 });
      } catch {
        badParamCaught = true;
      }
      assert(badParamCaught, 'invalid resistance update was not rejected');
      const checkHealthy = await bridge.inspectState();
      assert(checkHealthy.valid === true, 'session corrupted after rejected update');

      // 12. Reproducibility across two identical nonlinear LED+RC runs
      const ledRcGraph = {
        components: [
          { id: 'gnd', kind: { type: 'ground' } },
          {
            id: 'v1',
            kind: { type: 'voltage_source', voltage_v: 5.0, internal_resistance_ohms: null },
          },
          { id: 'r1', kind: { type: 'resistor', resistance_ohms: 220.0 } },
          {
            id: 'led1',
            kind: {
              type: 'led',
              params: { isA: 1e-18, n: 1.9, vtV: 0.02585, rsOhms: 5.0, gMin: 1e-12 },
            },
          },
          {
            id: 'c1',
            kind: { type: 'capacitor', capacitance_f: 47e-6, initial_voltage_v: 0.0 },
          },
        ],
        wires: [
          { id: 'w0', from: { componentId: 'v1', pinId: 'neg' }, to: { componentId: 'gnd', pinId: 'gnd' }, kind: { kind: 'ideal' } },
          { id: 'w1', from: { componentId: 'v1', pinId: 'pos' }, to: { componentId: 'r1', pinId: 'a' }, kind: { kind: 'ideal' } },
          { id: 'w2', from: { componentId: 'r1', pinId: 'b' }, to: { componentId: 'led1', pinId: 'anode' }, kind: { kind: 'ideal' } },
          { id: 'w3', from: { componentId: 'r1', pinId: 'b' }, to: { componentId: 'c1', pinId: 'pos' }, kind: { kind: 'ideal' } },
          { id: 'w4', from: { componentId: 'led1', pinId: 'cathode' }, to: { componentId: 'gnd', pinId: 'gnd' } , kind: { kind: 'ideal' } },
          { id: 'w5', from: { componentId: 'c1', pinId: 'neg' }, to: { componentId: 'gnd', pinId: 'gnd' }, kind: { kind: 'ideal' } },
        ],
      };

      await bridge.start({ graph: ledRcGraph, method: 'backward_euler', dtS: 0.0005, autoRun: false });
      const runA = await bridge.runBatch(100, 0.0005, 20);
      await bridge.start({ graph: ledRcGraph, method: 'backward_euler', dtS: 0.0005, autoRun: false });
      const runB = await bridge.runBatch(100, 0.0005, 20);
      assert(JSON.stringify(runA.latestSample) === JSON.stringify(runB.latestSample), 'runs not reproducible');

      // Performance & memory measurements (5,000-step chunked batch + concurrent inspect latency + 10,000-step soak)
      const memBefore = performance.memory ? performance.memory.usedJSHeapSize : null;
      await bridge.start({ graph: rcGraph, method: 'trapezoidal', dtS: 0.0001, autoRun: false });
      const perfT0 = performance.now();
      const perfBatch = await bridge.runBatch(5000, 0.0001, 100);
      const perfElapsedMs = performance.now() - perfT0;

      // Measure round-trip responsiveness during an active chunked batch
      const activeBatchPromise = bridge.runBatch(3000, 0.0001, 50);
      const pingT0 = performance.now();
      await bridge.inspectState();
      const pingLatencyMs = performance.now() - pingT0;
      await activeBatchPromise;

      // Finish 10,000-step soak (5000 + 3000 + 2000)
      await bridge.runBatch(2000, 0.0001, 50);
      const memAfter = performance.memory ? performance.memory.usedJSHeapSize : null;

      await bridge.stop();

      return {
        engineStage: initInfo.stage,
        dividerV: vDiv,
        dividerIMa: iDiv * 1000,
        vcTau,
        exactTau,
        vcBeforeEdit,
        vcAfterEditTau: vcAfter,
        exactAfterEditTau: exactAfter,
        ledRcFinalV: runA.latestSample.capacitorVoltages['c1'],
        ledRcFinalIMa: runA.latestSample.branchCurrents['led1'] * 1000,
        telemetryBatchesObserved: telemetryEvents.length,
        telemetryAvgBytesPerBatch: Math.round(telemetryBytes / telemetryEvents.length),
        perf5000StepsMs: Number(perfElapsedMs.toFixed(2)),
        throughputStepsPerSec: Math.round((perfBatch.stepsExecuted / perfElapsedMs) * 1000),
        workerPingDuringBatchMs: Number(pingLatencyMs.toFixed(2)),
        jsHeapBeforeBytes: memBefore,
        jsHeapAfter10kStepsBytes: memAfter,
      };
    });

    // Mode switcher smoke test in real Edge
    await page.getByRole('button', { name: /^Legacy PULSE v4$/i }).click();
    await page.waitForSelector('text=PULSE v4 Interactive Bench', { timeout: 5000 });
    await page.getByRole('button', { name: /^Circuit Studio$/i }).click();
    await page.waitForSelector('text=Component Library', {
      timeout: 5000,
    });

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(
      consoleErrors.length,
      0,
      `Console errors: ${consoleErrors.join('; ')} | HTTP failures: ${httpFailures.join('; ')}`
    );

    console.log('=== EDGE REAL-BROWSER WASM + WORKER VERIFICATION PASSED ===');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    if (browser) await browser.close();
    previewProc.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
