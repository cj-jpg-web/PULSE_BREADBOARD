import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR =
  'C:\\Users\\Cedrick unida\\.gemini\\antigravity\\brain\\18197423-d8af-4774-910b-4f5a0633b83c';
const PORT = 4182;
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
    // 1. Zener 5.1V Shunt Regulator (12V -> 470 Ohm -> dz1 cathode)
    // =========================================================================
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.getByLabel('Project Name').fill('M2.1 Zener 5.1V Regulator');

    await page.locator('[data-palette-id="core.dc_source"]').click();
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click();
    await page.locator('[data-palette-id="core.zener_diode"]').click();

    // Drag dz1 cleanly below r1 so wires form a neat rectangular loop without overlapping component bodies
    const dzBox = await page.locator('[data-component-id="dz1"] rect').first().boundingBox();
    assert(dzBox, 'dz1 bbox');
    await page.mouse.move(dzBox.x + dzBox.width / 2, dzBox.y + dzBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(dzBox.x + dzBox.width / 2 - 60, dzBox.y + dzBox.height / 2 + 126, { steps: 6 });
    await page.mouse.up();

    await page.locator('[data-component-id="v1"]').click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('12');
    await page.locator('aside input[type="number"]').first().blur();

    await page.locator('[data-component-id="r1"]').click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('470');
    await page.locator('aside input[type="number"]').first().blur();

    await page.getByRole('button', { name: /^Wire$/i }).click();
    await page.locator('select[aria-label="Wire Model"]').selectOption('current_probe');
    await clickWireBetween(page, 'v1:pos', 'r1:a');
    await page.locator('select[aria-label="Wire Model"]').selectOption('ideal');
    await clickWireBetween(page, 'r1:b', 'dz1:cathode');
    await clickWireBetween(page, 'dz1:anode', 'gnd1:gnd');
    await clickWireBetween(page, 'v1:neg', 'gnd1:gnd');
    await page.getByRole('button', { name: /^Select$/i }).click();

    await page.locator('[data-testid="toggle-voltage-overlay"]').click();
    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")', {
      timeout: 10000,
    });

    await page.locator('[data-component-id="dz1"] rect').first().click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("reverse_breakdown")');
    const zRegionAttr = await page
      .locator('[data-component-id="dz1"] g[data-diode-region]')
      .getAttribute('data-diode-region');
    assert.equal(zRegionAttr, 'reverse_breakdown');

    await pickMultimeterProbe(page, 'red', 'dz1:cathode');
    await pickMultimeterProbe(page, 'black', 'gnd1:gnd');
    const zenerVText = await page.locator('[data-testid="multimeter-value"]').textContent();
    const vZener = parseFloat(zenerVText ?? '0');
    assert(vZener > 5.05 && vZener < 5.45, `Expected ~5.2V Zener regulation, got ${zenerVText}`);

    const screenshotZener = path.join(ARTIFACT_DIR, 'm2_1_zener_regulator.png');
    await page.screenshot({ path: screenshotZener, fullPage: false });

    // =========================================================================
    // 2. Bidirectional 15V TVS Surge Clamp (+40V and -40V through 2 Ohm)
    // =========================================================================
    await page.getByRole('button', { name: /^New$/i }).click();
    await page.getByLabel('Project Name').fill('M2.1 Bidirectional TVS Surge Clamp');

    await page.locator('[data-palette-id="core.dc_source"]').click();
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click();
    await page.locator('[data-palette-id="core.tvs_diode"]').click();

    // Drag tvs1 below r1 for a clean non-overlapping rectangular clamp loop
    const tvsBox = await page.locator('[data-component-id="tvs1"] rect').first().boundingBox();
    assert(tvsBox, 'tvs1 bbox');
    await page.mouse.move(tvsBox.x + tvsBox.width / 2, tvsBox.y + tvsBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(tvsBox.x + tvsBox.width / 2 - 60, tvsBox.y + tvsBox.height / 2 + 126, { steps: 6 });
    await page.mouse.up();

    await page.locator('[data-component-id="v1"]').click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('40');
    await page.locator('aside input[type="number"]').first().blur();

    await page.locator('[data-component-id="r1"]').click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('2');
    await page.locator('aside input[type="number"]').first().blur();

    await page.getByRole('button', { name: /^Wire$/i }).click();
    await page.locator('select[aria-label="Wire Model"]').selectOption('current_probe');
    await clickWireBetween(page, 'v1:pos', 'r1:a');
    await page.locator('select[aria-label="Wire Model"]').selectOption('ideal');
    await clickWireBetween(page, 'r1:b', 'tvs1:anode');
    await clickWireBetween(page, 'tvs1:cathode', 'gnd1:gnd');
    await clickWireBetween(page, 'v1:neg', 'gnd1:gnd');
    await page.getByRole('button', { name: /^Select$/i }).click();

    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")');

    await page.locator('[data-component-id="tvs1"] rect').first().click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("clamping_positive")');
    await pickMultimeterProbe(page, 'red', 'tvs1:anode');
    await pickMultimeterProbe(page, 'black', 'gnd1:gnd');
    const posClampText = await page.locator('[data-testid="multimeter-value"]').textContent();
    const vPosClamp = parseFloat(posClampText ?? '0');
    assert(vPosClamp > 16.5 && vPosClamp < 24.0, `Expected +TVS clamp ~17-22V, got ${posClampText}`);

    const screenshotTvs = path.join(ARTIFACT_DIR, 'm2_1_tvs_clamp.png');
    await page.screenshot({ path: screenshotTvs, fullPage: false });

    // Flip source to -40V -> symmetrical negative clamping
    await page.locator('[data-component-id="v1"]').click({ force: true });
    await page.locator('aside input[type="number"]').first().fill('-40');
    await page.locator('aside input[type="number"]').first().blur();
    await page.locator('[data-component-id="tvs1"] rect').first().click({ force: true });
    await page.waitForSelector('[data-testid="inspector-diode-region"]:has-text("clamping_negative")');
    const negClampText = await page.locator('[data-testid="multimeter-value"]').textContent();
    const vNegClamp = parseFloat(negClampText ?? '0');
    assert(
      Math.abs(vPosClamp + vNegClamp) < 0.02,
      `Expected symmetrical ±TVS clamp, got +${vPosClamp} vs ${vNegClamp}`
    );

    // Legacy PULSE v4 regression switch check
    await page.getByRole('button', { name: /Legacy PULSE v4/i }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Circuit Studio/i }).click();

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          zenerRegulatedV: +vZener.toFixed(4),
          tvsPosClampV: +vPosClamp.toFixed(4),
          tvsNegClampV: +vNegClamp.toFixed(4),
          screenshots: [screenshotZener, screenshotTvs],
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
  console.error('M2.1 Edge verification FAILED:', err);
  process.exit(1);
});
