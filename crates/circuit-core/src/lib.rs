use serde::{Deserialize, Serialize};

pub const PROJECT_SCHEMA_VERSION: u32 = 1;
pub const ENGINE_NAME: &str = "pulse-circuit-core";
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const ENGINE_STAGE: &str = "m1.1-scaffold";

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

/// Minimal versioned project envelope validated by M1.1 before full graph ingestion in M1.2.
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

/// Returns static metadata about the Rust simulation core for the M1.1 Web Worker handshake.
pub fn engine_status() -> EngineStatus {
    EngineStatus {
        engine_name: ENGINE_NAME.to_string(),
        engine_version: ENGINE_VERSION.to_string(),
        stage: ENGINE_STAGE.to_string(),
        schema_version: PROJECT_SCHEMA_VERSION,
        mna_solver_ready: false,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_status_reports_m1_1_scaffold() {
        let status = engine_status();
        assert_eq!(status.engine_name, "pulse-circuit-core");
        assert_eq!(status.stage, "m1.1-scaffold");
        assert_eq!(status.schema_version, PROJECT_SCHEMA_VERSION);
        assert!(!status.mna_solver_ready);
        assert_eq!(status.supported_measurement_modes.len(), 4);
    }

    #[test]
    fn fidelity_verification_and_diagnostics_roundtrip_json() {
        let fid_json = serde_json::to_string(&ModelFidelity::SimplifiedBehavioral).unwrap();
        assert_eq!(fid_json, "\"simplified_behavioral\"");
        let parsed_fid: ModelFidelity = serde_json::from_str(&fid_json).unwrap();
        assert_eq!(parsed_fid, ModelFidelity::SimplifiedBehavioral);

        let ver_json = serde_json::to_string(&VerificationStatus::LegacyUnverified).unwrap();
        assert_eq!(ver_json, "\"legacy_unverified\"");
        let parsed_ver: VerificationStatus = serde_json::from_str(&ver_json).unwrap();
        assert_eq!(parsed_ver, VerificationStatus::LegacyUnverified);

        let diag_json = serde_json::to_string(&DiagnosticCode::InconsistentVoltageConstraint).unwrap();
        assert_eq!(diag_json, "\"inconsistent_voltage_constraint\"");
        let parsed_diag: DiagnosticCode = serde_json::from_str(&diag_json).unwrap();
        assert_eq!(parsed_diag, DiagnosticCode::InconsistentVoltageConstraint);
    }

    #[test]
    fn validates_valid_v1_project_envelope() {
        let valid = r#"{
            "schemaVersion": 1,
            "id": "proj-led-01",
            "name": "LED Demo",
            "components": [],
            "connections": [],
            "simulationSettings": { "timestepUs": 100 },
            "firmware": { "target": "atmega328p" }
        }"#;
        let res = validate_project_envelope(valid);
        assert!(res.ok, "Expected valid envelope, got errors: {:?}", res.errors);
        assert_eq!(res.schema_version, Some(1));
        assert!(res.errors.is_empty());
    }

    #[test]
    fn rejects_missing_or_unsupported_schema_version() {
        let missing = r#"{
            "id": "proj-1",
            "name": "No Version",
            "components": [],
            "connections": [],
            "simulationSettings": {}
        }"#;
        let res_missing = validate_project_envelope(missing);
        assert!(!res_missing.ok);
        assert_eq!(res_missing.schema_version, None);
        assert!(res_missing.errors[0].contains("Missing"));

        let future = r#"{
            "schemaVersion": 99,
            "id": "proj-2",
            "name": "Future Version",
            "components": [],
            "connections": [],
            "simulationSettings": {}
        }"#;
        let res_future = validate_project_envelope(future);
        assert!(!res_future.ok);
        assert_eq!(res_future.schema_version, Some(99));
        assert!(res_future.errors[0].contains("Unsupported schemaVersion 99"));
    }
}
