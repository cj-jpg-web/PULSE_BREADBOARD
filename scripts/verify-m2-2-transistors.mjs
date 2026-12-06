import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR =
  'C:\\Users\\Cedrick unida\\.gemini\\antigravity\\brain\\18197423-d8af-4774-910b-4f5a0633b83c';
const PORT = 4183;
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

async function dragDown(page, compId, dx, dy) {
  const box = await page.locator(`[data-component-id="${compId}"] rect`).first().boundingBox();
  assert(box, `${compId} bbox`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 6 });
  await page.mouse.up();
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
    // 1. NPN BJT Common-Emitter Switch (Cutoff -> Forward Active -> Saturation)
    // =========================================================================
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.getByLabel('Project Name').fill('M2.2 NPN Common-Emitter Switch');

    await page.locator('[data-palette-id="core.dc_source"]').click(); // v1 (Vcc=5V)
    await page.locator('[data-palette-id="core.dc_source"]').click(); // v2 (Vbase)
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click(); // r1 (Rc=470)
    await page.locator('[data-palette-id="core.resistor"]').click(); // r2 (Rb=220k)
    await page.locator('[data-palette-id="core.npn_bjt"]').click(); // q1

    await dragDown(page, 'v2', -80, 144);
    await dragDown(page, 'r2', -140, 144);
    await dragDown(page, 'q1', -80, 126);

    await page.locator('[data-component-id="r1"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('470');
    await page.locator('aside input[type="number"]').first().blur();

    await page.locator('[data-component-id="r2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('220000');
    await page.locator('aside input[type="number"]').first().blur();

    await page.locator('[data-component-id="v2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('0');
    await page.locator('aside input[type="number"]').first().blur();

    await page.getByRole('button', { name: /^Wire$/i }).click();
    await page.locator('select[aria-label="Wire Model"]').selectOption('current_probe');
    await clickWireBetween(page, 'r1:b', 'q1:collector');
    await page.locator('select[aria-label="Wire Model"]').selectOption('ideal');
    await clickWireBetween(page, 'v1:pos', 'r1:a');
    await clickWireBetween(page, 'v1:neg', 'gnd1:gnd');
    await clickWireBetween(page, 'v2:neg', 'gnd1:gnd');
    await clickWireBetween(page, 'v2:pos', 'r2:a');
    await clickWireBetween(page, 'r2:b', 'q1:base');
    await clickWireBetween(page, 'q1:emitter', 'gnd1:gnd');
    await page.getByRole('button', { name: /^Select$/i }).click();

    await page.locator('[data-testid="toggle-voltage-overlay"]').click();
    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")');

    // Cutoff at Vbase = 0V
    await page.locator('[data-component-id="q1"] rect').first().click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("cutoff")');

    // Forward Active at Vbase = 5V with Rb = 220k
    await page.locator('[data-component-id="v2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('5');
    await page.locator('aside input[type="number"]').first().blur();
    await page.locator('[data-component-id="q1"] rect').first().click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("forward_active")');

    // Saturation at Rb = 4.7k
    await page.locator('[data-component-id="r2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('4700');
    await page.locator('aside input[type="number"]').first().blur();
    await page.locator('[data-component-id="q1"] rect').first().click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("saturation")');

    await pickMultimeterProbe(page, 'red', 'q1:collector');
    await pickMultimeterProbe(page, 'black', 'q1:emitter');
    const vceText = await page.locator('[data-testid="multimeter-value"]').textContent();
    const vceSat = parseFloat(vceText ?? '99');
    assert(vceSat > 0 && vceSat < 0.25, `Expected saturated Vce < 0.25V, got ${vceText}`);

    const screenshotBjt = path.join(ARTIFACT_DIR, 'm2_2_bjt_switch.png');
    await page.screenshot({ path: screenshotBjt, fullPage: false });

    // =========================================================================
    // 2. NMOS Low-Side Switch (Cutoff -> Triode -> Saturation)
    // =========================================================================
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.getByLabel('Project Name').fill('M2.2 NMOS Low-Side Switch');

    await page.locator('[data-palette-id="core.dc_source"]').click(); // v1 (12V)
    await page.locator('[data-palette-id="core.dc_source"]').click(); // v2 (Vgate)
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click(); // r1 (100 Ohm)
    await page.locator('[data-palette-id="core.nmos"]').click(); // m1

    await dragDown(page, 'v2', -80, 144);
    await dragDown(page, 'm1', -120, 144);

    await page.locator('[data-component-id="v1"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('12');
    await page.locator('aside input[type="number"]').first().blur();

    await page.locator('[data-component-id="r1"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('100');
    await page.locator('aside input[type="number"]').first().blur();

    await page.locator('[data-component-id="v2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('0');
    await page.locator('aside input[type="number"]').first().blur();

    await page.getByRole('button', { name: /^Wire$/i }).click();
    await page.locator('select[aria-label="Wire Model"]').selectOption('current_probe');
    await clickWireBetween(page, 'r1:b', 'm1:drain');
    await page.locator('select[aria-label="Wire Model"]').selectOption('ideal');
    await clickWireBetween(page, 'v1:pos', 'r1:a');
    await clickWireBetween(page, 'v1:neg', 'gnd1:gnd');
    await clickWireBetween(page, 'v2:neg', 'gnd1:gnd');
    await clickWireBetween(page, 'v2:pos', 'm1:gate');
    await clickWireBetween(page, 'm1:source', 'gnd1:gnd');
    await page.getByRole('button', { name: /^Select$/i }).click();

    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")');

    // Cutoff at Vg = 0V
    await page.locator('[data-component-id="m1"] rect').nth(1).click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("cutoff")');

    // Saturation (active current source) at Vg = 2.5V
    await page.locator('[data-component-id="v2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('2.5');
    await page.locator('aside input[type="number"]').first().blur();
    await page.locator('[data-component-id="m1"] rect').nth(1).click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("saturation")');

    // Triode at Vg = 5.0V
    await page.locator('[data-component-id="v2"] rect').first().click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('5');
    await page.locator('aside input[type="number"]').first().blur();
    await page.locator('[data-component-id="m1"] rect').nth(1).click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("triode")');

    await pickMultimeterProbe(page, 'red', 'm1:drain');
    await pickMultimeterProbe(page, 'black', 'm1:source');
    const vdsText = await page.locator('[data-testid="multimeter-value"]').textContent();
    const vdsTri = parseFloat(vdsText ?? '99');
    assert(vdsTri > 0 && vdsTri < 0.25, `Expected triode Vds < 0.25V, got ${vdsText}`);

    const screenshotMosfet = path.join(ARTIFACT_DIR, 'm2_2_mosfet_switch.png');
    await page.screenshot({ path: screenshotMosfet, fullPage: false });

    // Legacy PULSE v4 switch check
    await page.getByRole('button', { name: /Legacy PULSE v4/i }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Circuit Studio/i }).click();

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          bjtVceSatV: +vceSat.toFixed(4),
          nmosVdsTriodeV: +vdsTri.toFixed(4),
          screenshots: [screenshotBjt, screenshotMosfet],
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
  console.error('M2.2 Edge verification FAILED:', err);
  process.exit(1);
});
