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
];
