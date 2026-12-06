import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ARTIFACT_DIR =
  'C:\\Users\\Cedrick unida\\.gemini\\antigravity\\brain\\18197423-d8af-4774-910b-4f5a0633b83c';
const PORT = 4180;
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

async function main() {
  const previewProc = await startVitePreview();
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: EDGE_PATH,
      headless: true,
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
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

    // 1. Create a new circuit & name it
    await page.getByRole('button', { name: /^New$/i }).click();
    const nameInput = page.getByLabel('Project Name');
    await nameInput.fill('Breadboard LED Bench');

    // 2. Place 400-pt Breadboard, Battery (5V), Ground, Resistor (220), LED
    await page.locator('[data-palette-id="core.breadboard_400"]').click();
    await page.locator('[data-palette-id="core.battery"]').click();
    await page.locator('[data-palette-id="core.ground"]').click();
    await page.locator('[data-palette-id="core.resistor"]').click();
    await page.locator('[data-palette-id="core.led"]').click();

    // 3. Move Resistor & LED visually onto breadboard holes using mouse drag on canvas?
    // Even better: connect their actual terminals via breadboard holes with the Wire tool!
    // (Using Wire mode directly connects bat1:pos -> bb1:j:5 -> r1:a -> r1:b -> bb1:j:12 -> led1:anode -> led1:cathode -> bb1:T-:12 -> bb1:T-:2 -> gnd1:gnd)
    await page.getByRole('button', { name: /^Wire$/i }).click();
    await clickWireBetween(page, 'bat1:pos', 'bb1:j:5');
    await clickWireBetween(page, 'bb1:f:5', 'r1:a');
    await clickWireBetween(page, 'r1:b', 'bb1:f:12');
    await clickWireBetween(page, 'bb1:j:12', 'led1:anode');
    await clickWireBetween(page, 'led1:cathode', 'bb1:T-:12');
    await clickWireBetween(page, 'bb1:T-:2', 'bat1:neg');
    await clickWireBetween(page, 'bat1:neg', 'gnd1:gnd');

    // Switch back to Select mode
    await page.getByRole('button', { name: /^Select$/i }).click();

    // 4. Run DC simulation & verify LED operating point (~1.8969 V, ~14.105 mA)
    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForTimeout(300);
    const badgeAfterRun = await page.locator('[data-testid="sim-status-badge"]').innerText();
    if (!badgeAfterRun.includes('DC CONVERGED')) {
      const diags = await page.locator('[data-testid="diagnostic-item"]').allInnerTexts();
      const wireCount = await page.locator('[data-wire-id]').count();
      throw new Error(`Run did not converge! Badge="${badgeAfterRun}", wires=${wireCount}, diags=${JSON.stringify(diags)}`);
    }
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")', {
      timeout: 10000,
    });

    await page.locator('[data-component-id="led1"]').click({ force: true });
    const led220Text = await page
      .locator('[data-testid="inspector-operating-state"]')
      .innerText();
    assert(led220Text.includes('14.105 mA'), `Expected 14.105 mA on LED, got:\n${led220Text}`);
    assert(led220Text.includes('1.8969 V'), `Expected 1.8969 V on LED, got:\n${led220Text}`);

    // Capture screenshot #1: LED running with 220 Ohm resistor
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'm1_4_studio_led_220.png'),
    });

    // 5. Select Resistor r1, change value to 1000 Ohm, verify nonlinear operating point shift
    await page.locator('[data-component-id="r1"]').click({ force: true });
    const rInput = page.getByLabel('Resistance');
    await rInput.fill('1000');

    await page.locator('[data-component-id="led1"]').click({ force: true });
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="inspector-operating-state"]');
      return el && el.textContent && el.textContent.includes('3.230 mA');
    });
    const led1kText = await page
      .locator('[data-testid="inspector-operating-state"]')
      .innerText();
    assert(led1kText.includes('3.230 mA'), `Expected 3.230 mA on LED, got:\n${led1kText}`);
    assert(led1kText.includes('1.7701 V'), `Expected 1.7701 V on LED, got:\n${led1kText}`);

    // 6. Disconnect a wire (delete wire from bb1:f:5 -> r1:a), verify open-circuit 0 mA & disconnected-pin diagnostic
    const wireLocator = page.locator('[data-wire-id]').nth(1);
    await wireLocator.click({ force: true });
    await page.getByRole('button', { name: /^Delete Wire$/i }).click();

    await page.locator('[data-component-id="led1"]').click({ force: true });
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="inspector-operating-state"]');
      return el && el.textContent && el.textContent.includes('0.000 mA');
    });
    const ledOpenText = await page
      .locator('[data-testid="inspector-operating-state"]')
      .innerText();
    assert(ledOpenText.includes('0.000 mA'), `Expected 0.000 mA after open wire, got: ${ledOpenText}`);

    // Press Escape to inspect circuit-level diagnostics
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="diagnostic-item"]', { timeout: 5000 });
    const diagText = await page.locator('[data-testid="diagnostic-item"]').first().innerText();
    assert(
      diagText.includes('r1:a') && diagText.toLowerCase().includes('no connected wire'),
      `Expected disconnected-pin diagnostic for r1:a, got: ${diagText}`
    );

    // 7. Reconnect the wire, verify recovery, Save project, reload page, Load project, Run again
    await page.getByRole('button', { name: /^Wire$/i }).click();
    await clickWireBetween(page, 'bb1:f:5', 'r1:a');
    await page.getByRole('button', { name: /^Select$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")', {
      timeout: 5000,
    });

    await page.getByRole('button', { name: /^Save$/i }).click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("STOPPED")', {
      timeout: 15000,
    });

    await page.getByRole('button', { name: /^Load$/i }).click();
    await page.getByRole('button', { name: /Breadboard LED Bench/i }).click();
    await page.getByRole('button', { name: /^Run$/i }).click();
    await page.waitForSelector('[data-testid="sim-status-badge"]:has-text("DC CONVERGED")', {
      timeout: 10000,
    });

    await page.locator('[data-component-id="led1"]').click({ force: true });
    const reloadedLedText = await page
      .locator('[data-testid="inspector-operating-state"]')
      .innerText();
    assert(
      reloadedLedText.includes('3.230 mA'),
      `Reloaded project did not reproduce 3.230 mA, got:\n${reloadedLedText}`
    );

    // Capture screenshot #2: Reloaded & converged Circuit Studio overview
    await page.screenshot({
      path: path.join(ARTIFACT_DIR, 'm1_4_studio_overview.png'),
    });

    // 8. Legacy PULSE v4 mode switch smoke check
    await page.getByRole('button', { name: /^Legacy PULSE v4$/i }).click();
    await page.waitForSelector('text=PULSE v4 Interactive Bench', { timeout: 5000 });

    assert.equal(pageErrors.length, 0, `Page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);

    console.log('=== M1.4 REAL-BROWSER STUDIO E2E PASSED ===');
    console.log(
      JSON.stringify(
        {
          led220: led220Text.replace(/\s+/g, ' ').trim(),
          led1k: led1kText.replace(/\s+/g, ' ').trim(),
          diagnosticAfterWireRemoval: diagText,
          reloadedLed: reloadedLedText.replace(/\s+/g, ' ').trim(),
          screenshots: ['m1_4_studio_led_220.png', 'm1_4_studio_overview.png'],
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
  console.error(err);
  process.exit(1);
});
