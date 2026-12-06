import { DiagnosticEvent, SimFaultState, SimResult } from './types';

export const DEFAULT_SIM_STATE: SimFaultState = {
  simRunning: true,
  wallAcOn: true,
  gridVoltage: 230.2,
  plugFlipped: false,
  switchType: 'dpst',
  switchClosed: true,

  fMainLIntact: true,
  fMainNIntact: true,
  fAcIntact: true,
  txMode: '12vac',
  wagoConnected: true,
  pg9Present: true,
  cr2032Installed: true,

  avidusConnected: true,
  avidusVoltage: 12.6,
  f1Intact: true,
  rLimMode: '2r2',
  tvsMode: 'p6ke15a',
  cap1Mode: '470uf',
  bb1OutputConnected: true,

  jp4WireConnected: true,
  oledInstalled: true,
  oledPinSwapped: false,
  c4Present: true,
  pcfVariant: 'pcf8574t_0x20',
  c5Present: true,
  rPullupsPresent: true,
  cDebouncePresent: true,

  ctType: 'sct_50ma',
  ctClampWiring: 'l_only',
  trsSleevesIsolated: true,
  sleeve600vPresent: true,
  phiCalibrated: true,
  loadPreset: 'kettle',

  burnedD17: false,
  burnedAp63203: false,
  burnedOled: false,
  blownF1: false,
  blownFAc: false,
  blownFMainL: false,
  blownFMainN: false,
};

/**
 * Pure physics & nodal continuity solver mirroring simulate_v4_final.py + DitroniX schematics.
 * Also computes destructive state transitions (what gets burned / blown if conditions violate ratings).
 */
