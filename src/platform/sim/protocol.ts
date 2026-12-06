import type { DiagnosticCode, EngineStatus } from '../schema/types';

export type IntegrationMethod = 'backward_euler' | 'trapezoidal';

export type RailSegmentationInput =
  | { kind: 'continuous' }
  | { kind: 'center_split'; split_after_col: number }
  | { kind: 'segments'; ranges: [number, number][] };

export interface BreadboardProfileInput {
  columns: number;
  railSegmentation: RailSegmentationInput;
  railOverrides?: Record<string, RailSegmentationInput>;
  customGroups?: string[][];
}

export type DiodeOperatingRegion =
  | 'cutoff'
  | 'forward_conduction'
  | 'reverse_breakdown'
  | 'clamping_positive'
  | 'clamping_negative';

export interface DiodeModelParamsInput {
  isA: number;
  n: number;
  vtV: number;
  rsOhms: number;
  gMin: number;
  gLeakS?: number;
  bvV?: number | null;
  ibvA?: number;
  nbv?: number;
  bidirectional?: boolean;
}

export type BjtPolarity = 'npn' | 'pnp';
export type BjtOperatingRegion = 'cutoff' | 'forward_active' | 'reverse_active' | 'saturation';

export interface BjtModelParamsInput {
  polarity: BjtPolarity;
  isA: number;
  betaF: number;
  betaR: number;
  nf?: number;
  nr?: number;
  vtV?: number;
  rcOhms?: number;
  rbOhms?: number;
  reOhms?: number;
  gLeakS?: number;
  gMin?: number;
}

export type MosfetPolarity = 'nmos' | 'pmos';
export type MosfetOperatingRegion = 'cutoff' | 'triode' | 'saturation';

export interface MosfetModelParamsInput {
  polarity: MosfetPolarity;
  vthV: number;
  kpAPerV2: number;
  lambdaPerV?: number;
  gammaVSqrt?: number;
  phiV?: number;
  rdOhms?: number;
  rsOhms?: number;
  gGateLeakS?: number;
  gMin?: number;
  bodyTiedToSource?: boolean;
  bodyDiode?: DiodeModelParamsInput;
}

export type ComponentKindInput =
  | { type: 'ground' }
  | { type: 'breadboard'; kind: 'bb400' | 'bb830'; profile?: BreadboardProfileInput }
  | { type: 'resistor'; resistance_ohms: number }
  | {
      type: 'potentiometer';
      total_resistance_ohms: number;
      wiper_position: number;
      end_resistance_ohms: number;
    }
  | {
      type: 'voltage_source';
      voltage_v: number;
      internal_resistance_ohms: number | null;
    }
  | { type: 'current_source'; current_a: number }
  | { type: 'capacitor'; capacitance_f: number; initial_voltage_v: number }
  | { type: 'spst_switch'; closed: boolean; r_on_ohms: number }
  | { type: 'push_button'; pressed: boolean; r_on_ohms: number }
  | { type: 'diode'; params: DiodeModelParamsInput }
  | { type: 'led'; params: DiodeModelParamsInput }
  | { type: 'zener_diode'; params: DiodeModelParamsInput }
  | { type: 'tvs_diode'; params: DiodeModelParamsInput }
  | { type: 'bjt'; params: BjtModelParamsInput }
  | { type: 'mosfet'; params: MosfetModelParamsInput };

export interface CircuitComponentInput {
  id: string;
  kind: ComponentKindInput;
}

export type WireKindInput =
  | { kind: 'ideal' }
  | { kind: 'resistive'; resistance_ohms: number }
  | { kind: 'current_probe' };

export interface CircuitWireInput {
  id: string;
  from: { componentId: string; pinId: string };
  to: { componentId: string; pinId: string };
  kind: WireKindInput;
}

export interface CircuitGraphInput {
  components: CircuitComponentInput[];
  wires: CircuitWireInput[];
}

export interface SolverConfigInput {
  maxNewtonIterations?: number;
  absTol?: number;
  relTol?: number;
  residualTol?: number;
}

