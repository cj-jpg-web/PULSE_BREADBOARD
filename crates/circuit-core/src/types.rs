use serde::{Deserialize, Serialize};

pub const PROJECT_SCHEMA_VERSION: u32 = 1;
pub const RESPONSE_SCHEMA_VERSION: u32 = 1;
pub const ENGINE_NAME: &str = "pulse-circuit-core";
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const ENGINE_STAGE: &str = "m2.1-advanced-diodes";

/// Explicit fidelity classification required for every component electrical model.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelFidelity {
    Ideal,
    SimplifiedBehavioral,
    NonlinearElectrical,
    DatasheetDerived,
    ManufacturerSpice,
    Unsupported,
}

/// Hardware verification provenance for component definitions and specialized packs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VerificationStatus {
    VerifiedDatasheet,
    VerifiedBench,
    GenericIdeal,
    LegacyUnverified,
}

/// Numerical and electrical topology diagnostic codes (never silently swallowed).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticCode {
    FloatingNode,
    DisconnectedComponent,
    OpenBranch,
    InconsistentVoltageConstraint,
    DirectShortCircuit,
    SingularMatrix,
    NonConvergence,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticSeverity {
    Info,
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub code: DiagnosticCode,
    pub severity: DiagnosticSeverity,
    pub message: String,
    pub component_id: Option<String>,
    pub node_id: Option<usize>,
}

/// Physically valid virtual multimeter / instrument measurement modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MeasurementMode {
    Voltage,
    CurrentSeries,
    ResistanceIsolated,
    ContinuityDeenergized,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub engine_name: String,
    pub engine_version: String,
    pub stage: String,
    pub schema_version: u32,
    pub mna_solver_ready: bool,
    pub supported_measurement_modes: Vec<MeasurementMode>,
}

/// Minimal versioned project envelope validated before full graph ingestion.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectEnvelope {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub components: Vec<serde_json::Value>,
    pub connections: Vec<serde_json::Value>,
    pub simulation_settings: serde_json::Value,
    #[serde(default)]
    pub firmware: Option<serde_json::Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvelopeValidationResult {
    pub ok: bool,
    pub schema_version: Option<u32>,
    pub errors: Vec<String>,
}

/// Returns static metadata about the Rust simulation core.
pub fn engine_status() -> EngineStatus {
    EngineStatus {
        engine_name: ENGINE_NAME.to_string(),
        engine_version: ENGINE_VERSION.to_string(),
        stage: ENGINE_STAGE.to_string(),
        schema_version: PROJECT_SCHEMA_VERSION,
        mna_solver_ready: true,
        supported_measurement_modes: vec![
            MeasurementMode::Voltage,
            MeasurementMode::CurrentSeries,
            MeasurementMode::ResistanceIsolated,
            MeasurementMode::ContinuityDeenergized,
        ],
    }
}

/// Validates a serialized circuit project JSON string against the versioned v1 envelope.
pub fn validate_project_envelope(json_str: &str) -> EnvelopeValidationResult {
    let parsed: serde_json::Value = match serde_json::from_str(json_str) {
        Ok(v) => v,
        Err(err) => {
            return EnvelopeValidationResult {
                ok: false,
                schema_version: None,
                errors: vec![format!("Invalid JSON payload: {err}")],
            };
        }
    };

    let raw_version = parsed
        .get("schemaVersion")
        .and_then(|v| v.as_u64())
        .map(|v| v as u32);

    if raw_version != Some(PROJECT_SCHEMA_VERSION) {
        let detail = match raw_version {
            Some(found) => format!(
                "Unsupported schemaVersion {found}; expected {PROJECT_SCHEMA_VERSION}."
            ),
            None => format!(
                "Missing or non-integer schemaVersion; expected {PROJECT_SCHEMA_VERSION}."
            ),
        };
        return EnvelopeValidationResult {
            ok: false,
            schema_version: raw_version,
            errors: vec![detail],
        };
    }

    match serde_json::from_value::<ProjectEnvelope>(parsed) {
        Ok(env) => {
            let mut errors = Vec::new();
            if env.id.trim().is_empty() {
                errors.push("Project 'id' must be a non-empty string.".to_string());
            }
            if env.name.trim().is_empty() {
                errors.push("Project 'name' must be a non-empty string.".to_string());
            }
            if !env.simulation_settings.is_object() {
                errors.push("Project 'simulationSettings' must be an object.".to_string());
            }
            EnvelopeValidationResult {
                ok: errors.is_empty(),
                schema_version: Some(env.schema_version),
                errors,
            }
        }
        Err(err) => EnvelopeValidationResult {
            ok: false,
            schema_version: raw_version,
            errors: vec![format!("Invalid project v1 structure: {err}")],
        },
    }
}
