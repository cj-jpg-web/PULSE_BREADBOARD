use wasm_bindgen::prelude::*;

/// Returns JSON-serialized engine capabilities and scaffold status for the Web Worker.
#[wasm_bindgen]
pub fn engine_info_json() -> String {
    let status = circuit_core::engine_status();
    serde_json::to_string(&status).unwrap_or_else(|e| {
        format!(
            "{{\"error\":\"Failed to serialize engine status: {}\"}}",
            e
        )
    })
}

/// Validates a project JSON envelope using circuit-core and returns JSON validation output.
#[wasm_bindgen]
pub fn validate_project_envelope_json(input: &str) -> String {
    let result = circuit_core::validate_project_envelope(input);
    serde_json::to_string(&result).unwrap_or_else(|e| {
        format!(
            "{{\"ok\":false,\"errors\":[\"Serialization error: {}\"]}}",
            e
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasm_exports_return_valid_json() {
        let info_str = engine_info_json();
        let info: serde_json::Value = serde_json::from_str(&info_str).unwrap();
        assert_eq!(info["engineName"], "pulse-circuit-core");
        assert_eq!(info["stage"], "m1.2-solver-core");
        assert_eq!(info["mnaSolverReady"], true);
        assert_eq!(info["schemaVersion"], 1);

        let val_str = validate_project_envelope_json(
            r#"{"schemaVersion":1,"id":"a","name":"b","components":[],"connections":[],"simulationSettings":{}}"#,
        );
        let val: serde_json::Value = serde_json::from_str(&val_str).unwrap();
        assert_eq!(val["ok"], true);
    }
}
