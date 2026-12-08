import type { ComponentDefinition } from '../../schema/types';

export const SEMICONDUCTORS_M2_PACK_ID = 'core.m2.semiconductors';

export const SEMICONDUCTORS_M2_COMPONENTS: ComponentDefinition[] = [
  {
    id: 'core.zener_diode',
    packId: SEMICONDUCTORS_M2_PACK_ID,
    category: 'Semiconductors',
    identity: {
      productName: 'Zener Diode',
      modelNumber: '5.1V Generic (1N4733A-class)',
      datasheetRefs: [
        'Two-sided Shockley PN junction with reverse breakdown knee at Bv and bulk series resistance Rs',
      ],
      schematicRefs: [],
      verificationStatus: 'generic_ideal',
    },
    footprint: {
      width: 4,
      height: 2,
      pins: [
        { id: 'anode', name: 'Anode', x: 0, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'cathode', name: 'Cathode', x: 4, y: 0, breadboardSnap: true, direction: 'bidirectional' },
      ],
    },
    visual: { rendererId: 'zener_diode' },
    parameters: [
      { key: 'bvV', label: 'Zener Voltage (Bv)', unit: 'V', defaultValue: 5.1, min: 1.2, max: 250, step: 0.1 },
      { key: 'ibvA', label: 'Test Knee Current (Ibv)', unit: 'A', defaultValue: 5e-3, min: 1e-7, max: 1, step: 1e-3 },
      { key: 'nbv', label: 'Breakdown Ideality (nbv)', unit: '', defaultValue: 1.0, min: 0.5, max: 10, step: 0.05 },
      { key: 'rsOhms', label: 'Dynamic Zener Resistance (Rs)', unit: 'Ω', defaultValue: 7.0, min: 0, max: 500, step: 0.5 },
      { key: 'isA', label: 'Forward Saturation (Is)', unit: 'A', defaultValue: 1e-12, min: 1e-30, max: 1e-3, step: 1e-12 },
      { key: 'n', label: 'Forward Ideality (n)', unit: '', defaultValue: 1.5, min: 0.5, max: 10, step: 0.05 },
      { key: 'vtV', label: 'Thermal Voltage (Vt)', unit: 'V', defaultValue: 0.02585, min: 0.005, max: 0.1, step: 0.0005 },
      { key: 'gLeakS', label: 'Reverse Leakage (G_leak)', unit: 'S', defaultValue: 1e-7, min: 0, max: 1e-2, step: 1e-8 },
      { key: 'gMin', label: 'G_min Conditioning', unit: 'S', defaultValue: 1e-12, min: 1e-15, max: 1e-6, step: 1e-12 },
    ],
    ratings: { maxPowerW: 1.0 },
    electrical: {
      fidelityClass: 'nonlinear_electrical',
      supportedAnalyses: { dc: true, transient: true, ac: false, spice: true },
      primitiveKind: 'zener_diode',
      limitations: [
        'Static DC/transient exponential breakdown model; junction capacitance, temperature drift, and M2.6 thermal derating/burnout are not yet active.',
      ],
    },
  },
  {
    id: 'core.tvs_diode',
    packId: SEMICONDUCTORS_M2_PACK_ID,
    category: 'Semiconductors',
    identity: {
      productName: 'TVS Protection Diode',
      modelNumber: '15V Standoff (SMBJ15A/CA-class)',
      datasheetRefs: [
        'Transient Voltage Suppressor supporting unidirectional or symmetrical bidirectional clamping above Bv with series clamp resistance Rs',
      ],
      schematicRefs: [],
      verificationStatus: 'generic_ideal',
    },
    footprint: {
      width: 4,
      height: 2,
      pins: [
        { id: 'anode', name: 'Pin 1 (Anode)', x: 0, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'cathode', name: 'Pin 2 (Cathode)', x: 4, y: 0, breadboardSnap: true, direction: 'bidirectional' },
      ],
    },
    visual: { rendererId: 'tvs_diode' },
    parameters: [
      {
        key: 'polarityMode',
        label: 'TVS Configuration',
        unit: '',
        defaultValue: 'bidirectional',
        valueType: 'select',
        options: [
          { value: 'bidirectional', label: 'Bidirectional (±Clamping)' },
          { value: 'unidirectional', label: 'Unidirectional (Asymmetric)' },
        ],
      },
      { key: 'bvV', label: 'Breakdown Voltage (Bv)', unit: 'V', defaultValue: 16.7, min: 2.0, max: 600, step: 0.1 },
      { key: 'ibvA', label: 'Breakdown Knee Current (Ibv)', unit: 'A', defaultValue: 1e-3, min: 1e-7, max: 1, step: 1e-4 },
      { key: 'nbv', label: 'Breakdown Ideality (nbv)', unit: '', defaultValue: 1.2, min: 0.5, max: 10, step: 0.05 },
      { key: 'rsOhms', label: 'Clamp Series Resistance (Rs)', unit: 'Ω', defaultValue: 0.4, min: 0, max: 100, step: 0.05 },
      { key: 'isA', label: 'Saturation Current (Is)', unit: 'A', defaultValue: 1e-11, min: 1e-30, max: 1e-3, step: 1e-11 },
      { key: 'n', label: 'Forward Ideality (n)', unit: '', defaultValue: 1.5, min: 0.5, max: 10, step: 0.05 },
      { key: 'vtV', label: 'Thermal Voltage (Vt)', unit: 'V', defaultValue: 0.02585, min: 0.005, max: 0.1, step: 0.0005 },
      { key: 'gLeakS', label: 'Standby Leakage (G_leak)', unit: 'S', defaultValue: 1e-7, min: 0, max: 1e-2, step: 1e-8 },
      { key: 'gMin', label: 'G_min Conditioning', unit: 'S', defaultValue: 1e-12, min: 1e-15, max: 1e-6, step: 1e-12 },
    ],
    ratings: { maxPowerW: 600 },
    electrical: {
      fidelityClass: 'nonlinear_electrical',
      supportedAnalyses: { dc: true, transient: true, ac: false, spice: true },
      primitiveKind: 'tvs_diode',
      limitations: [
        'Models steady-state and surge I-V clamping curve; junction capacitance and 8/20 µs pulse thermal failure thresholds are deferred to M2.6.',
      ],
    },
  },
  {
    id: 'core.npn_bjt',
    packId: SEMICONDUCTORS_M2_PACK_ID,
    category: 'Semiconductors',
    identity: {
      productName: 'NPN BJT Transistor',
      modelNumber: 'Generic NPN (2N2222-class)',
      datasheetRefs: [
        'Ebers-Moll coupled 3-terminal transport model with forward/reverse gain and collector/base/emitter ohmic resistances',
      ],
      schematicRefs: [],
      verificationStatus: 'generic_ideal',
    },
    footprint: {
      width: 3,
      height: 2,
      pins: [
        { id: 'collector', name: 'Collector (C)', x: 0, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'base', name: 'Base (B)', x: 1, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'emitter', name: 'Emitter (E)', x: 2, y: 0, breadboardSnap: true, direction: 'bidirectional' },
      ],
    },
    visual: { rendererId: 'npn_bjt' },
    parameters: [
      { key: 'betaF', label: 'Forward Beta (βF)', unit: '', defaultValue: 100, min: 1, max: 5000, step: 5 },
      { key: 'betaR', label: 'Reverse Beta (βR)', unit: '', defaultValue: 1, min: 0.05, max: 100, step: 0.1 },
      { key: 'isA', label: 'Saturation Current (Is)', unit: 'A', defaultValue: 1e-14, min: 1e-30, max: 1e-5, step: 1e-15 },
      { key: 'nf', label: 'Forward Emission (nf)', unit: '', defaultValue: 1.0, min: 0.5, max: 5, step: 0.05 },
      { key: 'nr', label: 'Reverse Emission (nr)', unit: '', defaultValue: 1.0, min: 0.5, max: 5, step: 0.05 },
      { key: 'vtV', label: 'Thermal Voltage (Vt)', unit: 'V', defaultValue: 0.02585, min: 0.005, max: 0.1, step: 0.0005 },
      { key: 'rcOhms', label: 'Collector Resistance (Rc)', unit: 'Ω', defaultValue: 1.0, min: 0, max: 500, step: 0.5 },
      { key: 'rbOhms', label: 'Base Resistance (Rb)', unit: 'Ω', defaultValue: 10.0, min: 0, max: 5000, step: 1 },
      { key: 'reOhms', label: 'Emitter Resistance (Re)', unit: 'Ω', defaultValue: 0.5, min: 0, max: 500, step: 0.5 },
      { key: 'gLeakS', label: 'Junction Leakage (G_leak)', unit: 'S', defaultValue: 0, min: 0, max: 1e-3, step: 1e-10 },
      { key: 'gMin', label: 'G_min Conditioning', unit: 'S', defaultValue: 1e-12, min: 1e-15, max: 1e-6, step: 1e-12 },
    ],
    ratings: { maxPowerW: 0.625, maxCurrentA: 0.8 },
    electrical: {
      fidelityClass: 'nonlinear_electrical',
      supportedAnalyses: { dc: true, transient: true, ac: false, spice: true },
      primitiveKind: 'npn_bjt',
      limitations: [
        'Generic Ebers-Moll Level-1 compact model; omits Early voltage V_AF, high-injection roll-off (IKF), junction capacitances Cje/Cjc, storage delay tau_F, and thermal derating.',
      ],
    },
  },
  {
    id: 'core.pnp_bjt',
    packId: SEMICONDUCTORS_M2_PACK_ID,
    category: 'Semiconductors',
    identity: {
      productName: 'PNP BJT Transistor',
      modelNumber: 'Generic PNP (2N2907-class)',
      datasheetRefs: [
        'Complementary Ebers-Moll 3-terminal transport model with forward/reverse gain and C/B/E series resistances',
      ],
      schematicRefs: [],
      verificationStatus: 'generic_ideal',
    },
    footprint: {
      width: 3,
      height: 2,
      pins: [
        { id: 'collector', name: 'Collector (C)', x: 0, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'base', name: 'Base (B)', x: 1, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'emitter', name: 'Emitter (E)', x: 2, y: 0, breadboardSnap: true, direction: 'bidirectional' },
      ],
    },
    visual: { rendererId: 'pnp_bjt' },
    parameters: [
      { key: 'betaF', label: 'Forward Beta (βF)', unit: '', defaultValue: 100, min: 1, max: 5000, step: 5 },
      { key: 'betaR', label: 'Reverse Beta (βR)', unit: '', defaultValue: 1, min: 0.05, max: 100, step: 0.1 },
      { key: 'isA', label: 'Saturation Current (Is)', unit: 'A', defaultValue: 1e-14, min: 1e-30, max: 1e-5, step: 1e-15 },
      { key: 'nf', label: 'Forward Emission (nf)', unit: '', defaultValue: 1.0, min: 0.5, max: 5, step: 0.05 },
      { key: 'nr', label: 'Reverse Emission (nr)', unit: '', defaultValue: 1.0, min: 0.5, max: 5, step: 0.05 },
      { key: 'vtV', label: 'Thermal Voltage (Vt)', unit: 'V', defaultValue: 0.02585, min: 0.005, max: 0.1, step: 0.0005 },
      { key: 'rcOhms', label: 'Collector Resistance (Rc)', unit: 'Ω', defaultValue: 1.0, min: 0, max: 500, step: 0.5 },
      { key: 'rbOhms', label: 'Base Resistance (Rb)', unit: 'Ω', defaultValue: 10.0, min: 0, max: 5000, step: 1 },
      { key: 'reOhms', label: 'Emitter Resistance (Re)', unit: 'Ω', defaultValue: 0.5, min: 0, max: 500, step: 0.5 },
      { key: 'gLeakS', label: 'Junction Leakage (G_leak)', unit: 'S', defaultValue: 0, min: 0, max: 1e-3, step: 1e-10 },
      { key: 'gMin', label: 'G_min Conditioning', unit: 'S', defaultValue: 1e-12, min: 1e-15, max: 1e-6, step: 1e-12 },
    ],
    ratings: { maxPowerW: 0.625, maxCurrentA: 0.8 },
    electrical: {
      fidelityClass: 'nonlinear_electrical',
      supportedAnalyses: { dc: true, transient: true, ac: false, spice: true },
      primitiveKind: 'pnp_bjt',
      limitations: [
        'Generic complementary Ebers-Moll model; omits Early voltage V_AF, high-injection roll-off, junction capacitances, and thermal self-heating.',
      ],
    },
  },
  {
    id: 'core.nmos',
    packId: SEMICONDUCTORS_M2_PACK_ID,
    category: 'Semiconductors',
    identity: {
      productName: 'N-Channel MOSFET',
      modelNumber: 'Generic NMOS (Shichman-Hodges L1)',
      datasheetRefs: [
        'Level-1 Shichman-Hodges square-law MOSFET with internal Source-tied Body terminal and intrinsic Drain-Body PN diode',
      ],
      schematicRefs: [],
      verificationStatus: 'generic_ideal',
    },
    footprint: {
      width: 3,
      height: 2,
      pins: [
        { id: 'gate', name: 'Gate (G)', x: 0, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'drain', name: 'Drain (D)', x: 1, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'source', name: 'Source (S, Body Tied)', x: 2, y: 0, breadboardSnap: true, direction: 'bidirectional' },
      ],
    },
    visual: { rendererId: 'nmos' },
    parameters: [
      { key: 'vthV', label: 'Threshold Voltage (Vth)', unit: 'V', defaultValue: 2.0, min: 0.2, max: 20, step: 0.1 },
      { key: 'kpAPerV2', label: 'Transconductance (K)', unit: 'A/V²', defaultValue: 0.5, min: 1e-5, max: 200, step: 0.05 },
      { key: 'lambdaPerV', label: 'Channel Modulation (λ)', unit: '1/V', defaultValue: 0.02, min: 0, max: 1, step: 0.005 },
      { key: 'rdOhms', label: 'Drain Resistance (Rd)', unit: 'Ω', defaultValue: 0.05, min: 0, max: 100, step: 0.01 },
      { key: 'rsOhms', label: 'Source Resistance (Rs)', unit: 'Ω', defaultValue: 0.05, min: 0, max: 100, step: 0.01 },
      { key: 'gGateLeakS', label: 'Gate Leakage (G_gate)', unit: 'S', defaultValue: 1e-12, min: 0, max: 1e-3, step: 1e-12 },
      { key: 'bdBvV', label: 'Body Diode Bv', unit: 'V', defaultValue: 60, min: 5, max: 1200, step: 5 },
      { key: 'bdIsA', label: 'Body Diode Is', unit: 'A', defaultValue: 1e-12, min: 1e-24, max: 1e-4, step: 1e-12 },
    ],
    ratings: { maxVoltageV: 60 },
    electrical: {
      fidelityClass: 'nonlinear_electrical',
      supportedAnalyses: { dc: true, transient: true, ac: false, spice: true },
      primitiveKind: 'nmos',
      limitations: [
        'Level-1 Shichman-Hodges square-law model with internal Source-tied Body; omits subthreshold conduction, velocity saturation, Cgs/Cgd Miller capacitances, switching gate charge Qg, and thermal derating.',
      ],
    },
  },
  {
    id: 'core.pmos',
    packId: SEMICONDUCTORS_M2_PACK_ID,
    category: 'Semiconductors',
    identity: {
      productName: 'P-Channel MOSFET',
      modelNumber: 'Generic PMOS (Shichman-Hodges L1)',
      datasheetRefs: [
        'Complementary Level-1 Shichman-Hodges PMOS with internal Source-tied Body terminal and intrinsic Drain-Body PN diode',
      ],
      schematicRefs: [],
      verificationStatus: 'generic_ideal',
    },
    footprint: {
      width: 3,
      height: 2,
      pins: [
        { id: 'gate', name: 'Gate (G)', x: 0, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'drain', name: 'Drain (D)', x: 1, y: 0, breadboardSnap: true, direction: 'bidirectional' },
        { id: 'source', name: 'Source (S, Body Tied)', x: 2, y: 0, breadboardSnap: true, direction: 'bidirectional' },
      ],
    },
    visual: { rendererId: 'pmos' },
    parameters: [
      { key: 'vthV', label: 'Threshold Magnitude (|Vth|)', unit: 'V', defaultValue: 2.0, min: 0.2, max: 20, step: 0.1 },
      { key: 'kpAPerV2', label: 'Transconductance (K)', unit: 'A/V²', defaultValue: 0.5, min: 1e-5, max: 200, step: 0.05 },
      { key: 'lambdaPerV', label: 'Channel Modulation (λ)', unit: '1/V', defaultValue: 0.02, min: 0, max: 1, step: 0.005 },
      { key: 'rdOhms', label: 'Drain Resistance (Rd)', unit: 'Ω', defaultValue: 0.05, min: 0, max: 100, step: 0.01 },
      { key: 'rsOhms', label: 'Source Resistance (Rs)', unit: 'Ω', defaultValue: 0.05, min: 0, max: 100, step: 0.01 },
      { key: 'gGateLeakS', label: 'Gate Leakage (G_gate)', unit: 'S', defaultValue: 1e-12, min: 0, max: 1e-3, step: 1e-12 },
      { key: 'bdBvV', label: 'Body Diode Bv', unit: 'V', defaultValue: 60, min: 5, max: 1200, step: 5 },
      { key: 'bdIsA', label: 'Body Diode Is', unit: 'A', defaultValue: 1e-12, min: 1e-24, max: 1e-4, step: 1e-12 },
    ],
    ratings: { maxVoltageV: 60 },
    electrical: {
      fidelityClass: 'nonlinear_electrical',
      supportedAnalyses: { dc: true, transient: true, ac: false, spice: true },
      primitiveKind: 'pmos',
      limitations: [
        'Complementary Level-1 Shichman-Hodges model with internal Source-tied Body; omits subthreshold conduction, Miller Cgd/Cgs gate capacitances, and thermal self-heating.',
      ],
    },
  },
];
