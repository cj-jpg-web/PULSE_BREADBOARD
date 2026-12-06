pub mod bjt;
pub mod diode;
pub mod graph;
pub mod inductor;
pub mod linalg;
pub mod mna;
pub mod mosfet;
pub mod multimeter;
pub mod transient;
pub mod types;

pub use bjt::{
    classify_bjt_region, evaluate_bjt, limit_bjt_voltages, BjtEvaluation, BjtModelParams,
    BjtOperatingRegion, BjtPolarity,
};
pub use diode::{
    classify_diode_region, evaluate_junction, limit_junction_voltage, DiodeEvaluation,
    DiodeModelParams, DiodeOperatingRegion,
};
pub use inductor::InductorState;
pub use mosfet::{
    evaluate_mosfet_channel, limit_mosfet_vgs, MosfetChannelEval, MosfetModelParams,
    MosfetOperatingRegion, MosfetPolarity,
};
pub use graph::{
    breadboard_internal_group, breadboard_internal_group_for_profile, compile_graph,
    BreadboardKind, BreadboardProfile, CircuitGraph, CompilationMode, CompiledCircuit, Component,
    ComponentKind, DiodeDeviceKind, RailSegmentation, TerminalRef, Wire, WireKind,
};
pub use linalg::{max_residual, solve_linear_system, LinearSolveError};
pub use mna::{
    solve_dc, verify_kcl_kvl, ComponentOperatingState, DcSolution, KclKvlReport, SolverConfig,
};
pub use multimeter::{measure_impedance, ImpedanceMeasurementResult, MultimeterConfig};
pub use transient::{
    run_transient, BatchStepOutcome, CapacitorState, IntegrationMethod, ParameterUpdate,
    ParameterUpdateOutcome, SessionSnapshot, StateReconciliationReport, TransientConfig,
    TransientResult, TransientSample, TransientSession,
};
pub use types::{
    engine_status, validate_project_envelope, Diagnostic, DiagnosticCode, DiagnosticSeverity,
    EngineStatus, EnvelopeValidationResult, MeasurementMode, ModelFidelity, ProjectEnvelope,
    VerificationStatus, ENGINE_NAME, ENGINE_STAGE, ENGINE_VERSION, PROJECT_SCHEMA_VERSION,
    RESPONSE_SCHEMA_VERSION,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_status_reports_m2_2_bjt_mosfet() {
        let status = engine_status();
        assert_eq!(status.engine_name, "pulse-circuit-core");
        assert_eq!(status.stage, "m2.2-bjt-mosfet");
        assert_eq!(status.schema_version, PROJECT_SCHEMA_VERSION);
        assert!(status.mna_solver_ready);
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

        let diag_json =
            serde_json::to_string(&DiagnosticCode::InconsistentVoltageConstraint).unwrap();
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
        assert!(
            res.ok,
            "Expected valid envelope, got errors: {:?}",
            res.errors
        );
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