export type ParameterUpdateInput =
  | { kind: 'resistance'; resistance_ohms: number }
  | { kind: 'potentiometer_wiper'; wiper_position: number }
  | { kind: 'switch_closed'; closed: boolean }
  | { kind: 'push_button_pressed'; pressed: boolean }
  | { kind: 'voltage_source'; voltage_v: number }
  | { kind: 'current_source'; current_a: number }
  | { kind: 'capacitor_capacitance'; capacitance_f: number }
  | { kind: 'capacitor_initial_voltage'; initial_voltage_v: number }
  | { kind: 'diode_params'; params: DiodeModelParamsInput }
  | { kind: 'bjt_params'; params: BjtModelParamsInput }
  | { kind: 'mosfet_params'; params: MosfetModelParamsInput };

export interface SolverDiagnostic {
  code: DiagnosticCode;
  severity: 'info' | 'warning' | 'error';
  message: string;
  componentId: string | null;
  nodeId: number | null;
}

export type ComponentOperatingStateData =
  | { kind: 'resistor'; voltage_drop_v: number; current_a: number; power_w: number }
  | { kind: 'potentiometer'; current_aw_a: number; current_wb_a: number; power_w: number }
  | { kind: 'capacitor'; voltage_v: number; current_a: number; energy_j: number }
  | {
      kind: 'diode';
      voltage_v: number;
      junction_voltage_v: number;
      current_a: number;
      conducting: boolean;
      region?: DiodeOperatingRegion;
      power_w: number;
    }
  | {
      kind: 'led';
      voltage_v: number;
      junction_voltage_v: number;
      current_a: number;
      conducting: boolean;
      region?: DiodeOperatingRegion;
      power_w: number;
    }
  | {
      kind: 'zener_diode';
      voltage_v: number;
      junction_voltage_v: number;
      current_a: number;
      conducting: boolean;
      region: DiodeOperatingRegion;
      power_w: number;
    }
  | {
      kind: 'tvs_diode';
      voltage_v: number;
      junction_voltage_v: number;
      current_a: number;
      conducting: boolean;
      clamping: boolean;
      region: DiodeOperatingRegion;
      power_w: number;
    }
  | {
      kind: 'bjt';
      polarity: BjtPolarity;
      vbe_v: number;
      vbc_v: number;
      vce_v: number;
      ic_a: number;
      ib_a: number;
      ie_a: number;
      region: BjtOperatingRegion;
      power_w: number;
    }
  | {
      kind: 'mosfet';
      polarity: MosfetPolarity;
      vgs_v: number;
      vds_v: number;
      vbs_v: number;
      id_a: number;
      ig_a: number;
      is_a: number;
      ib_a: number;
      body_diode_current_a: number;
      gm_s: number;
      gds_s: number;
      region: MosfetOperatingRegion;
      power_w: number;
    }
  | { kind: 'switch'; closed: boolean; current_a: number }
  | { kind: 'push_button'; pressed: boolean; current_a: number }
  | { kind: 'voltage_source'; voltage_v: number; delivered_current_a: number; power_w: number }
  | { kind: 'current_source'; current_a: number; voltage_drop_v: number };

export interface DcSolutionData {
  converged: boolean;
  newtonIterations: number;
  maxResidual: number;
  nodeVoltages: Record<string, number>;
  terminalVoltages: Record<string, number>;
  branchCurrents: Record<string, number>;
  wireCurrents: Record<string, number>;
  componentStates: Record<string, ComponentOperatingStateData>;
  diodeJunctionVoltages: Record<string, number>;
  diagnostics: SolverDiagnostic[];
}

export interface TransientSampleData {
  timeS: number;
  nodeVoltages: Record<string, number>;
  terminalVoltages: Record<string, number>;
  branchCurrents: Record<string, number>;
  wireCurrents: Record<string, number>;
  capacitorVoltages: Record<string, number>;
  componentStates: Record<string, ComponentOperatingStateData>;
  newtonIterations: number;
  maxResidual: number;
}

export interface StateReconciliationReport {
  preservedCapacitors: string[];
  reinitializedCapacitors: string[];
  removedCapacitors: string[];
  topologyChanged: boolean;
  notes: string[];
}

export interface ParameterUpdateOutcome {
  sample: TransientSampleData;
  reconciliation: StateReconciliationReport;
  diagnostics: SolverDiagnostic[];
}

