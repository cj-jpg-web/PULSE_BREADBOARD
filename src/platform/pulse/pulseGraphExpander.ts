import type { ComponentDefinition, PlacedComponentV1 } from '../schema/types';
import type {
  CircuitComponentInput,
  CircuitWireInput,
} from '../sim/protocol';

export const PULSE_GND_REF_ID = '__pulse_gnd_ref';

export interface PulseExpandOutput {
  components: CircuitComponentInput[];
  wires: CircuitWireInput[];
}

function makeCarrier(id: string): CircuitComponentInput {
  return {
    id,
    kind: {
      type: 'breadboard',
      kind: 'bb400',
      profile: {
        columns: 30,
        railSegmentation: { kind: 'continuous' },
      },
    },
  };
}

function wireIdeal(
  id: string,
  c1: string,
  p1: string,
  c2: string,
  p2: string
): CircuitWireInput {
  return {
    id,
    from: { componentId: c1, pinId: p1 },
    to: { componentId: c2, pinId: p2 },
    kind: { kind: 'ideal' },
  };
}

function wireRes(
  id: string,
  c1: string,
  p1: string,
  c2: string,
  p2: string,
  resistanceOhms: number
): CircuitWireInput {
  return {
    id,
    from: { componentId: c1, pinId: p1 },
    to: { componentId: c2, pinId: p2 },
    kind: { kind: 'resistive', resistance_ohms: resistanceOhms },
  };
}

function addResistorBetween(
  out: PulseExpandOutput,
  resId: string,
  c1: string,
  p1: string,
  c2: string,
  p2: string,
  resistanceOhms: number
): void {
  out.components.push({
    id: resId,
    kind: { type: 'resistor', resistance_ohms: resistanceOhms },
  });
  out.wires.push(
    wireIdeal(`${resId}:wa`, resId, 'a', c1, p1),
    wireIdeal(`${resId}:wb`, resId, 'b', c2, p2)
  );
}

function addBleedsToGnd(
  out: PulseExpandOutput,
  compId: string,
  pinIds: string[],
  bleedOhms = 1e8
): void {
  for (const pin of pinIds) {
    addResistorBetween(
      out,
      `${compId}::__bleed_${pin}`,
      compId,
      pin,
      PULSE_GND_REF_ID,
      'gnd',
      bleedOhms
    );
  }
}

export function isPulseExpandedPrimitive(
  def: ComponentDefinition
): boolean {
  const k = def.electrical.primitiveKind;
  return (
    k.startsWith('pulse_') ||
    def.id === 'pulse.mcb_breaker'
  );
}

