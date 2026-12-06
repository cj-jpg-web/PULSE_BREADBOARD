import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR =
  'C:\\Users\\Cedrick unida\\.gemini\\antigravity\\brain\\18197423-d8af-4774-910b-4f5a0633b83c';
const PORT = 4181;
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

async function clickWireBetween(page, fromKey, toKey) {
  await page.locator(`[data-terminal-key="${fromKey}"]`).click({ force: true });
  await page.locator(`[data-terminal-key="${toKey}"]`).click({ force: true });
}

async function pickMultimeterProbe(page, color, termKey) {
  await page.locator(`[data-testid="mm-pick-${color}"]`).click();
  await page.locator(`[data-terminal-key="${termKey}"]`).click({ force: true });
}

async function main() {
  const previewProc = await startVitePreview();
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 920 },
    });
    const page = await context.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const loc = msg.location();
        if (loc?.url?.endsWith('/favicon.ico')) return;
        consoleErrors.push(`${msg.text()} (${loc?.url ?? 'no-url'})`);
      }
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("STOPPED")', {
      timeout: 15000,
    });

    // =========================================================================
    // CIRCUIT A: LED + Switch + CurrentProbe + Ideal wire + Breadboard + Floating R2
    // =========================================================================
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.getByLabel('Project Name').fill('M1.5 LED & Multimeter Bench');

    await page.locator('[data-palette-id="core.breadboard_400"]').click();
    await page.locator('[data-palette-id="core.dc_source"]').click();
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.spst_switch"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click(); // r1
    await page.locator('[data-palette-id="core.led"]').click();

    // Wire primary feed with CurrentProbe, rest with Ideal wires
    await page.getByRole('button', { name: /^Wire$/i }).click();
    await page.locator('select[aria-label="Wire Model"]').selectOption('current_probe');
    await clickWireBetween(page, 'v1:pos', 'bb1:T+:2');

    await page.locator('select[aria-label="Wire Model"]').selectOption('ideal');
    await clickWireBetween(page, 'bb1:T+:5', 'sw1:a');
    await clickWireBetween(page, 'sw1:b', 'bb1:j:5');
    await clickWireBetween(page, 'bb1:f:5', 'r1:a');
    await clickWireBetween(page, 'r1:b', 'bb1:f:12');
    await clickWireBetween(page, 'bb1:j:12', 'led1:anode');
    await clickWireBetween(page, 'led1:cathode', 'bb1:T-:12');
    await clickWireBetween(page, 'bb1:T-:2', 'v1:neg');
    await clickWireBetween(page, 'bb1:T-:1', 'gnd1:gnd');

    await page.getByRole('button', { name: /^Select$/i }).click();

    // Before Run, toggle Node Voltage Overlay -> unsolved nodes explicitly show UNDEF
    await page.locator('[data-testid="toggle-voltage-overlay"]').click();
    await page.waitForSelector('[data-testid="node-voltage-overlay"]');
    await page.waitForSelector('[data-testid="voltage-overlay-legend"]');
    const preSolveVoltageText = await page
      .locator('[data-voltage-badge="r1:a"] text')
      .textContent();
    assert.equal(preSolveVoltageText?.trim(), 'UNDEF', 'Unsolved terminal should display UNDEF');

    // Run DC simulation -> overlay updates to solved voltages
    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")', {
      timeout: 10000,
    });

    // Close switch sw1 so current flows
    await page.locator('[data-component-id="sw1"]').click({ force: true });
    const swCheckbox = page.locator('aside input[type="checkbox"]');
    if (!(await swCheckbox.isChecked())) {
      await swCheckbox.click();
    }

    // 1) Wire current visualization safeguards: current_probe active, ideal NOT active
    await page.waitForSelector('g[data-wire-kind="current_probe"][data-current-active="true"]', {
      timeout: 5000,
    });
    const idealAnimatedCount = await page
      .locator('g[data-wire-kind="ideal"][data-current-active="true"]')
      .count();
    assert.equal(idealAnimatedCount, 0, 'Ideal wires must never show animated current');

    // Verify solved voltage badge on r1:a (+5.00V) and breadboard rail badges
    const solvedR1Voltage = await page
      .locator('[data-voltage-badge="r1:a"] text')
      .textContent();
    assert(
      solvedR1Voltage && solvedR1Voltage.includes('5.00V'),
      `Expected r1:a badge ~5.00V, got ${solvedR1Voltage}`
    );
    const railCount = await page.locator('[data-rail-voltage-badge]').count();
    assert(railCount >= 4, 'Breadboard rail voltage badges should render');

    // Open switch -> current drops to 0 and animation stops
    await swCheckbox.uncheck();
    await page.waitForSelector('g[data-wire-kind="current_probe"][data-current-active="false"]', {
      timeout: 5000,
    });
    await swCheckbox.check();
    await page.waitForSelector('g[data-wire-kind="current_probe"][data-current-active="true"]', {
      timeout: 5000,
    });

    // 2) Multimeter Mode: DC Voltage across v1:pos and gnd1:gnd -> +5.0000 VDC
    await page.locator('[data-testid="tab-multimeter"]').click();
    await page.locator('[data-testid="mm-mode-voltage"]').click();
    await pickMultimeterProbe(page, 'red', 'v1:pos');
    await pickMultimeterProbe(page, 'black', 'gnd1:gnd');
    const vText = await page.locator('[data-testid="multimeter-value"]').textContent();
    assert(
      vText && Math.abs(parseFloat(vText) - 5.0) < 0.01,
      `Expected +5.0000 VDC on multimeter, got ${vText}`
    );

    // 3) Multimeter Mode: Current Series -> ideal wire rejected, 1-click convert works, r1 current ~ 14.1 mA
    await page.locator('[data-testid="mm-mode-current_series"]').click();
    const curSelect = page.locator('[data-testid="mm-current-target-select"]');
    await curSelect.selectOption('comp:r1');
    const r1CurrText = await page.locator('[data-testid="multimeter-value"]').textContent();
    const r1Ma = parseFloat(r1CurrText ?? '0');
    assert(r1Ma > 10 && r1Ma < 18, `Expected ~14.1 mA through r1, got ${r1CurrText}`);

    // Pick an ideal wire -> must reject with warning + offer convert
    const idealOptValue = await curSelect.evaluate((sel) => {
      const opt = Array.from(sel.options).find((o) => o.text.includes('(ideal)'));
      return opt ? opt.value : '';
    });
    assert(idealOptValue, 'Expected at least one ideal wire in selector');
    await curSelect.selectOption(idealOptValue);
    await page.waitForSelector('[data-testid="multimeter-error"]');
    await page.locator('[data-testid="mm-convert-wire-probe"]').click();
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="multimeter-error"]')
    );

    // Capture Circuit A visual screenshot before stopping
    await page.locator('[data-testid="mm-mode-voltage"]').click();
    await pickMultimeterProbe(page, 'red', 'led1:anode');
    await pickMultimeterProbe(page, 'black', 'led1:cathode');
    const screenshotA = path.join(ARTIFACT_DIR, 'm1_5_circuit_a_led.png');
    await page.screenshot({ path: screenshotA, fullPage: false });

    // 4) Multimeter Mode: Isolated Resistance (blocked while RUNNING, works when STOPPED)
    await page.locator('[data-testid="mm-mode-resistance_isolated"]').click();
    await pickMultimeterProbe(page, 'red', 'r1:a');
    await pickMultimeterProbe(page, 'black', 'r1:b');
    await page.waitForSelector('[data-testid="multimeter-error"]');

    // Add spare isolated 220 Ohm resistor r2 and stop simulation to measure isolated resistance
    await page.getByRole('button', { name: /^Stop$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("STOPPED")');
    await page.locator('[data-palette-id="core.resistor"]').click(); // r2 (220 Ohm)
    await pickMultimeterProbe(page, 'red', 'r2:a');
    await pickMultimeterProbe(page, 'black', 'r2:b');
    await page.locator('[data-testid="mm-run-impedance"]').click();
    await page.waitForFunction(() => {
      const v = document.querySelector('[data-testid="multimeter-value"]')?.textContent ?? '';
      return v.includes('220.00');
    });

    // Shorted-probe rejection test
    await pickMultimeterProbe(page, 'black', 'r2:a');
    await page.locator('[data-testid="mm-run-impedance"]').click();
    await page.waitForSelector('[data-testid="multimeter-error"]');

    // 6) Multimeter Mode: Continuity De-energized (PASS closed switch, OL open switch)
    await page.locator('[data-testid="mm-mode-continuity_deenergized"]').click();
    await pickMultimeterProbe(page, 'red', 'sw1:a');
    await pickMultimeterProbe(page, 'black', 'sw1:b');
    await page.locator('[data-testid="mm-run-impedance"]').click();
    await page.waitForSelector('[data-testid="multimeter-continuity"]:has-text("BEEP / PASS")');

    // Open sw1 -> continuity becomes NO CONTINUITY & OL
    await page.locator('[data-component-id="sw1"]').click({ force: true });
    await page.locator('aside input[type="checkbox"]').uncheck();
    await page.locator('[data-testid="mm-run-impedance"]').click();
    await page.waitForSelector('[data-testid="multimeter-continuity"]:has-text("NO CONTINUITY")');
    const contVal = await page.locator('[data-testid="multimeter-value"]').textContent();
    assert.equal(contVal?.trim(), 'OL', 'Open switch should measure OL');

    // =========================================================================
    // CIRCUIT B: RC Charging/Discharging + Oscilloscope + Capacitor Visualization
    // =========================================================================
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.getByLabel('Project Name').fill('M1.5 RC Transient Scope');

    await page.locator('[data-palette-id="core.dc_source"]').click();
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click();
    await page.locator('[data-palette-id="core.capacitor"]').click();

    // Update r1 to 1000 Ohm (default is 220 Ohm) -> tau = 1000 * 100e-6 = 0.1 s
    await page.locator('[data-component-id="r1"]').click({ force: true });
    const rInput = page.locator('aside input[type="number"]').first();
    await rInput.fill('1000');
    await rInput.blur();

    await page.getByRole('button', { name: /^Wire$/i }).click();
    await page.locator('select[aria-label="Wire Model"]').selectOption('current_probe');
    await clickWireBetween(page, 'v1:pos', 'r1:a');
    await clickWireBetween(page, 'r1:b', 'c1:pos');
    await page.locator('select[aria-label="Wire Model"]').selectOption('ideal');
    await clickWireBetween(page, 'c1:neg', 'gnd1:gnd');
    await clickWireBetween(page, 'v1:neg', 'gnd1:gnd');
    await page.getByRole('button', { name: /^Select$/i }).click();

    await page.getByLabel('Analysis Mode').selectOption('transient');
    await page.locator('[data-testid="tab-oscilloscope"]').click();
    await page.locator('[data-testid="scope-ch1-select"]').selectOption('c1:pos');
    await page.locator('[data-testid="scope-ch2-select"]').selectOption('r1:a');
    await page.locator('[data-testid="scope-method-select"]').selectOption('trapezoidal');
    await page.locator('[data-testid="scope-dt-select"]').selectOption('0.001');

    // Advance 100 steps -> t = 0.100 s = 1 tau -> V_C = 5 * (1 - e^-1) ≈ 3.1606 V
    await page.locator('[data-testid="scope-batch100-btn"]').click();
    await page.waitForFunction(() => {
      const t = document.querySelector('[data-testid="scope-cursor-readout"]')?.textContent ?? '';
      return t.includes('100.00 ms');
    });

    const ch1Text = await page.locator('[data-testid="scope-ch1-readout"]').textContent();
    const vcTau = parseFloat((ch1Text ?? '').replace('CH1:', ''));
    assert(
      Math.abs(vcTau - 3.1606) < 0.02,
      `RC charging at t=tau must be ~3.1606 V, got ${ch1Text}`
    );

    const capActivityChg = await page
      .locator('[data-component-id="c1"] g[data-cap-activity]')
      .getAttribute('data-cap-activity');
    assert.equal(capActivityChg, 'charging', 'Capacitor SVG should indicate charging');

    // Click Oscilloscope canvas to activate simulation-time cursor readout
    const scopeCanvas = page.locator('[data-testid="oscilloscope-canvas"]');
    const box = await scopeCanvas.boundingBox();
    assert(box, 'Oscilloscope canvas boundingBox must exist');
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.waitForSelector('[data-testid="scope-cursor-readout"]:has-text("(cursor)")');

    const screenshotB = path.join(ARTIFACT_DIR, 'm1_5_circuit_b_rc_scope.png');
    await page.screenshot({ path: screenshotB, fullPage: false });

    // Reconfigure for RC discharge with nonzero initialVoltageV = 5.0V and V_source = 0V
    await page.getByRole('button', { name: /^Stop$/i }).click();
    await page.locator('[data-component-id="v1"]').click({ force: true });
    const vInput = page.locator('aside input[type="number"]').first();
    await vInput.fill('0');
    await vInput.blur();

    await page.locator('[data-component-id="c1"]').click({ force: true });
    const capInputs = page.locator('aside input[type="number"]');
    await capInputs.nth(1).fill('5'); // initialVoltageV
    await capInputs.nth(1).blur();

    await page.locator('[data-testid="scope-batch100-btn"]').click();
    await page.waitForFunction(() => {
      const t = document.querySelector('[data-testid="scope-cursor-readout"]')?.textContent ?? '';
      return t.includes('100.00 ms');
    });

    const ch1Dis = await page.locator('[data-testid="scope-ch1-readout"]').textContent();
    const vcDisTau = parseFloat((ch1Dis ?? '').replace('CH1:', ''));
    assert(
      Math.abs(vcDisTau - 1.8394) < 0.02,
      `RC discharge from 5V at t=tau must be ~1.8394 V, got ${ch1Dis}`
    );
    const capActivityDis = await page
      .locator('[data-component-id="c1"] g[data-cap-activity]')
      .getAttribute('data-cap-activity');
    assert.equal(capActivityDis, 'discharging', 'Capacitor SVG should indicate discharging');

    // =========================================================================
    // PERFORMANCE & LEGACY REGRESSION CHECK
    // =========================================================================
    await page.locator('[data-testid="scope-run-pause-btn"]').click();
    await page.waitForTimeout(1500);
    const clickStart = performance.now();
    await page.locator('[data-testid="toggle-voltage-overlay"]').click();
    const interactionLatencyMs = performance.now() - clickStart;
    await page.locator('[data-testid="scope-run-pause-btn"]').click(); // Pause

    const metrics = await page.evaluate(() => {
      const mem = performance.memory
        ? {
            usedJSHeapMB: +(performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2),
            totalJSHeapMB: +(performance.memory.totalJSHeapSize / (1024 * 1024)).toFixed(2),
          }
        : null;
      return { mem };
    });

    // Legacy PULSE v4 Mode Switch Check
    await page.getByRole('button', { name: /Legacy PULSE v4/i }).click();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /Circuit Studio/i }).click();
    await page.waitForSelector('[data-testid="instruments-dock"]');

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          circuitALedResistorOhms: 220,
          circuitA_r1Ma: +r1Ma.toFixed(2),
          circuitB_vcChargeTau: +vcTau.toFixed(4),
          circuitB_vcDischargeTau: +vcDisTau.toFixed(4),
          interactionLatencyMs: +interactionLatencyMs.toFixed(2),
          memory: metrics.mem,
          screenshots: [screenshotA, screenshotB],
        },
        null,
        2
      )
    );
  } finally {
    if (browser) await browser.close();
    previewProc.kill();
  }
}

main().catch((err) => {
  console.error('M1.5 Edge acceptance verification FAILED:', err);
  process.exit(1);
});