export interface BatchStepOutcome {
  stepsExecuted: number;
  latestSample: TransientSampleData;
  waveformSamples: TransientSampleData[];
  diagnostics: SolverDiagnostic[];
  computeMs?: number;
}

export interface SessionSnapshot {
  valid: boolean;
  timeS: number;
  method: IntegrationMethod;
  capacitorStates: Record<string, { voltageV: number; currentA: number }>;
  latestSample: TransientSampleData | null;
  diagnostics: SolverDiagnostic[];
}

export interface StartSessionOptions {
  graph: CircuitGraphInput;
  method: IntegrationMethod;
  dtS: number;
  stepsPerBatch?: number;
  maxWaveformSamples?: number;
  tickDelayMs?: number;
  autoRun?: boolean;
  solverConfig?: SolverConfigInput;
}

export interface TerminalRefInput {
  componentId: string;
  pinId: string;
}

export interface MultimeterConfigInput {
  testVoltageV?: number;
  continuityThresholdOhms?: number;
  circuitEnergized?: boolean;
}

export interface ImpedanceMeasurementData {
  valid: boolean;
  mode: 'resistance_isolated' | 'continuity_deenergized' | 'voltage' | 'current_series';
  resistanceOhms: number | null;
  continuity: boolean | null;
  isOpenCircuit: boolean;
  isShortCircuit: boolean;
  containsNonlinear: boolean;
  testVoltageV: number;
  testCurrentA: number | null;
  rejectionReason: string | null;
  note: string | null;
  diagnostics: SolverDiagnostic[];
}

export type WorkerCommandType =
  | 'INIT'
  | 'VALIDATE_PROJECT'
  | 'SOLVE_DC'
  | 'MEASURE_IMPEDANCE'
  | 'START'
  | 'PAUSE'
  | 'RESUME'
  | 'STEP'
  | 'RESET'
  | 'UPDATE_PARAMETER'
  | 'RUN_BATCH'
  | 'STOP'
  | 'INSPECT_STATE';

export type WorkerRequest =
  | { requestId: number; type: 'INIT' }
  | { requestId: number; type: 'VALIDATE_PROJECT'; payload: string }
  | {
      requestId: number;
      type: 'SOLVE_DC';
      graph: CircuitGraphInput;
      solverConfig?: SolverConfigInput;
    }
  | {
      requestId: number;
      type: 'MEASURE_IMPEDANCE';
      graph: CircuitGraphInput;
      probePos: TerminalRefInput;
      probeNeg: TerminalRefInput;
      mode: 'resistance_isolated' | 'continuity_deenergized';
      config?: MultimeterConfigInput;
    }
  | { requestId: number; type: 'START'; options: StartSessionOptions }
  | { requestId: number; type: 'PAUSE' }
  | { requestId: number; type: 'RESUME' }
  | { requestId: number; type: 'STEP'; dtS?: number }
  | { requestId: number; type: 'RESET' }
  | {
      requestId: number;
      type: 'UPDATE_PARAMETER';
      componentId: string;
      update: ParameterUpdateInput;
    }
  | {
      requestId: number;
      type: 'RUN_BATCH';
      steps: number;
      dtS?: number;
      maxWaveformSamples?: number;
    }
  | { requestId: number; type: 'STOP' }
  | { requestId: number; type: 'INSPECT_STATE' };

export interface WorkerCommandResponse<T = unknown> {
  kind: 'RESPONSE';
  requestId: number;
  commandType: WorkerCommandType;
  sessionEpoch: number;
  ok: boolean;
  data?: T;
  error?: string;
  diagnostics?: SolverDiagnostic[];
}

export interface TelemetryBatchEvent {
  kind: 'TELEMETRY_BATCH';
  sessionEpoch: number;
  simTimeS: number;
  stepsExecuted: number;
  latestSample: TransientSampleData;
  waveformSamples: TransientSampleData[];
  batchComputeMs: number;
  diagnostics: SolverDiagnostic[];
}

export type WorkerOutboundMessage = WorkerCommandResponse | TelemetryBatchEvent;

export interface WasmEnvelope<T> {
  responseSchemaVersion: number;
  ok: boolean;
  data: T | null;
  error: string | null;
  diagnostics: SolverDiagnostic[];
}

export type InitData = EngineStatus;
