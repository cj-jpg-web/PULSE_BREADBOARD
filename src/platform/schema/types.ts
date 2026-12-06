export const PROJECT_SCHEMA_VERSION = 1 as const;

export type ModelFidelity =
  | 'ideal'
  | 'simplified_behavioral'
  | 'nonlinear_electrical'
  | 'datasheet_derived'
  | 'manufacturer_spice'
  | 'unsupported';

export type VerificationStatus =
  | 'verified_datasheet'
  | 'verified_bench'
  | 'generic_ideal'
  | 'legacy_unverified';

export type DiagnosticCode =
  | 'floating_node'
  | 'disconnected_component'
  | 'open_branch'
  | 'inconsistent_voltage_constraint'
  | 'direct_short_circuit'
  | 'singular_matrix'
  | 'non_convergence';

export type MeasurementMode =
  | 'voltage'
  | 'current_series'
  | 'resistance_isolated'
  | 'continuity_deenergized';

export interface EngineStatus {
  engineName: string;
  engineVersion: string;
  stage: string;
  schemaVersion: number;
  mnaSolverReady: boolean;
  supportedMeasurementModes: MeasurementMode[];
}

export interface ComponentPinDefinition {
  id: string;
  name: string;
  x: number;
  y: number;
  breadboardSnap: boolean;
  direction?: 'bidirectional' | 'input' | 'output' | 'power' | 'ground';
}

export interface ComponentParameterSpec {
  key: string;
  label: string;
  unit: string;
  defaultValue: number | string | boolean;
  valueType?: 'number' | 'string' | 'boolean' | 'select';
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string; label: string }[];
}

export interface ComponentRatings {
  maxVoltageV?: number;
  maxCurrentA?: number;
  maxPowerW?: number;
  thermalRthCPerW?: number;
  thermalCthJPerC?: number;
  i2tMeltA2s?: number;
  reverseBreakdownV?: number;
}

export interface ComponentElectricalDescriptor {
  fidelityClass: ModelFidelity;
  supportedAnalyses: {
    dc: boolean;
    transient: boolean;
    ac: boolean;
    spice: boolean;
  };
  primitiveKind: string;
  spiceModelRef?: string;
  unsupportedSpiceReason?: string;
  limitations: string[];
}

export interface ComponentIdentityMetadata {
  manufacturer?: string;
  productName: string;
  modelNumber?: string;
  revision?: string;
  datasheetRefs: string[];
  schematicRefs: string[];
  bomInfo?: string;
  verificationStatus: VerificationStatus;
}

export interface ComponentDefinition {
  id: string;
  packId: string;
  category: string;
  identity: ComponentIdentityMetadata;
  footprint: {
    width: number;
    height: number;
    pins: ComponentPinDefinition[];
  };
  visual: {
    rendererId: string;
  };
  parameters: ComponentParameterSpec[];
  ratings?: ComponentRatings;
  electrical: ComponentElectricalDescriptor;
  firmwareAdapter?: {
    targetFamily: string;
    emulationMode: 'real_isa' | 'behavioral';
  };
}

export interface BreadboardPinMount {
  boardInstanceId: string;
  holeId: string;
}

export interface BreadboardRailSegmentation {
  kind: 'continuous' | 'center_split' | 'segments';
  split_after_col?: number;
  ranges?: [number, number][];
}

export interface BreadboardProfileSpec {
  columns: number;
  railSegmentation: BreadboardRailSegmentation;
  railOverrides?: Record<string, BreadboardRailSegmentation>;
  customGroups?: string[][];
}

export interface PlacedComponentV1 {
  instanceId: string;
  definitionId: string;
  label?: string;
  x: number;
  y: number;
  rotationDeg: 0 | 90 | 180 | 270;
  parameters: Record<string, number | string | boolean>;
  breadboardProfile?: BreadboardProfileSpec;
  pinMounts?: Record<string, BreadboardPinMount>;
  boardMount?: {
    boardInstanceId: string;
    anchorCol: number;
    anchorRow: string;
  };
}

export interface WireConnectionV1 {
  id: string;
  from: {
    componentInstanceId: string;
    pinId: string;
  };
  to: {
    componentInstanceId: string;
    pinId: string;
  };
  color: string;
  wireKind?: 'ideal' | 'resistive' | 'current_probe';
  resistanceOhms?: number;
  waypoints?: { x: number; y: number }[];
}

export interface SimulationSettingsV1 {
  mode: 'dc' | 'transient';
  timestepUs: number;
  stopTimeMs?: number;
  integrationMethod?: 'backward_euler' | 'trapezoidal';
}

export interface FirmwareMetadataV1 {
  targetBoard?: string;
  framework?: 'arduino_cpp' | 'esp_idf' | 'precompiled_binary' | 'behavioral';
  sourceFiles?: { path: string; content: string }[];
  compiledArtifactRef?: string;
}

export interface CircuitProjectV1 {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  id: string;
  name: string;
  description?: string;
  components: PlacedComponentV1[];
  connections: WireConnectionV1[];
  simulationSettings: SimulationSettingsV1;
  firmware?: FirmwareMetadataV1;
}

export type ProjectValidationResult =
  | { ok: true; project: CircuitProjectV1 }
  | { ok: false; errors: string[] };

/**
 * Validates a raw unknown object against the versioned CircuitProjectV1 envelope.
 * Rejects missing or unsupported schema versions explicitly so migrations can be added cleanly.
 */
export function validateProjectEnvelope(raw: unknown): ProjectValidationResult {
  const errors: string[] = [];

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['Project payload must be a JSON object.'] };
  }

  const obj = raw as Record<string, unknown>;
  const version = obj.schemaVersion;

  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return {
      ok: false,
      errors: [
        `Missing or non-integer schemaVersion; expected ${PROJECT_SCHEMA_VERSION}.`,
      ],
    };
  }

  if (version !== PROJECT_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [
        `Unsupported schemaVersion ${version}; expected ${PROJECT_SCHEMA_VERSION}.`,
      ],
    };
  }

  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) {
    errors.push("Project 'id' must be a non-empty string.");
  }

  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    errors.push("Project 'name' must be a non-empty string.");
  }

  if (!Array.isArray(obj.components)) {
    errors.push("Project 'components' must be an array.");
  }

  if (!Array.isArray(obj.connections)) {
    errors.push("Project 'connections' must be an array.");
  }

  const sim = obj.simulationSettings;
  if (typeof sim !== 'object' || sim === null || Array.isArray(sim)) {
    errors.push("Project 'simulationSettings' must be an object.");
  } else {
    const simObj = sim as Record<string, unknown>;
    if (simObj.mode !== 'dc' && simObj.mode !== 'transient') {
      errors.push("Project 'simulationSettings.mode' must be 'dc' or 'transient'.");
    }
    if (typeof simObj.timestepUs !== 'number' || simObj.timestepUs <= 0) {
      errors.push("Project 'simulationSettings.timestepUs' must be a positive number.");
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    project: obj as unknown as CircuitProjectV1,
  };
}