export function expandPulseComponent(
  comp: PlacedComponentV1,
  def: ComponentDefinition
): PulseExpandOutput {
  const out: PulseExpandOutput = { components: [], wires: [] };
  const id = comp.instanceId;
  const p = comp.parameters;
  const kind =
    def.id === 'pulse.mcb_breaker' ? 'pulse_mcb_breaker' : def.electrical.primitiveKind;

  switch (kind) {
    case 'pulse_wall_outlet': {
      const wallAcOn = Boolean(p.wallAcOn ?? true);
      const flipped = Boolean(p.plugFlipped ?? false);
      const vRms = wallAcOn ? Number(p.gridVoltageVrms ?? 230) : 0;
      const freqHz = Number(p.freqHz ?? 60);

      out.components.push(
        makeCarrier(id),
        makeCarrier(`${id}::__nodes`),
        {
          id: `${id}::__ac`,
          kind: {
            type: 'ac_voltage_source',
            v_rms: vRms,
            freq_hz: freqHz,
            phase_deg: 0,
            dc_offset_v: 0,
            internal_resistance_ohms: 0.05,
          },
        }
      );
      out.wires.push(
        wireIdeal(`${id}::__w_ac_p`, `${id}::__ac`, 'pos', `${id}::__nodes`, 'hot'),
        wireIdeal(`${id}::__w_ac_n`, `${id}::__ac`, 'neg', `${id}::__nodes`, 'neu')
      );
      addResistorBetween(out, `${id}::__pe_tie`, id, 'PE', PULSE_GND_REF_ID, 'gnd', 0.001);
      addResistorBetween(
        out,
        `${id}::__neu_tie`,
        `${id}::__nodes`,
        'neu',
        PULSE_GND_REF_ID,
        'gnd',
        0.001
      );
      if (flipped) {
        out.wires.push(
          wireRes(`${id}::__w_l`, id, 'L', `${id}::__nodes`, 'neu', 0.002),
          wireRes(`${id}::__w_n`, id, 'N', `${id}::__nodes`, 'hot', 0.002)
        );
      } else {
        out.wires.push(
          wireRes(`${id}::__w_l`, id, 'L', `${id}::__nodes`, 'hot', 0.002),
          wireRes(`${id}::__w_n`, id, 'N', `${id}::__nodes`, 'neu', 0.002)
        );
      }
      addBleedsToGnd(out, id, ['L', 'N']);
      return out;
    }

    case 'pulse_pg9_gland': {
      out.components.push(makeCarrier(id));
      out.wires.push(
        wireRes(`${id}::__w_l`, id, 'l_in', id, 'l_out', 0.002),
        wireRes(`${id}::__w_n`, id, 'n_in', id, 'n_out', 0.002)
      );
      addBleedsToGnd(out, id, ['l_in', 'l_out', 'n_in', 'n_out']);
      return out;
    }

    case 'pulse_main_switch': {
      const swType = String(p.switchType ?? 'dpst');
      const closed = Boolean(p.closed ?? true);
      out.components.push(makeCarrier(id));
      if (swType === 'spst') {
        out.components.push({
          id: `${id}::__sw`,
          kind: { type: 'spst_switch', closed, r_on_ohms: 0.02 },
        });
        out.wires.push(
          wireIdeal(`${id}::__w_l1`, id, 'l_in', `${id}::__sw`, 'a'),
          wireIdeal(`${id}::__w_l2`, id, 'l_out', `${id}::__sw`, 'b')
        );
        // SPST does NOT interrupt Neutral -> direct pass-through!
        addResistorBetween(out, `${id}::__n_bypass`, id, 'n_in', id, 'n_out', 0.005);
      } else {
        out.components.push({
          id: `${id}::__sw`,
          kind: { type: 'dpst_switch', closed, r_on_ohms: 0.02 },
        });
        out.wires.push(
          wireIdeal(`${id}::__w_a1`, id, 'l_in', `${id}::__sw`, 'a1'),
          wireIdeal(`${id}::__w_b1`, id, 'l_out', `${id}::__sw`, 'b1'),
          wireIdeal(`${id}::__w_a2`, id, 'n_in', `${id}::__sw`, 'a2'),
          wireIdeal(`${id}::__w_b2`, id, 'n_out', `${id}::__sw`, 'b2')
        );
      }
      addBleedsToGnd(out, id, ['l_in', 'l_out', 'n_in', 'n_out']);
      return out;
    }

    case 'pulse_fuse': {
      const intact = Boolean(p.intact ?? true);
      const blown = Boolean(p.blown ?? false) || !intact;
      out.components.push({
        id,
        kind: {
          type: 'fuse',
          rating_a: Number(p.ratingA ?? 1.0),
          i2t_melt_a2s: Number(p.i2tMeltA2s ?? 6.73),
          r_cold_ohms: 0.06,
          blown,
        },
      });
      addBleedsToGnd(out, id, ['a', 'b']);
      return out;
    }

    case 'pulse_wago': {
      const connected = Boolean(p.connected ?? true);
      const rPort = connected ? 0.004 : 1e8;
      out.components.push(makeCarrier(id), makeCarrier(`${id}::__star`));
      addResistorBetween(out, `${id}::__r1`, id, 'p1', `${id}::__star`, 'hub', rPort);
      addResistorBetween(out, `${id}::__r2`, id, 'p2', `${id}::__star`, 'hub', rPort);
      addResistorBetween(out, `${id}::__r3`, id, 'p3', `${id}::__star`, 'hub', rPort);
      addResistorBetween(out, `${id}::__hub_bleed`, `${id}::__star`, 'hub', PULSE_GND_REF_ID, 'gnd', 1e8);
      return out;
    }

    case 'pulse_tx_3w': {
      const mode = String(p.txMode ?? '12vac');
      if (mode === '12vac' || mode === '9vac') {
        const turnsRatio = mode === '9vac' ? 9 / 230 : 12 / 230;
        out.components.push({
          id,
          kind: {
            type: 'transformer',
            turns_ratio: turnsRatio,
            r_pri_ohms: 45,
            r_sec_ohms: 2.5,
            r_mag_ohms: 25_000,
            isolation_bleed_ohms: 1e7,
          },
        });
        addBleedsToGnd(out, id, ['p1', 'p2', 's1', 's2']);
      } else if (mode === 'wrong_dc') {
        out.components.push(makeCarrier(id), {
          id: `${id}::__dc_wrong`,
          kind: {
            type: 'voltage_source',
            voltage_v: 12.0,
            internal_resistance_ohms: 2.5,
          },
        });
        addResistorBetween(out, `${id}::__pri_open`, id, 'p1', id, 'p2', 1e8);
        out.wires.push(
          wireIdeal(`${id}::__w_dc_p`, `${id}::__dc_wrong`, 'pos', id, 's1'),
          wireIdeal(`${id}::__w_dc_n`, `${id}::__dc_wrong`, 'neg', id, 's2')
        );
        addBleedsToGnd(out, id, ['p1', 'p2', 's1', 's2']);
      } else {
        out.components.push(makeCarrier(id));
        addResistorBetween(out, `${id}::__pri_open`, id, 'p1', id, 'p2', 1e8);
        addResistorBetween(out, `${id}::__sec_open`, id, 's1', id, 's2', 1e8);
        addBleedsToGnd(out, id, ['p1', 'p2', 's1', 's2']);
      }
      return out;
    }

    case 'pulse_internal_outlet': {
      out.components.push(makeCarrier(id));
      out.wires.push(
        wireRes(`${id}::__w_l`, id, 'l_in', id, 'ac_l_out', 0.004),
        wireRes(`${id}::__w_n`, id, 'n_in', id, 'ac_n_out', 0.004)
      );
      addBleedsToGnd(out, id, ['l_in', 'n_in', 'ac_l_out', 'ac_n_out']);
      return out;
    }

    case 'pulse_avidus_ups': {
      const connected = Boolean(p.connected ?? true);
      const voltageV = Number(p.voltageV ?? 12.6);
      const rInt = Math.max(0.01, Number(p.internalResistanceOhms ?? 0.25));
      out.components.push(makeCarrier(id));
      // Galvanically isolated SMPS charger input on AC side
      addResistorBetween(out, `${id}::__ac_chg`, id, 'ac_l', id, 'ac_n', 20_000);
      addBleedsToGnd(out, id, ['ac_l', 'ac_n']);
      // Battery-backed DC output side
      if (connected) {
        out.components.push({
          id: `${id}::__dc_src`,
          kind: {
            type: 'voltage_source',
            voltage_v: voltageV,
            internal_resistance_ohms: rInt,
          },
        });
        out.wires.push(
          wireIdeal(`${id}::__w_pos`, `${id}::__dc_src`, 'pos', id, 'pos'),
          wireIdeal(`${id}::__w_neg`, `${id}::__dc_src`, 'neg', id, 'neg')
        );
      } else {
        addResistorBetween(out, `${id}::__dc_open`, id, 'pos', id, 'neg', 1e8);
      }
      addResistorBetween(out, `${id}::__neg_gnd`, id, 'neg', PULSE_GND_REF_ID, 'gnd', 0.001);
      return out;
    }

    case 'pulse_r_lim': {
      const mode = String(p.rLimMode ?? '2r2');
      let rOhms = Number(p.resistanceOhms ?? 2.2);
      if (mode === '0r_short') rOhms = 0.01;
      else if (mode === '2k2_wrong') rOhms = 2200;
      else if (mode === 'open') rOhms = 1e8;
      else if (mode === '2r2') rOhms = Number(p.resistanceOhms ?? 2.2);
      out.components.push({
        id,
        kind: { type: 'resistor', resistance_ohms: Math.max(0.005, rOhms) },
      });
      addBleedsToGnd(out, id, ['a', 'b']);
      return out;
    }

    case 'pulse_tvs': {
      const mode = String(p.tvsMode ?? 'p6ke15a');
      const bvV = Number(p.bvV ?? 15.0);
      if (mode === 'p6ke15a') {
        out.components.push({
          id,
          kind: {
            type: 'tvs_diode',
            params: {
              isA: 1e-11,
              n: 1.5,
              vtV: 0.02585,
              rsOhms: 0.35,
              gMin: 1e-12,
              gLeakS: 1e-7,
              bvV,
              ibvA: 1e-3,
              nbv: 1.2,
              bidirectional: false,
            },
          },
        });
      } else if (mode === 'reversed') {
        out.components.push(makeCarrier(id), {
          id: `${id}::__rev_diode`,
          kind: {
            type: 'tvs_diode',
            params: {
              isA: 1e-11,
              n: 1.5,
              vtV: 0.02585,
              rsOhms: 0.35,
              gMin: 1e-12,
              gLeakS: 1e-7,
              bvV,
              ibvA: 1e-3,
              nbv: 1.2,
              bidirectional: false,
            },
          },
        });
        out.wires.push(
          wireIdeal(`${id}::__w_rev_a`, `${id}::__rev_diode`, 'anode', id, 'cathode'),
          wireIdeal(`${id}::__w_rev_k`, `${id}::__rev_diode`, 'cathode', id, 'anode')
        );
      } else {
        out.components.push(makeCarrier(id));
        addResistorBetween(out, `${id}::__open`, id, 'cathode', id, 'anode', 1e8);
      }
      addBleedsToGnd(out, id, ['cathode', 'anode']);
      return out;
    }

    case 'pulse_cap_c1': {
      const mode = String(p.cap1Mode ?? '470uf');
      if (mode === '470uf') {
        out.components.push({
          id,
          kind: {
            type: 'capacitor',
            capacitance_f: Math.max(1e-9, Number(p.capacitanceF ?? 470e-6)),
            initial_voltage_v: Number(p.initialVoltageV ?? 0),
          },
        });
      } else if (mode === 'reversed') {
        out.components.push(makeCarrier(id));
        addResistorBetween(out, `${id}::__rev_short`, id, 'pos', id, 'neg', 0.4);
      } else {
        out.components.push(makeCarrier(id));
        addResistorBetween(out, `${id}::__open`, id, 'pos', id, 'neg', 1e8);
      }
      addBleedsToGnd(out, id, ['pos', 'neg']);
      return out;
    }

    case 'pulse_ipem_plus': {
      const burnedD17 = Boolean(p.burnedD17 ?? false);
      const burnedAp = Boolean(p.burnedAp63203 ?? false);
      const wifiTx = Boolean(p.wifiTxPeak ?? false);
      const rCoreLoad = wifiTx ? 4.73 : 12.5; // ~2.3 W Wi-Fi TX peak vs ~0.87 W nominal

      out.components.push(makeCarrier(id), makeCarrier(`${id}::__int`));

      // Ground ties + bleed
      addResistorBetween(out, `${id}::__gnd_tie`, id, 'JP4_GND', id, 'DCGND', 0.001);
      addResistorBetween(out, `${id}::__dcgnd_bleed`, id, 'DCGND', PULSE_GND_REF_ID, 'gnd', 1e6);

      // TB11 AC sense input (100k divider + 1M CM ref)
      addResistorBetween(out, `${id}::__ac_sense`, id, 'AC1', id, 'AC2', 100_000);
      addResistorBetween(out, `${id}::__ac_cm`, id, 'AC2', id, 'DCGND', 1e6);

      // D17 RB168VAM150 reverse/surge protection Schottky diode (I_FSM = 5.0 A)
      out.components.push({
        id: `${id}::__ipem_d17`,
        kind: {
          type: 'diode',
          params: {
            isA: 2.0e-6,
            n: 1.08,
            vtV: 0.02585,
            rsOhms: 0.08,
            gMin: 1e-12,
            gLeakS: 1e-7,
            bvV: 150,
            ibvA: 1e-4,
            nbv: 1.2,
            bidirectional: false,
            maxSurgeCurrentA: 5.0,
            failedOpen: burnedD17,
          },
        },
      });
      out.wires.push(
        wireIdeal(`${id}::__d17_a`, `${id}::__ipem_d17`, 'anode', id, 'DC+'),
        wireIdeal(`${id}::__d17_k`, `${id}::__ipem_d17`, 'cathode', `${id}::__int`, 'v_dc_int')
      );

      // C69 (220uF) + C71 (10uF) = 230uF bulk cap + R85/R86 (360k) bleeder
      out.components.push({
        id: `${id}::__c69_71`,
        kind: { type: 'capacitor', capacitance_f: 230e-6, initial_voltage_v: 0 },
      });
      out.wires.push(
        wireIdeal(`${id}::__c69_p`, `${id}::__c69_71`, 'pos', `${id}::__int`, 'v_dc_int'),
        wireIdeal(`${id}::__c69_n`, `${id}::__c69_71`, 'neg', id, 'DCGND')
      );
      addResistorBetween(out, `${id}::__r85_86`, `${id}::__int`, 'v_dc_int', id, 'DCGND', 360_000);

      // AP63203 3.3V buck regulator (32 V abs max)
      out.components.push({
        id: `${id}::__ipem_buck`,
        kind: {
          type: 'buck_regulator',
          v_out_v: 3.3,
          v_in_min_v: 3.8,
          v_in_max_v: 32.0,
          efficiency: 0.88,
          r_out_ohms: 0.05,
          quiescent_a: 0.001,
          destroyed: burnedAp,
        },
      });
      out.wires.push(
        wireIdeal(`${id}::__bk_in`, `${id}::__ipem_buck`, 'vin', `${id}::__int`, 'v_dc_int'),
        wireIdeal(`${id}::__bk_gnd`, `${id}::__ipem_buck`, 'gnd', id, 'DCGND'),
        wireIdeal(`${id}::__bk_out`, `${id}::__ipem_buck`, 'vout', id, 'JP4_3V3')
      );

      // Core 3.3V digital load + 10k I2C pull-ups on JP4_SDA / JP4_SCL
      addResistorBetween(out, `${id}::__core_load`, id, 'JP4_3V3', id, 'JP4_GND', rCoreLoad);
      addResistorBetween(out, `${id}::__pu_sda`, id, 'JP4_3V3', id, 'JP4_SDA', 10_000);
      addResistorBetween(out, `${id}::__pu_scl`, id, 'JP4_3V3', id, 'JP4_SCL', 10_000);

      // ATM90E36A differential CT burdens (2.4 + 2.4 Ohm with 100k CM bias to JP4_GND)
      for (const ch of [1, 2, 3]) {
        const cm = `ct${ch}_cm`;
        addResistorBetween(out, `${id}::__b${ch}_p`, id, `CT${ch}P`, `${id}::__int`, cm, 2.4);
        addResistorBetween(out, `${id}::__b${ch}_n`, `${id}::__int`, cm, id, `CT${ch}N`, 2.4);
        addResistorBetween(out, `${id}::__b${ch}_cm`, `${id}::__int`, cm, id, 'JP4_GND', 100_000);
      }

      addBleedsToGnd(out, id, ['DC+']);
      return out;
    }

    case 'pulse_oled': {
      const installed = Boolean(p.installed ?? true);
      const pinSwapped = Boolean(p.pinSwapped ?? false);
      const burnedOled = Boolean(p.burnedOled ?? false);
      out.components.push(makeCarrier(id));
      if (installed && !burnedOled) {
        // Swapped VCC/GND shorts through low-Z protection diode causing destruction
        addResistorBetween(out, `${id}::__pwr`, id, 'vcc', id, 'gnd', pinSwapped ? 10.0 : 165.0);
      } else {
        addResistorBetween(out, `${id}::__pwr`, id, 'vcc', id, 'gnd', 1e8);
      }
      addBleedsToGnd(out, id, ['gnd', 'vcc', 'scl', 'sda']);
      return out;
    }

    case 'pulse_pcf8574': {
      const variant = String(p.variant ?? 'pcf8574t_0x20');
      const present = variant !== 'missing';
      out.components.push(makeCarrier(id));
      addResistorBetween(out, `${id}::__pwr`, id, 'vdd', id, 'vss', present ? 330.0 : 1e8);
      addBleedsToGnd(out, id, [
        'vdd', 'sda', 'scl', 'int', 'p7', 'p6', 'p5', 'p4',
        'a0', 'a1', 'a2', 'p0', 'p1', 'p2', 'p3', 'vss',
      ]);
      return out;
    }

    case 'pulse_cap_104': {
      const present = Boolean(p.present ?? true);
      if (present) {
        out.components.push({
          id,
          kind: {
            type: 'capacitor',
            capacitance_f: Math.max(1e-12, Number(p.capacitanceF ?? 100e-9)),
            initial_voltage_v: 0,
          },
        });
      } else {
        out.components.push(makeCarrier(id));
        addResistorBetween(out, `${id}::__open`, id, 'pos', id, 'neg', 1e8);
      }
      addBleedsToGnd(out, id, ['pos', 'neg']);
      return out;
    }

    case 'pulse_utility_feeder': {
      const energized = Boolean(p.energized ?? true);
      const vRms = energized ? Number(p.gridVoltageVrms ?? 230) : 0;
      const freqHz = Number(p.freqHz ?? 60);
      out.components.push(makeCarrier(id), {
        id: `${id}::__ac`,
        kind: {
          type: 'ac_voltage_source',
          v_rms: vRms,
          freq_hz: freqHz,
          phase_deg: 0,
          dc_offset_v: 0,
          internal_resistance_ohms: 0.02,
        },
      });
      out.wires.push(
        wireIdeal(`${id}::__w_l`, `${id}::__ac`, 'pos', id, 'L'),
        wireIdeal(`${id}::__w_n`, `${id}::__ac`, 'neg', id, 'N')
      );
      addResistorBetween(out, `${id}::__n_gnd`, id, 'N', PULSE_GND_REF_ID, 'gnd', 0.001);
      addBleedsToGnd(out, id, ['L']);
      return out;
    }

    case 'pulse_mcb_breaker': {
      const closed = Boolean(p.closed ?? true);
      out.components.push(makeCarrier(id), {
        id: `${id}::__sw`,
        kind: { type: 'spst_switch', closed, r_on_ohms: 0.01 },
      });
      out.wires.push(
        wireIdeal(`${id}::__w_in`, id, 'in', `${id}::__sw`, 'a'),
        wireIdeal(`${id}::__w_out`, id, 'out', `${id}::__sw`, 'b')
      );
      addBleedsToGnd(out, id, ['in', 'out']);
      return out;
    }

    case 'pulse_trs_bank': {
      const isolated = Boolean(p.sleevesIsolated ?? true);
      out.components.push(makeCarrier(id));
      for (const ch of [1, 2, 3]) {
        out.wires.push(
          wireRes(`${id}::__p${ch}`, id, `ch${ch}_p`, id, `ct${ch}_p`, 0.01),
          wireRes(`${id}::__n${ch}`, id, `ch${ch}_n`, id, `ct${ch}_n`, 0.01)
        );
      }
      if (!isolated) {
        addResistorBetween(out, `${id}::__short_12`, id, 'ct1_n', id, 'ct2_n', 0.05);
        addResistorBetween(out, `${id}::__short_23`, id, 'ct2_n', id, 'ct3_n', 0.05);
      }
      addBleedsToGnd(out, id, [
        'ch1_p', 'ch1_n', 'ch2_p', 'ch2_n', 'ch3_p', 'ch3_n',
        'ct1_p', 'ct1_n', 'ct2_p', 'ct2_n', 'ct3_p', 'ct3_n',
      ]);
      return out;
    }

    case 'pulse_ct_clamp': {
      const ctType = String(p.ctType ?? 'sct_013_000');
      const wiring = String(p.clampWiring ?? 'l_only');
      const polaritySign = wiring === 'reversed' ? -1 : 1;
      const cancelled = wiring === 'l_plus_n';
      const unplugged = wiring === 'unplugged_live';

      out.components.push(makeCarrier(id), {
        id: `${id}::__ct`,
        kind: {
          type: 'current_transformer',
          turns_ratio: 2000,
          r_pri_ohms: 0.005,
          r_sec_ohms: 40,
          r_clamp_open_ohms: 100_000,
          polarity_sign: polaritySign,
          cancelled,
          isolation_bleed_ohms: 1e7,
        },
      });
      out.wires.push(
        wireIdeal(`${id}::__w_pi`, id, 'line_in', `${id}::__ct`, 'p1'),
        wireIdeal(`${id}::__w_po`, id, 'line_out', `${id}::__ct`, 'p2')
      );
      if (ctType === 'sct_1v_wrong') {
        addResistorBetween(
          out,
          `${id}::__wrong_1v_burd`,
          `${id}::__ct`,
          's1',
          `${id}::__ct`,
          's2',
          62.0
        );
      }
      if (unplugged) {
        addResistorBetween(out, `${id}::__open_sp`, id, 'sec_p', `${id}::__ct`, 's1', 1e8);
        addResistorBetween(out, `${id}::__open_sn`, id, 'sec_n', `${id}::__ct`, 's2', 1e8);
      } else {
        out.wires.push(
          wireRes(`${id}::__w_sp`, id, 'sec_p', `${id}::__ct`, 's1', 0.002),
          wireRes(`${id}::__w_sn`, id, 'sec_n', `${id}::__ct`, 's2', 0.002)
        );
      }
      addBleedsToGnd(out, id, ['line_in', 'line_out', 'sec_p', 'sec_n']);
      return out;
    }

    case 'pulse_fan': {
      const enabled = Boolean(p.enabled ?? true);
      out.components.push(makeCarrier(id), makeCarrier(`${id}::__int`));
      if (enabled) {
        addResistorBetween(out, `${id}::__r_fan`, id, 'L', `${id}::__int`, 'mid', 421.8);
        out.components.push({
          id: `${id}::__l_fan`,
          kind: {
            type: 'inductor',
            inductance_h: 1.078,
            series_resistance_ohms: 0.1,
            initial_current_a: 0,
          },
        });
        out.wires.push(
          wireIdeal(`${id}::__w_la`, `${id}::__int`, 'mid', `${id}::__l_fan`, 'a'),
          wireIdeal(`${id}::__w_lb`, `${id}::__l_fan`, 'b', id, 'N')
        );
      } else {
        addResistorBetween(out, `${id}::__open`, id, 'L', id, 'N', 1e8);
      }
      addBleedsToGnd(out, id, ['L', 'N']);
      return out;
    }

    case 'pulse_kettle': {
      const enabled = Boolean(p.enabled ?? true);
      out.components.push(makeCarrier(id));
      addResistorBetween(out, `${id}::__r_ket`, id, 'L', id, 'N', enabled ? 42.32 : 1e8);
      addBleedsToGnd(out, id, ['L', 'N']);
      return out;
    }

    default:
      throw new Error(`Unsupported PULSE primitive '${kind}' for '${comp.definitionId}'.`);
  }
}
