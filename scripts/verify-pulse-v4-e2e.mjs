import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR =
  'C:\\Users\\Cedrick unida\\.gemini\\antigravity\\brain\\18197423-d8af-4774-910b-4f5a0633b83c';
const PORT = 4185;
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

async function waitSimAdvance(page, minDeltaS = 0.022) {
  const readTime = async () => {
    const txt = await page.locator('[data-testid="sim-status-badge"]').innerText();
    const m = txt.match(/TRAN\s+([\d.]+)s/);
    return m ? Number(m[1]) : 0;
  };
  const t0 = await readTime();
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const t = await readTime();
    if (t >= t0 + minDeltaS) return t;
    await page.waitForTimeout(80);
  }
  throw new Error(`Simulation did not advance by ${minDeltaS}s from t0=${t0}`);
}

async function selectComp(page, instanceId) {
  await page.locator(`[data-component-id="${instanceId}"]`).first().evaluate((el) =>
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  );
  await page.waitForTimeout(80);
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

    // 1. Default landing renders complete 5-zone PULSE v4 bench + PULSE Monitor
    await page.waitForSelector('[data-testid="pulse-zone-frames"]');
    await page.waitForSelector('[data-testid="pulse-peripherals-panel"]');
    for (const id of ['bb1', 'bb2', 'bb3', 'ipem', 'ct1', 'fan1', 'kettle1', 'oled1', 'pcf1']) {
      await page.waitForSelector(`[data-component-id="${id}"]`);
    }
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'pulse_v4_full_bench.png'),
      fullPage: false,
    });

    // Check Provenance badge & hardware photo in PropertyInspector
    await selectComp(page, 'ipem');
    await page.waitForSelector('[data-testid="inspector-unverified-badge"]');

    // 2. Start live simulation -> verify 3.3V, OLED, I2C ACKs, Fan/Kettle/Main CT power
    await page.getByRole('button', { name: /^Run$/i }).click();
    await waitSimAdvance(page, 0.025);

    const oledText = await page.locator('[data-testid="pulse-oled-screen"]').innerText();
    assert(oledText.includes('MAINS'), `Expected OLED MAINS display, got:\n${oledText}`);
    for (const dev of ['oled', 'pcf', 'ds3231', 'tmp102', 'ads1115']) {
      const devTxt = await page.locator(`[data-i2c-device="${dev}"]`).innerText();
      assert(devTxt.includes('ACK'), `Expected ACK on ${dev}, got: ${devTxt}`);
    }

    const parseWatts = (sel) =>
      page
        .locator(sel)
        .innerText()
        .then((t) => {
          const m = t.match(/(-?\d+)\s*W/);
          return m ? Number(m[1]) : 0;
        });

    const w1 = await parseWatts('[data-atm-channel="ct1"]');
    const w2 = await parseWatts('[data-atm-channel="ct2"]');
    const w3 = await parseWatts('[data-atm-channel="ct3"]');
    assert(w2 >= 45 && w2 <= 85, `Expected CT2 Fan ~65W, got ${w2}W`);
    assert(w3 >= 1150 && w3 <= 1350, `Expected CT3 Kettle ~1250W, got ${w3}W`);
    assert(w1 >= 1200 && w1 <= 1450, `Expected CT1 Main ~1315W, got ${w1}W`);

    // Check Oscilloscope with PULSE quick-probe presets
    await page.locator('[data-testid="tab-oscilloscope"]').click();
    await page.waitForSelector('[data-testid="scope-pulse-presets"]');
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'pulse_v4_running_scope.png'),
      fullPage: false,
    });
    await page.locator('[data-testid="tab-pulse-monitor"]').click();

    // 3. Delete wire w-bb1-out-pos -> verify IPEM loses 3.3V -> restore via PULSE v4 button
    await page.locator('[data-zone-preset="bb1"]').click();
    await page.locator('[data-wire-id="w-bb1-out-pos"]').evaluate((el) =>
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    );
    await page.getByRole('button', { name: /^Delete$/i }).click();
    await waitSimAdvance(page, 0.02);
    const oledAfterCut = await page.locator('[data-testid="pulse-oled-screen"]').innerText();
    assert(
      oledAfterCut.includes('OFF') || oledAfterCut.includes('3V3: 0'),
      `Expected OLED off after cutting w-bb1-out-pos, got:\n${oledAfterCut}`
    );

    await page.locator('[data-testid="btn-load-pulse"]').click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("STOPPED")');

    // 4. R_lim = 0r_short -> D17 burns open on surge -> capture PNG -> Repair Burned
    await page.locator('[data-zone-preset="bb1"]').click();
    await selectComp(page, 'r_lim');
    await page.locator('select[data-param-key="rLimMode"]').selectOption('0r_short');
    await page.getByRole('button', { name: /^Run$/i }).click();
    await waitSimAdvance(page, 0.018);

    const alertsD17 = await page.locator('[data-testid="pulse-alerts-list"]').innerText();
    assert(alertsD17.includes('D17'), `Expected D17 fault alert, got:\n${alertsD17}`);
    await page.locator('[data-zone-preset="all"]').click();
    await page.waitForTimeout(150);
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'pulse_v4_fault_d17.png'),
      fullPage: false,
    });

    await selectComp(page, 'r_lim');
    await page.locator('select[data-param-key="rLimMode"]').selectOption('2r2');
    await page.locator('[data-testid="btn-repair-burned"]').click();
    await waitSimAdvance(page, 0.025);
    const oledRepaired = await page.locator('[data-testid="pulse-oled-screen"]').innerText();
    assert(oledRepaired.includes('MAINS'), `Expected OLED recovered after Repair, got:\n${oledRepaired}`);

    // 5. TVS missing + 35V AVIDUS surge -> AP63203 destroyed -> Repair & restore
    await selectComp(page, 'd1_tvs');
    await page.locator('select[data-param-key="tvsMode"]').selectOption('missing');
    await selectComp(page, 'avidus');
    const vInput = page.locator('#param-voltageV');
    await vInput.fill('35');
    await page.waitForTimeout(180);
    const alertsAp = await page.locator('[data-testid="pulse-alerts-list"]').innerText();
    assert(alertsAp.includes('AP63203'), `Expected AP63203 overvoltage fault, got:\n${alertsAp}`);

    await selectComp(page, 'avidus');
    await page.locator('#param-voltageV').fill('12.6');
    await selectComp(page, 'd1_tvs');
    await page.locator('select[data-param-key="tvsMode"]').selectOption('p6ke15a');
    await page.locator('[data-testid="btn-repair-burned"]').click();
    await waitSimAdvance(page, 0.025);

    // 6. PCF8574AT 0x3C clash
    await selectComp(page, 'pcf1');
    await page.locator('select[data-param-key="variant"]').selectOption('pcf8574at_0x3c');
    await page.waitForTimeout(150);
    const pcfStatus = await page.locator('[data-i2c-device="pcf"]').innerText();
    assert(pcfStatus.includes('0x3C CLASH'), `Expected 0x3C clash status, got: ${pcfStatus}`);
    await page.locator('select[data-param-key="variant"]').selectOption('pcf8574t_0x20');

    // 7. CT1 L+N cancellation & Reversed polarity
    await page.locator('[data-zone-preset="cts"]').click();
    await selectComp(page, 'ct1');
    await page.locator('select[data-param-key="clampWiring"]').selectOption('l_plus_n');
    await waitSimAdvance(page, 0.03);
    const wCancelled = await parseWatts('[data-atm-channel="ct1"]');
    assert(Math.abs(wCancelled) < 35, `Expected ~0W on L+N CT1, got ${wCancelled}W`);

    await page.locator('select[data-param-key="clampWiring"]').selectOption('reversed');
    await waitSimAdvance(page, 0.03);
    const wRev = await parseWatts('[data-atm-channel="ct1"]');
    assert(wRev < -1100, `Expected negative Watts on reversed CT1, got ${wRev}W`);
    await page.locator('select[data-param-key="clampWiring"]').selectOption('l_only');

    // 8. Save -> New (Empty) -> Reload -> Load persisted project
    await page.getByLabel('Project Name').fill('Saved PULSE Bench E2E');
    await page.getByRole('button', { name: /^Save$/i }).click();
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-component-id]').length === 0);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("STOPPED")');
    await page.getByRole('button', { name: /^Load$/i }).click();
    await page.locator('[data-testid="load-project-pulse-v4-ipem-bench"]').click();
    await page.waitForSelector('[data-component-id="ipem"]');
    const reloadedName = await page.getByLabel('Project Name').inputValue();
    assert.equal(reloadedName, 'Saved PULSE Bench E2E', 'Expected persisted project name after Load');

    assert.equal(pageErrors.length, 0, `Uncaught pageerrors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);

    console.log(
      `PASS PULSE v4 E2E: W1=${w1}W, W2=${w2}W, W3=${w3}W, W1_LN=${wCancelled}W, W1_REV=${wRev}W`
    );
  } finally {
    if (browser) await browser.close();
    previewProc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
