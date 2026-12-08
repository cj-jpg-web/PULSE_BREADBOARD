import type { CircuitProjectV1, PlacedComponentV1 } from '../schema/types';
import type {
  ComponentOperatingStateData,
  TransientSampleData,
} from '../sim/protocol';
import {
  getEffectiveBreadboardProfile,
  isBreadboardDefinition,
  resolveBreadboardGroupId,
} from '../editor/geometry';
import type {
  Atm90ChannelTelemetry,
  I2cDeviceStatus,
  PulsePeripheralTelemetry,
} from './pulseTelemetryTypes';

export interface PulseUiState {
  oledPage: number;
  prevUpPressed: boolean;
  prevSelectPressed: boolean;
  prevDownPressed: boolean;
}

export const INITIAL_PULSE_UI_STATE: PulseUiState = {
  oledPage: 0,
  prevUpPressed: false,
  prevSelectPressed: false,
  prevDownPressed: false,
};

class NetUnionFind {
  private parent = new Map<string, string>();

  find(key: string): string {
    if (!this.parent.has(key)) {
      this.parent.set(key, key);
      return key;
    }
    let cur = key;
    while (this.parent.get(cur) !== cur) {
      cur = this.parent.get(cur)!;
    }
    let path = key;
    while (path !== cur) {
      const next = this.parent.get(path)!;
      this.parent.set(path, cur);
      path = next;
    }
    return cur;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }

  connected(a: string, b: string): boolean {
    return this.find(a) === this.find(b);
  }
}

function buildNetUnionFind(project: CircuitProjectV1): NetUnionFind {
  const uf = new NetUnionFind();
  const resolveKey = (compId: string, pinId: string): string => {
    const comp = project.components.find((c) => c.instanceId === compId);
    if (comp && isBreadboardDefinition(comp.definitionId)) {
      const prof = getEffectiveBreadboardProfile(comp);
      return resolveBreadboardGroupId(compId, prof, pinId) ?? `${compId}:${pinId}`;
    }
    return `${compId}:${pinId}`;
  };

  for (const c of project.components) {
    if (!c.pinMounts) continue;
    for (const [pinId, mount] of Object.entries(c.pinMounts)) {
      uf.union(resolveKey(c.instanceId, pinId), resolveKey(mount.boardInstanceId, mount.holeId));
    }
  }
  for (const w of project.connections) {
    uf.union(
      resolveKey(w.from.componentInstanceId, w.from.pinId),
      resolveKey(w.to.componentInstanceId, w.to.pinId)
    );
  }
  return uf;
}

function findCompByDef(project: CircuitProjectV1, defId: string): PlacedComponentV1 | undefined {
  return project.components.find((c) => c.definitionId === defId);
}

function rmsAndMean(vals: number[]): { mean: number; acRms: number } {
  if (vals.length === 0) return { mean: 0, acRms: 0 };
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sq = vals.reduce((a, v) => a + (v - mean) * (v - mean), 0) / vals.length;
  return { mean, acRms: Math.sqrt(sq) };
}