export function evaluateCircuit(
  state: SimFaultState,
  oledPage: number,
  ghostPressed = false
): { result: SimResult; damagePatch: Partial<SimFaultState> } {
  const diags: DiagnosticEvent[] = [];
  const damagePatch: Partial<SimFaultState> = {};

  const fMainLOk = state.fMainLIntact && !state.blownFMainL;
  const fMainNOk = state.fMainNIntact && !state.blownFMainN;
  const fAcOk = state.fAcIntact && !state.blownFAc;
  const f1Ok = state.f1Intact && !state.blownF1;

  // ==================== 1. HV STAGE & PLUG-FLIP / DPST ANALYSIS ====================
  const wallLive = state.simRunning && state.wallAcOn;

  // Even when "OFF", SPST leaves unswitched conductor live at 230V to ground when plug is flipped!
  const hvBayLiveToEarth =
    wallLive &&
    (state.switchClosed || (state.switchType === 'spst' && state.plugFlipped));

  if (wallLive && !state.switchClosed && state.switchType === 'spst' && state.plugFlipped) {
    diags.push({
      id: 'hv_spst_trap',
      severity: 'crit',
      module: 'hv',
      title: 'SHOCK HAZARD: HV Bay Still at 230V While Switch is OFF!',
      detail: 'Because Wall Plug is flipped on a 1-Pole SPST switch, Line bypasses the open switch directly into WAGO/Socket/Tx.',
      basisId: 'pec_hv_dpst',
    });
  }

  if (state.switchType === 'dpst' && !state.pg9Present) {
    diags.push({
      id: 'pg9_missing',
      severity: 'warn',
      module: 'hv',
      title: 'Missing PG9 Strain Relief Gland',
      detail: 'External cord tugs pull directly on live 230V terminals inside the enclosure (PEC cord-entry violation).',
      basisId: 'pec_hv_dpst',
    });
  }

  if (!state.wagoConnected) {
    diags.push({
      id: 'wago_open',
      severity: 'warn',
      module: 'hv',
      title: 'WAGO 221-413 Split Open',
      detail: 'Mains split disconnected — neither 3W transformer nor AVIDUS AC charger receives 230V.',
      basisId: 'pec_hv_dpst',
    });
  }

  // Primary AC feed reaching WAGO & Tx
  const hvPairClosed = wallLive && state.switchClosed && fMainLOk && fMainNOk && state.wagoConnected;
  const txPrimaryLive = hvPairClosed && fAcOk;
  const gridV = hvPairClosed ? state.gridVoltage : 0.0;
  const txFluxRatio = gridV > 0 ? (gridV / 60.0) / (220.0 / 50.0) : 0.0;

  let txSecondaryVrms = 0.0;
  if (txPrimaryLive) {
    if (state.txMode === '12vac') {
      // Loaded secondary ~12V * V/220; unloaded ceiling up to 1.35x (~18.63V @ 253V)
      txSecondaryVrms = 12.0 * (gridV / 220.0) * 1.35;
    } else if (state.txMode === '9vac') {
      txSecondaryVrms = 9.0 * (gridV / 220.0) * 1.35;
    } else if (state.txMode === 'wrong_dc') {
      txSecondaryVrms = 0.0;
      diags.push({
        id: 'wrong_dc_tx',
        severity: 'crit',
        module: 'hv',
        title: 'Wrong Adapter: DC Connected to AC_V1 Sense Input',
        detail: 'DC blocks zero-crossings & sinewave phase — Voltage reads 0.0 V and Watts/PF fail completely.',
        basisId: 'tx_ac_sense',
      });
    }
  }

  if (txSecondaryVrms > 19.0) {
    diags.push({
      id: 'tx_over_19v',
      severity: 'warn',
      module: 'hv',
      title: `AC_V1 Near/Above 19V RMS Ceiling (${txSecondaryVrms.toFixed(2)}V)`,
      detail: 'Unloaded 12V transformer exceeds 19V RMS at high grid voltage. Switch to 9V AC transformer for wide margin!',
      basisId: 'tx_ac_sense',
    });
  }

  // ==================== 2. DC PROTECTION STAGE (BB1 ODE & DESTRUCTIVE FAULTS) ====================
  const vRaw12 = state.simRunning && state.avidusConnected ? state.avidusVoltage : 0.0;
  const hasShortReverse = state.tvsMode === 'reversed' || state.cap1Mode === 'reversed';

  // Forward-conduction short blows F1 immediately!
  let effectiveF1Ok = f1Ok;
  if (vRaw12 > 1.2 && f1Ok && hasShortReverse && state.rLimMode !== 'open') {
    effectiveF1Ok = false;
    damagePatch.blownF1 = true;
  }
  if (state.blownF1 || damagePatch.blownF1) {
    diags.push({
      id: 'f1_reverse_short',
      severity: 'burn',
      module: 'dc',
      title: 'F1 1A Fuse BLOWN Open (Reverse Polarity / Short!)',
      detail:
        state.tvsMode === 'reversed'
          ? 'P6KE15A TVS installed backwards shorted +12V to GND — F1 blew open. Click Repair Burned Parts.'
          : state.cap1Mode === 'reversed'
          ? 'C1 470µF installed backwards shorted +12V to GND — F1 blew open. Click Repair Burned Parts.'
          : 'F1 1A fuse tripped open — click Repair Burned Parts to install a fresh T1A glass fuse.',
      basisId: 'ap63203_tvs',
    });
  }

  // TVS Clamp Physics
  let vAfterClamp = vRaw12;
  if (vRaw12 > 17.5 && effectiveF1Ok && state.rLimMode !== 'open') {
    if (state.tvsMode === 'p6ke15a') {
      vAfterClamp = Math.min(vRaw12, 21.2);
      diags.push({
        id: 'tvs_clamping',
        severity: 'warn',
        module: 'dc',
        title: `P6KE15A Clamping ${vRaw12.toFixed(1)}V Surge down to 21.2V!`,
        detail: 'Maintains +10.8V safety margin below AP63203 32V abs max. Prolonged >24V sustains clamp current until F1 opens.',
        basisId: 'ap63203_tvs',
      });
    } else if (state.tvsMode === 'missing' && vRaw12 > 32.0 && state.bb1OutputConnected && !state.burnedAp63203) {
      damagePatch.burnedAp63203 = true;
    }
  }
  if (state.burnedAp63203 || damagePatch.burnedAp63203) {
    diags.push({
      id: 'ap63203_fried',
      severity: 'burn',
      module: 'dc',
      title: 'FAULT [BUCK]: AP63203 3.3V Regulator DESTROYED',
      detail: 'Overvoltage > 32V Abs Max without P6KE15A permanently destroyed AP63203 — click Repair Burned Parts!',
      basisId: 'ap63203_tvs',
    });
  }

  // Exact discrete RC Inrush ODE simulation mirroring simulate_v4_final.py (12.6V, R_src=0.25)
  const rSrc = 0.25;
  const rLimOhms =
    state.rLimMode === '2r2'
      ? 2.2
      : state.rLimMode === '0r_short'
      ? 0.0
      : state.rLimMode === '2k2_wrong'
      ? 2200.0
      : 1e9;
  const cExt = state.cap1Mode === '470uf' ? 470e-6 : 1e-9;
  const cPcb = state.bb1OutputConnected ? 230e-6 : 1e-9;
  const rD17 = 0.1;

  const waveformInrush: { tMs: number; iD17: number; iTot: number; vCap: number }[] = [];
  let hotPlugTotalPeakA = 0;
  let hotPlugD17PeakA = 0;
  let f1I2t = 0;
  let d17I2t = 0;

  if (vRaw12 > 0 && effectiveF1Ok && state.rLimMode !== 'open') {
    const dt = 1e-5;
    let vExt = 0;
    let vPcb = 0;
    for (let k = 0; k < 1000; k++) {
      const iTot = Math.max(0, (vAfterClamp - vExt) / (rSrc + rLimOhms));
      const iD17 =
        state.bb1OutputConnected && !state.burnedD17 && vExt > vPcb + 0.35
          ? (vExt - vPcb - 0.35) / rD17
          : 0;
      const iCext = iTot - iD17;
      vExt += (iCext / cExt) * dt;
      vPcb += (iD17 / cPcb) * dt;
      hotPlugTotalPeakA = Math.max(hotPlugTotalPeakA, iTot);
      hotPlugD17PeakA = Math.max(hotPlugD17PeakA, iD17);
      f1I2t += iTot * iTot * dt;
      d17I2t += iD17 * iD17 * dt;
      if (k % 20 === 0) {
        waveformInrush.push({
          tMs: Number((k * dt * 1000).toFixed(2)),
          iD17: Number(iD17.toFixed(2)),
          iTot: Number(iTot.toFixed(2)),
          vCap: Number(vExt.toFixed(2)),
        });
      }
    }
  }

  // Check D17 Hot-Plug Destruction (I_FSM > 5.0 A!) when R_lim = 0 ohm shorted!
  if (hotPlugD17PeakA > 5.0 && !state.burnedD17 && state.simRunning && state.avidusConnected) {
    damagePatch.burnedD17 = true;
  }

  // Steady-state voltage delivered to IPEM DC+ after R_lim & D17
  const d17Dead = state.burnedD17 || Boolean(damagePatch.burnedD17);
  const apDead = state.burnedAp63203 || Boolean(damagePatch.burnedAp63203);

  if (d17Dead) {
    diags.push({
      id: 'd17_blown',
      severity: 'burn',
      module: 'dc',
      title: 'FAULT [BURN]: D17 (RB168VAM150) OPEN-CIRCUIT (> 5.0 A Surge)',
      detail: 'Unbuffered R_lim = 0Ω hot-plug surge exceeded D17 5.0 A I_FSM! Install R_lim 2.2 Ω and click Repair Burned Parts.',
      basisId: 'd17_inrush',
    });
  }

  let vProtected12 = 0.0;
  let rLimDropV = 0.0;
  let rLimPowerMw = 0.0;

  if (vAfterClamp > 0 && effectiveF1Ok && state.rLimMode !== 'open' && !hasShortReverse) {
    const iSteadyNominal = 1.65 / Math.max(5.0, vAfterClamp);
    if (state.rLimMode === '2k2_wrong') {
      // 2.2k series collapses 12V under even 50mA IPEM startup current!
      vProtected12 = 0.42;
      rLimDropV = vAfterClamp - vProtected12;
      rLimPowerMw = ((rLimDropV * rLimDropV) / 2200) * 1000;
      diags.push({
        id: 'wrong_2k2',
        severity: 'crit',
        module: 'dc',
        title: '2.2 kΩ Installed Instead of 2.2 Ω — Voltage Starvation (0.42 V)!',
        detail: 'Ohm’s Law limit (12.6V / 2,200Ω = 5.7 mA) cannot boot ESP32-C5 (~138 mA draw). Swap back to 2.2 Ω!',
        basisId: 'rlim_2k2_starve',
      });
    } else {
      rLimDropV = iSteadyNominal * rLimOhms;
      rLimPowerMw = iSteadyNominal * iSteadyNominal * rLimOhms * 1000;
      vProtected12 = Math.max(0, vAfterClamp - rLimDropV);
    }
  }

  if (!state.avidusConnected || !state.simRunning) {
    diags.push({
      id: 'dc_no_battery',
      severity: 'warn',
      module: 'dc',
      title: '12V DC Path Unpowered (AVIDUS Unplugged / Sim Stopped)',
      detail: 'Like an LED with no battery: AC_V1 alone CANNOT power ESP32-C5 — connect AVIDUS 12V to BB1!',
      basisId: 'd17_inrush',
    });
  } else if (!state.bb1OutputConnected || !effectiveF1Ok || state.rLimMode === 'open') {
    diags.push({
      id: 'dc_open_path',
      severity: 'crit',
      module: 'dc',
      title: 'Open Circuit on Breadboard 1 (+12V_PROT = 0.00 V)',
      detail: !effectiveF1Ok
        ? 'F1 1A fuse is open/blown — no DC current reaches IPEM TB11.'
        : state.rLimMode === 'open'
        ? 'R_lim slot is open (no resistor bridged between Col 8i & Col 14i)!'
        : 'Output jumper wire from BB1 Top Red+ to IPEM DC+ is disconnected.',
      basisId: 'd17_inrush',
    });
  }

  // Hold-up time calculation (700µF vs 230µF only)
  const cTotalF = (state.cap1Mode === '470uf' ? 470e-6 : 0) + 230e-6;
  const v0Hold = Math.min(12.0, Math.max(5.0, vProtected12));
  const holdUpMs = v0Hold > 5.0 ? ((0.5 * cTotalF * (v0Hold * v0Hold - 25.0)) / 1.65) * 1000.0 : 0.0;

  if (state.cap1Mode === 'missing' && vProtected12 > 5.0) {
    diags.push({
      id: 'c1_missing',
      severity: 'warn',
      module: 'dc',
      title: `C1 (470 µF) Missing — Hold-Up Drops to ${holdUpMs.toFixed(1)} ms (< 16.7 ms)!`,
      detail: 'Below one 60 Hz cycle (16.7 ms); UPS AC->Battery switchover or Wi-Fi TX bursts risk brownout reboots.',
      basisId: 'holdup_c1',
    });
  }

  // ==================== 3. CORE IPEM 3.3V RAIL, OLED, PCF8574T & RTC ====================
  const ipemPowered =
    state.simRunning &&
    state.bb1OutputConnected &&
    vProtected12 >= 5.0 &&
    !d17Dead &&
    !apDead;

  const v3v3Rail = ipemPowered ? 3.3 : 0.0;

  // OLED reverse polarity burn check!
  if (ipemPowered && state.jp4WireConnected && state.oledInstalled && state.oledPinSwapped && !state.burnedOled) {
    damagePatch.burnedOled = true;
  }

  const oledDead = state.burnedOled || Boolean(damagePatch.burnedOled);
  if (oledDead) {
    diags.push({
      id: 'oled_burned',
      severity: 'burn',
      module: 'ui',
      title: 'FAULT [OLED]: SH1106 Driver BURNED (Pin 1/2 Reversed)',
      detail: 'Reverse 3.3V polarity permanently damaged the OLED controller — fix Pin 1/2 wiring & click Repair Burned Parts!',
      basisId: 'oled_pin_swap',
    });
  }
  const i2cCollision = state.pcfVariant === 'pcf8574at_0x3c';

  if (i2cCollision) {
    diags.push({
      id: 'i2c_clash',
      severity: 'crit',
      module: 'ui',
      title: 'I2C Address Collision (0x3C)! PCF8574AT Clashes With OLED',
      detail: 'Both OLED and PCF8574AT respond at 0x3C -> I2C NACK lockup! Use PCF8574T strapped A0–A2=GND (0x20).',
      basisId: 'oled_pin_swap',
    });
  }

  if (!state.rPullupsPresent) {
    diags.push({
      id: 'no_pullups',
      severity: 'warn',
      module: 'ui',
      title: 'Floating Button Inputs (R1–R3 10 kΩ Missing!)',
      detail: '60 Hz EMI / hand capacitance triggers phantom UP/DOWN presses continuously.',
      basisId: 'pullup_debounce',
    });
  }
  if (!state.cDebouncePresent) {
    diags.push({
      id: 'no_debounce',
      severity: 'warn',
      module: 'ui',
      title: 'Missing C6–C8 (100 nF 104) Hardware Debounce Caps',
      detail: 'Tactile spring chatter causes 1 physical press to multi-trigger (double/triple page skips!).',
      basisId: 'pullup_debounce',
    });
  }
  if (!state.c4Present || !state.c5Present) {
    diags.push({
      id: 'missing_decap',
      severity: 'warn',
      module: 'ui',
      title: 'Missing 100 nF Local Decoupling Cap (C4 / C5)',
      detail: 'OLED / PCF8574T power rail sees sharp charge-pump switching spikes across jumper wires.',
      basisId: 'pullup_debounce',
    });
  }

  // ==================== 4. STAGE 3 CT METROLOGY & CALIBRATION MATH ====================
  let trueTotalW = 0;
  let truePf = 1.0;
  if (state.loadPreset === 'fan') {
    trueTotalW = 65;
    truePf = 0.72;
  } else if (state.loadPreset === 'kettle') {
    trueTotalW = 1250;
    truePf = 0.99;
  } else if (state.loadPreset === 'both') {
    trueTotalW = 1315;
    truePf = 0.96;
  }
  // House appliance load current depends on wall grid power, independent of PULSE's internal DPST switch
  const gridHasLoadPower = state.simRunning && state.wallAcOn;
  const trueTotalA = gridHasLoadPower ? trueTotalW / (state.gridVoltage * truePf) : 0.0;

  let measuredI1 = 0,
    measuredI2 = 0,
    measuredI3 = 0,
    crosstalkErrorPct = 0,
    phaseErrorPct = 0;

  if (ipemPowered) {
    if (state.ctClampWiring === 'unplugged_live') {
      diags.push({
        id: 'ct_open_secondary',
        severity: 'crit',
        module: 'ct',
        title: 'DANGER: CT Clamped While Unplugged From Burden!',
        detail: 'Open-circuit CT secondary builds high-voltage spikes across TRS tip/sleeve — ALWAYS plug into IPEM before clamping!',
        basisId: 'ct_differential',
      });
    } else if (state.ctClampWiring === 'l_plus_n') {
      measuredI1 = 0;
      diags.push({
        id: 'ct_cancel_ln',
        severity: 'crit',
        module: 'ct',
        title: 'CT Clamped Around BOTH L + N — Reading 0.00 A!',
        detail: 'Opposing currents (+I and -I) cancel magnetic flux inside the core to zero! Clamp ONE hot conductor only.',
        basisId: 'ct_differential',
      });
    } else if (gridHasLoadPower) {
      const iFan = state.loadPreset === 'fan' || state.loadPreset === 'both' ? 65 / (state.gridVoltage * 0.72) : 0;
      const iKet = state.loadPreset === 'kettle' || state.loadPreset === 'both' ? 1250 / (state.gridVoltage * 0.99) : 0;
      const sign = state.ctClampWiring === 'reversed' ? -1 : 1;
      const scale = state.ctType === 'sct_1v_wrong' ? 0.48 : 1.0;

      measuredI2 = iFan * sign * scale;
      measuredI3 = iKet * sign * scale;

      if (!state.trsSleevesIsolated) {
        // Shared ground loop crosstalk model (+367% distortion on CB1)
        crosstalkErrorPct = 367;
        measuredI2 = iFan === 0 && iKet > 0 ? iKet * 0.62 : measuredI2 * 4.67;
        diags.push({
          id: 'ct_crosstalk',
          severity: 'crit',
          module: 'ct',
          title: 'CT Sleeve Crosstalk (+367% Error)! Do NOT Share Sleeves / Metal Wall!',
          detail: 'Differential 4.8Ω IPEM burdens require strictly isolated 3.5mm jacks mounted on ABS plastic.',
          basisId: 'ct_differential',
        });
      }

      measuredI1 = (iFan + iKet) * sign * scale;

      if (state.ctClampWiring === 'reversed') {
        diags.push({
          id: 'ct_reversed',
          severity: 'warn',
          module: 'ct',
          title: 'CT Arrow K→L Backwards — Negative Power Readings!',
          detail: 'Flip the SCT-013-000 clamp direction so K→L points toward the load.',
          basisId: 'ct_differential',
        });
      }
      if (state.ctType === 'sct_1v_wrong') {
        diags.push({
          id: 'ct_1v_wrong',
          severity: 'crit',
          module: 'ct',
          title: 'Wrong 1V Voltage CT Used on 4.8 Ω Burden!',
          detail: 'Internal burden divider halves accuracy — swap for current-output YHDC SCT-013-000 (100A:50mA).',
          basisId: 'ct_differential',
        });
      }
    }

    if (!state.phiCalibrated && (state.loadPreset === 'fan' || state.loadPreset === 'both')) {
      phaseErrorPct = 6.2;
      diags.push({
        id: 'phi_uncal',
        severity: 'warn',
        module: 'ct',
        title: 'Inductive Phase Error (+6.2%): Tune ATM90E36A PhiA/B/C!',
        detail: '3W EI transformer introduces ~2.5° phase lag on inductive PF < 0.75. Calibrate with electric fan load.',
        basisId: 'tx_ac_sense',
      });
    }

    if (!state.sleeve600vPresent) {
      diags.push({
        id: 'no_600v_sleeve',
        severity: 'warn',
        module: 'ct',
        title: 'PEC Violation: CT Leads Missing 600V Sleeve in Breaker Panel',
        detail: 'Thin 22 AWG audio-style CT cables touching sharp steel panel knockouts or 230V busbars require 600V sleeving.',
        basisId: 'ct_differential',
      });
    }
  }

  if (!state.cr2032Installed && !ipemPowered) {
    diags.push({
      id: 'no_rtc_batt',
      severity: 'warn',
      module: 'hv',
      title: 'CR2032 Missing on J6 — Offline Timestamps Reset to 1970-01-01!',
      detail: 'When both grid & UPS drop, DS3231SN loses date/time unless CR2032 plugs into white J6 socket.',
      basisId: 'rtc_flash',
    });
  }

  const measuredVrms = ipemPowered && txSecondaryVrms > 0 ? gridV : 0.0;
  const measuredWTotal =
    measuredVrms > 0 && state.ctClampWiring !== 'l_plus_n' && state.ctClampWiring !== 'unplugged_live'
      ? Math.round(
          (state.loadPreset === 'fan' ? 65 : state.loadPreset === 'kettle' ? 1250 : state.loadPreset === 'both' ? 1315 : 0) *
            (state.ctClampWiring === 'reversed' ? -1 : 1) *
            (state.ctType === 'sct_1v_wrong' ? 0.48 : 1.0) *
            (1 + phaseErrorPct / 100)
        )
      : 0;
  const measuredPf = measuredVrms > 0 && measuredWTotal !== 0 ? truePf : 0.0;

  // Compute OLED Screen Lines
  const i2cBusHealthy = ipemPowered && state.jp4WireConnected && !i2cCollision;
  const oledPowered = i2cBusHealthy && state.oledInstalled && !oledDead;
  const buttonsReliable = i2cBusHealthy && state.pcfVariant === 'pcf8574t_0x20' && state.rPullupsPresent && state.cDebouncePresent;
  const rtcTimestamp = state.cr2032Installed ? '2026-12-06 12:05' : '1970-01-01 00:00';

  let oledDisplayLines: [string, string, string, string] = ['--- NO POWER ---', '0.00V on IPEM DC+', 'Connect BB1 +12V', 'or check D17/F1'];
  if (oledDead) {
    oledDisplayLines = ['FAULT: OLED BURNED', 'Pin 1/2 Reversed!', 'Replace 1.3" OLED', '& Repair Module'];
  } else if (ipemPowered && !state.jp4WireConnected) {
    oledDisplayLines = ['JP4 DISCONNECTED', 'No 3.3V / I2C', 'Plug 4-wire cable', 'to BB2 OLED'];
  } else if (i2cCollision) {
    oledDisplayLines = ['I2C BUS FREEZE!', 'Addr 0x3C Clash', 'Use PCF8574T', '(A0-A2=GND 0x20)'];
  } else if (oledPowered) {
    const activePg = ((oledPage % 4) + 4) % 4;
    if (activePg === 0) {
      oledDisplayLines = [
        `PULSE ${measuredVrms.toFixed(1)}V 60Hz`,
        `MAIN:${measuredWTotal}W PF:${measuredPf.toFixed(2)}`,
        `CB1:${Math.round(measuredI2 * measuredVrms * 0.72)}W CB2:${Math.round(measuredI3 * measuredVrms * 0.99)}W`,
        ghostPressed ? '! FLOATING EMI GLITCH' : hvPairClosed ? '[1/4] MAINS OK' : '[1/4] UPS BATT!',
      ];
    } else if (activePg === 1) {
      oledDisplayLines = [
        'CT CHANNELS (1:2000)',
        `CT1 MAIN: ${measuredI1.toFixed(2)} A`,
        `CT2:${measuredI2.toFixed(2)}A CT3:${measuredI3.toFixed(2)}A`,
        crosstalkErrorPct > 0 ? '!! +367% CROSSTALK' : '[2/4] Press DN ->',
      ];
    } else if (activePg === 2) {
      oledDisplayLines = [
        'UPS & 8MB LITTLEFS',
        `DC+:${vProtected12.toFixed(2)}V H:${holdUpMs.toFixed(1)}ms`,
        'LOG: 41943 REC (29.1d)',
        hvPairClosed ? '[3/4] UPS CHARGING' : '[3/4] ON BATTERY',
      ];
    } else {
      oledDisplayLines = [
        'I2C & RTC STATUS',
        `0x3C OLED | ${state.pcfVariant === 'pcf8574t_0x20' ? '0x20 PCF' : 'NO PCF'}`,
        `RTC: ${rtcTimestamp}`,
        `Tx:${txSecondaryVrms.toFixed(1)}VAC [4/4]`,
      ];
    }
  }

  let overallHealth: SimResult['overallHealth'] = 'nominal';
  if (diags.some((d) => d.severity === 'burn') || d17Dead || apDead || oledDead) overallHealth = 'destroyed';
  else if (diags.some((d) => d.severity === 'crit')) overallHealth = 'fault';
  else if (diags.some((d) => d.severity === 'warn')) overallHealth = 'warning';

  return {
    result: {
      hvBayLiveToEarth,
      hvBayVolts: hvBayLiveToEarth ? state.gridVoltage : 0,
      txSecondaryVrms,
      txFluxRatio,
      vRaw12,
      vProtected12,
      rLimDropV,
      rLimPowerMw,
      hotPlugTotalPeakA,
      hotPlugD17PeakA,
      f1I2t,
      d17I2t,
      holdUpMs,
      waveformInrush,
      v3v3Rail,
      ipemPowered,
      oledPowered,
      oledDisplayLines,
      i2cBusHealthy,
      buttonsReliable,
      rtcTimestamp,
      trueTotalW,
      trueTotalA,
      truePf,
      measuredVrms,
      measuredI1,
      measuredI2,
      measuredI3,
      measuredWTotal,
      measuredPf,
      crosstalkErrorPct,
      phaseErrorPct,
      diagnostics: diags,
      overallHealth,
    },
    damagePatch,
  };
}