export function evaluatePulsePeripherals(
  project: CircuitProjectV1,
  terminalVoltages: Record<string, number> | null,
  operatingStates: Record<string, ComponentOperatingStateData>,
  recentSamples: TransientSampleData[],
  prevUiState: PulseUiState = INITIAL_PULSE_UI_STATE
): { telemetry: PulsePeripheralTelemetry; nextUiState: PulseUiState } {
  const uf = buildNetUnionFind(project);
  const ipem = findCompByDef(project, 'pulse.ipem_plus');
  const oled = findCompByDef(project, 'pulse.sh1106_oled');
  const pcf = findCompByDef(project, 'pulse.pcf8574');
  const wall = findCompByDef(project, 'pulse.wall_outlet');
  const pg9 = findCompByDef(project, 'pulse.pg9_gland');
  const mainSw = findCompByDef(project, 'pulse.main_switch');
  const tx3w = findCompByDef(project, 'pulse.tx_3w_ei');
  const f1Bb1 = project.components.find((c) => c.instanceId === 'f1_bb1') ?? findCompByDef(project, 'pulse.fuse_bb1');
  const rLim = findCompByDef(project, 'pulse.r_lim');
  const trsBank = findCompByDef(project, 'pulse.trs_jack_bank');

  const d17Op = ipem ? operatingStates[`${ipem.instanceId}::__ipem_d17`] : undefined;
  const buckOp = ipem ? operatingStates[`${ipem.instanceId}::__ipem_buck`] : undefined;
  const d17Burned = Boolean(
    ipem?.parameters.burnedD17 || (d17Op?.kind === 'diode' && d17Op.failed_open)
  );
  const buckBurned = Boolean(
    ipem?.parameters.burnedAp63203 || (buckOp?.kind === 'buck_regulator' && buckOp.destroyed)
  );

  const vcc3v3 = ipem
    ? (terminalVoltages?.[`${ipem.instanceId}:JP4_3V3`] ?? 0) -
      (terminalVoltages?.[`${ipem.instanceId}:JP4_GND`] ?? 0)
    : 0;
  const vIn12 = ipem
    ? (terminalVoltages?.[`${ipem.instanceId}:DC+`] ?? 0) -
      (terminalVoltages?.[`${ipem.instanceId}:DCGND`] ?? 0)
    : 0;

  const ipemPowered3v3 = Boolean(ipem) && vcc3v3 >= 2.95 && !d17Burned && !buckBurned;
  const ipemPowered5v = ipemPowered3v3;
  const vcc5v = ipemPowered5v ? 5.0 : 0.0;

  const sdaKey = ipem ? `${ipem.instanceId}:JP4_SDA` : '';
  const sclKey = ipem ? `${ipem.instanceId}:JP4_SCL` : '';
  const pwr3v3Key = ipem ? `${ipem.instanceId}:JP4_3V3` : '';
  const gndKey = ipem ? `${ipem.instanceId}:JP4_GND` : '';

  const sdaVoltage = ipem ? (terminalVoltages?.[sdaKey] ?? 0) : 0;
  const sclVoltage = ipem ? (terminalVoltages?.[sclKey] ?? 0) : 0;

  // OLED check
  const oledInstalled = Boolean(oled && oled.parameters.installed !== false);
  const oledSwapped = Boolean(oled?.parameters.pinSwapped);
  const vOledDiff = oled
    ? (terminalVoltages?.[`${oled.instanceId}:vcc`] ?? 0) -
      (terminalVoltages?.[`${oled.instanceId}:gnd`] ?? 0)
    : 0;
  const oledBurned = Boolean(
    oled?.parameters.burnedOled ||
      (oledInstalled && oledSwapped && Math.abs(vOledDiff) > 1.5)
  );
  const oledOnSdaScl =
    Boolean(ipem && oled && oledInstalled && !oledBurned) &&
    uf.connected(sdaKey, `${oled!.instanceId}:sda`) &&
    uf.connected(sclKey, `${oled!.instanceId}:scl`);
  const oledPoweredNet =
    Boolean(ipem && oled && oledInstalled && !oledBurned) &&
    uf.connected(pwr3v3Key, `${oled!.instanceId}:vcc`) &&
    uf.connected(gndKey, `${oled!.instanceId}:gnd`) &&
    vOledDiff >= 2.7;
  const oledOnBus = oledOnSdaScl && oledPoweredNet;

  // PCF8574 check
  const pcfVariant = String(pcf?.parameters.variant ?? 'missing');
  const pcfPresent = Boolean(pcf && pcfVariant !== 'missing');
  const pcfAddr = pcfVariant === 'pcf8574at_0x3c' ? '0x3C' : '0x20';
  const vPcfDiff = pcf
    ? (terminalVoltages?.[`${pcf.instanceId}:vdd`] ?? 0) -
      (terminalVoltages?.[`${pcf.instanceId}:vss`] ?? 0)
    : 0;
  const pcfOnBus =
    Boolean(ipem && pcf && pcfPresent) &&
    uf.connected(sdaKey, `${pcf!.instanceId}:sda`) &&
    uf.connected(sclKey, `${pcf!.instanceId}:scl`) &&
    uf.connected(pwr3v3Key, `${pcf!.instanceId}:vdd`) &&
    uf.connected(gndKey, `${pcf!.instanceId}:vss`) &&
    vPcfDiff >= 2.7;

  const addressConflict0x3c = Boolean(
    ipemPowered3v3 && oledOnBus && pcfOnBus && pcfAddr === '0x3C'
  );
  const i2cBusHealthy =
    ipemPowered3v3 && sdaVoltage >= 2.5 && sclVoltage >= 2.5 && !addressConflict0x3c;

  const i2cDevices: I2cDeviceStatus[] = [
    {
      id: 'oled',
      name: 'SH1106 OLED',
      address: '0x3C',
      onBus: oledOnSdaScl,
      powered: oledPoweredNet,
      ack: oledOnBus && i2cBusHealthy,
      statusText: !oledInstalled
        ? 'REMOVED'
        : oledBurned
          ? 'BURNED (SWAP)'
          : addressConflict0x3c
            ? '0x3C CLASH'
            : oledOnBus && i2cBusHealthy
              ? 'ACK (ONLINE)'
              : 'NO ACK / UNPOWERED',
    },
    {
      id: 'pcf',
      name: pcfVariant === 'pcf8574at_0x3c' ? 'PCF8574AT' : 'PCF8574T',
      address: pcfAddr,
      onBus: pcfOnBus,
      powered: vPcfDiff >= 2.7,
      ack: pcfOnBus && i2cBusHealthy,
      statusText: !pcfPresent
        ? 'REMOVED'
        : addressConflict0x3c
          ? '0x3C CLASH'
          : pcfOnBus && i2cBusHealthy
            ? 'ACK (ONLINE)'
            : 'NO ACK / UNPOWERED',
    },
    {
      id: 'ds3231',
      name: 'DS3231SN RTC',
      address: '0x68',
      onBus: Boolean(ipem),
      powered: ipemPowered3v3,
      ack: ipemPowered3v3 && !addressConflict0x3c,
      statusText: ipemPowered3v3
        ? addressConflict0x3c
          ? 'BUS LOCK'
          : 'ACK (ONBOARD)'
        : Boolean(ipem?.parameters.cr2032Installed ?? true)
          ? 'VBAT RETENTION'
          : 'TIME LOST',
    },
    {
      id: 'tmp102',
      name: 'TMP102 Temp',
      address: '0x48',
      onBus: Boolean(ipem),
      powered: ipemPowered3v3,
      ack: ipemPowered3v3 && !addressConflict0x3c,
      statusText: ipemPowered3v3 ? (addressConflict0x3c ? 'BUS LOCK' : 'ACK (ONBOARD)') : 'OFFLINE',
    },
    {
      id: 'ads1115',
      name: 'ADS1115 ADC',
      address: '0x49',
      onBus: Boolean(ipem),
      powered: ipemPowered3v3,
      ack: ipemPowered3v3 && !addressConflict0x3c,
      statusText: ipemPowered3v3 ? (addressConflict0x3c ? 'BUS LOCK' : 'ACK (ONBOARD)') : 'OFFLINE',
    },
  ];

  // Button & BB3 pull-up inspection
  const btns = project.components.filter((c) => c.definitionId === 'pulse.tactile_btn');
  const btnByRole = (role: 'up' | 'select' | 'down') =>
    btns.find((b) => String(b.parameters.buttonRole) === role);
  const upBtn = btnByRole('up');
  const selBtn = btnByRole('select');
  const downBtn = btnByRole('down');

  const resistors = project.components.filter((c) => c.definitionId === 'core.resistor');
  const hasPullupTo = (btn?: PlacedComponentV1): boolean => {
    if (!btn || !ipem) return false;
    const sigKey = `${btn.instanceId}:a`;
    return resistors.some((r) => {
      const ra = `${r.instanceId}:a`;
      const rb = `${r.instanceId}:b`;
      return (
        (uf.connected(ra, pwr3v3Key) && uf.connected(rb, sigKey)) ||
        (uf.connected(rb, pwr3v3Key) && uf.connected(ra, sigKey))
      );
    });
  };
  const missingPullups: string[] = [];
  if (!hasPullupTo(upBtn)) missingPullups.push('UP (R1)');
  if (!hasPullupTo(selBtn)) missingPullups.push('SEL (R2)');
  if (!hasPullupTo(downBtn)) missingPullups.push('DOWN (R3)');

  const caps104 = project.components.filter(
    (c) => c.definitionId === 'pulse.cap_ceramic_104' && c.parameters.present !== false
  );
  const hasDebounceCap = (btn?: PlacedComponentV1): boolean => {
    if (!btn || !ipem) return false;
    const sigKey = `${btn.instanceId}:a`;
    return caps104.some((cap) => {
      const cp = `${cap.instanceId}:pos`;
      const cn = `${cap.instanceId}:neg`;
      return (
        (uf.connected(cp, sigKey) && uf.connected(cn, gndKey)) ||
        (uf.connected(cn, sigKey) && uf.connected(cp, gndKey))
      );
    });
  };
  const debounceOk =
    hasDebounceCap(upBtn) && hasDebounceCap(selBtn) && hasDebounceCap(downBtn);

  const isPressed = (btn?: PlacedComponentV1) =>
    Boolean(btn?.parameters.pressed) ||
    (btn ? (terminalVoltages?.[`${btn.instanceId}:a`] ?? 3.3) < 0.8 && ipemPowered3v3 : false);

  const upPressed = Boolean(upBtn?.parameters.pressed) || isPressed(upBtn);
  const selectPressed = Boolean(selBtn?.parameters.pressed) || isPressed(selBtn);
  const downPressed = Boolean(downBtn?.parameters.pressed) || isPressed(downBtn);

  let oledPage = prevUiState.oledPage;
  const canNavigate = ipemPowered3v3 && oledOnBus && pcfOnBus && i2cBusHealthy;
  if (canNavigate) {
    if (upPressed && !prevUiState.prevUpPressed && hasPullupTo(upBtn)) {
      oledPage = (oledPage + 3) % 4;
    } else if (
      (downPressed && !prevUiState.prevDownPressed && hasPullupTo(downBtn)) ||
      (selectPressed && !prevUiState.prevSelectPressed && hasPullupTo(selBtn))
    ) {
      oledPage = (oledPage + 1) % 4;
    }
  }

  // ATM90E36A AC RMS + CT1/CT2/CT3 true cycle integration from transient waveform samples
  const freqHz = Number(wall?.parameters.freqHz ?? 60);
  const periodS = 1 / Math.max(10, freqHz);
  const latestT = recentSamples.length > 0 ? recentSamples[recentSamples.length - 1].timeS : 0;
  const windowSamples =
    recentSamples.length > 0
      ? recentSamples.filter((s) => s.timeS >= latestT - periodS - 1e-6)
      : [];

  const acSenseScale = String(tx3w?.parameters.txMode ?? '12vac') === '9vac' ? 230 / 12 : 230 / 12;
  const acTrace =
    ipem && windowSamples.length > 0
      ? windowSamples.map(
          (s) =>
            ((s.terminalVoltages[`${ipem.instanceId}:AC1`] ?? 0) -
              (s.terminalVoltages[`${ipem.instanceId}:AC2`] ?? 0)) *
            acSenseScale
        )
      : [];
  const acStats = rmsAndMean(acTrace);
  const acVrms = windowSamples.length >= 6 ? acStats.acRms : 0;

  const evalCt = (compId: string, channelNum: 1 | 2 | 3): Atm90ChannelTelemetry => {
    const ctComp = project.components.find((c) => c.instanceId === compId);
    const ctType =
      String(ctComp?.parameters.ctType ?? 'sct_013_000') === 'sct_1v_wrong'
        ? 'sct_1v_wrong'
        : 'sct_013_000';
    const rawWiring = String(ctComp?.parameters.clampWiring ?? 'l_only');
    const wiring: Atm90ChannelTelemetry['wiring'] =
      rawWiring === 'l_plus_n' ||
      rawWiring === 'reversed' ||
      rawWiring === 'unplugged_live'
        ? rawWiring
        : 'l_only';

    const latestCtOp = operatingStates[`${compId}::__ct`];
    const openSecondaryHazard = Boolean(
      latestCtOp?.kind === 'current_transformer' && latestCtOp.open_secondary_hazard
    );

    if (!ipem || windowSamples.length < 6) {
      return {
        ctType,
        wiring,
        secondaryVrms: 0,
        estimatedIrms: 0,
        watts: 0,
        powerFactor: 0,
        openSecondaryHazard,
      };
    }

    const pKey = `${ipem.instanceId}:CT${channelNum}P`;
    const nKey = `${ipem.instanceId}:CT${channelNum}N`;
    const vSecArr = windowSamples.map(
      (s) => (s.terminalVoltages[pKey] ?? 0) - (s.terminalVoltages[nKey] ?? 0)
    );
    const iPriEstArr = vSecArr.map((vSec) => (vSec / 4.8) * 2000);

    const { acRms: secondaryVrms } = rmsAndMean(vSecArr);
    const { acRms: estimatedIrms } = rmsAndMean(iPriEstArr);

    let sumPower = 0;
    for (let i = 0; i < windowSamples.length; i += 1) {
      const vAcInst = acTrace[i] - acStats.mean;
      sumPower += vAcInst * iPriEstArr[i];
    }
    const watts = sumPower / windowSamples.length;
    const va = acVrms * estimatedIrms;
    const powerFactor = va > 1e-2 ? Math.min(1, Math.abs(watts) / va) : 0;

    return {
      ctType,
      wiring,
      secondaryVrms,
      estimatedIrms,
      watts,
      powerFactor,
      openSecondaryHazard,
    };
  };

  const ct1 = evalCt('ct1', 1);
  const ct2 = evalCt('ct2', 2);
  const ct3 = evalCt('ct3', 3);

  const cr2032Inserted = Boolean(ipem?.parameters.cr2032Installed ?? true);
  const rtcRetained = ipemPowered3v3 || cr2032Inserted;

  // OLED screen lines (4 pages)
  const pageTitles = ['MAINS & DC', 'CT CHANNELS', 'I2C & GUARD', 'RTC & SYSTEM'];
  const pageTitle = pageTitles[oledPage] ?? 'MAINS & DC';
  let oledLines: string[];
  if (!oledInstalled) {
    oledLines = ['[NO OLED MODULE]', 'Insert SH1106 on', 'BB2 cols 8-11 to', 'view UI readout'];
  } else if (oledBurned) {
    oledLines = ['!! OLED BURNED !!', 'VCC <-> GND swap', 'damaged driver.', 'Click Repair'];
  } else if (!ipemPowered3v3 || !oledPoweredNet) {
    oledLines = ['[DISPLAY OFF]', `3V3: ${vcc3v3.toFixed(2)}V`, `DC+: ${vIn12.toFixed(2)}V`, 'Check BB1/D17/Buck'];
  } else if (addressConflict0x3c) {
    oledLines = ['I2C ERROR 0x3C!', 'PCF8574AT collides', 'with SH1106 OLED', 'Use PCF8574T 0x20'];
  } else if (!oledOnSdaScl) {
    oledLines = ['I2C NO SIGNAL', 'Check SDA / SCL', 'jumpers on BB2', 'cols 10-11'];
  } else if (oledPage === 0) {
    oledLines = [
      `MAINS ${acVrms.toFixed(0)}V ${freqHz}Hz`,
      `MAIN  ${ct1.watts.toFixed(0)} W`,
      `DC+ ${vIn12.toFixed(1)}V  3V3 ${vcc3v3.toFixed(1)}V`,
      missingPullups.length > 0 ? `WARN NO PU:${missingPullups[0]}` : 'BUS OK · PAGE 1/4',
    ];
  } else if (oledPage === 1) {
    oledLines = [
      `CT1 MAIN ${ct1.watts.toFixed(0)} W`,
      `CT2 FAN  ${ct2.watts.toFixed(0)}W PF${ct2.powerFactor.toFixed(2)}`,
      `CT3 KET  ${ct3.watts.toFixed(0)}W PF${ct3.powerFactor.toFixed(2)}`,
      trsBank?.parameters.sleevesIsolated === false ? 'TRS SHORT FAULT!' : 'DIFF BURDEN OK',
    ];
  } else if (oledPage === 2) {
    oledLines = [
      `I2C SDA:${sdaVoltage.toFixed(1)}V OK`,
      `PCF8574 ${pcfAddr} ${pcfOnBus ? 'ACK' : 'NACK'}`,
      `R_lim:${String(rLim?.parameters.rLimMode ?? '2r2')}`,
      `F1:${f1Bb1?.parameters.blown ? 'BLOWN' : 'OK'} CR:${cr2032Inserted ? 'OK' : 'NO'}`,
    ];
  } else {
    oledLines = [
      `RTC ${rtcRetained ? '2026-12-07 OK' : 'RESET 2000-01'}`,
      `TEMP +27.4C (0x48)`,
      `ESP32-C5 BEHAV`,
      `PAGE 4/4 [UP/DN]`,
    ];
  }

  // Collect Faults & Safety Alerts
  const faults: string[] = [];
  const safetyAlerts: string[] = [];

  for (const c of project.components) {
    if (c.parameters.blown) faults.push(`${c.label ?? c.instanceId} fuse melted open`);
  }
  if (d17Burned) faults.push('IPEM D17 (RB168VAM150) burned open from >5A capacitor inrush');
  if (buckBurned) faults.push('IPEM AP63203 buck destroyed (>32V overvoltage)');
  if (oledBurned) faults.push('SH1106 OLED burned open from VCC/GND reversal');
  if (addressConflict0x3c) faults.push('I²C address collision at 0x3C (PCF8574AT vs SH1106)');
  if (ipem && !ipemPowered3v3 && vIn12 > 0.5 && vIn12 < 3.8 && !d17Burned && !buckBurned) {
    faults.push(`AP63203 UVLO brownout (DC_int=${vIn12.toFixed(2)}V < 3.8V)`);
  }
  if (trsBank && trsBank.parameters.sleevesIsolated === false) {
    faults.push('TRS sleeve cross-short corrupting differential CT readings');
  }
  if (missingPullups.length > 0) {
    faults.push(`Missing BB3 10kΩ pull-ups: ${missingPullups.join(', ')}`);
  }

  if (pg9 && pg9.parameters.pg9Present === false) {
    safetyAlerts.push('PG9 strain-relief gland missing on HV entry cable');
  }
  if (
    mainSw &&
    String(mainSw.parameters.switchType) === 'spst' &&
    Boolean(wall?.parameters.plugFlipped) &&
    mainSw.parameters.closed === false
  ) {
    safetyAlerts.push('CRITICAL: SPST switch + flipped plug leaves 230Vrms Neutral LIVE');
  }
  if (ct1.openSecondaryHazard || ct2.openSecondaryHazard || ct3.openSecondaryHazard) {
    safetyAlerts.push('HAZARD: Live CT secondary unplugged (>100V open-circuit spike)');
  }
  if (!cr2032Inserted) {
    safetyAlerts.push('J6 CR2032 coin cell missing — DS3231SN loses time on power-off');
  }
  if (String(tx3w?.parameters.txMode) === 'wrong_dc') {
    safetyAlerts.push('TB11 fed by wrong DC adapter — ATM90E36A has no AC zero-crossing');
  }

  return {
    telemetry: {
      firmwareModel: 'behavioral_esp32_c5',
      ipemPowered3v3,
      ipemPowered5v,
      vcc3v3,
      vcc5v,
      i2cBusHealthy,
      sdaVoltage,
      sclVoltage,
      addressConflict0x3c,
      conflictDetail: addressConflict0x3c
        ? 'PCF8574AT (0x3C) collides with SH1106 OLED (0x3C) on SDA/SCL'
        : null,
      i2cDevices,
      oled: {
        powered: oledPoweredNet && !oledBurned && ipemPowered3v3,
        burned: oledBurned,
        page: oledPage,
        pageTitle,
        lines: oledLines,
      },
      buttons: {
        upPressed,
        selectPressed,
        downPressed,
        missingPullups,
        debounceOk,
      },
      atm90: {
        active: ipemPowered3v3 && acVrms > 20,
        vrms: acVrms,
        freqHz,
        ct1,
        ct2,
        ct3,
      },
      cr2032Inserted,
      rtcRetained,
      safetyAlerts,
      faults,
    },
    nextUiState: {
      oledPage,
      prevUpPressed: upPressed,
      prevSelectPressed: selectPressed,
      prevDownPressed: downPressed,
    },
  };
}
