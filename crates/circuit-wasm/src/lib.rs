use circuit_core::{
    engine_status, measure_impedance, solve_dc, validate_project_envelope, CircuitGraph,
    Diagnostic, DiagnosticCode, DiagnosticSeverity, IntegrationMethod, MeasurementMode,
    MultimeterConfig, ParameterUpdate, SolverConfig, TerminalRef, TransientSession,
    RESPONSE_SCHEMA_VERSION,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WasmEnvelope<T: Serialize> {
    response_schema_version: u32,
    ok: bool,
    data: Option<T>,
    error: Option<String>,
    diagnostics: Vec<Diagnostic>,
}

fn ok_envelope<T: Serialize>(data: T, diagnostics: Vec<Diagnostic>) -> String {
    let env = WasmEnvelope {
        response_schema_version: RESPONSE_SCHEMA_VERSION,
        ok: true,
        data: Some(data),
        error: None,
        diagnostics,
    };
    serde_json::to_string(&env).unwrap_or_else(|e| {
        format!(
            "{{\"responseSchemaVersion\":{RESPONSE_SCHEMA_VERSION},\"ok\":false,\"data\":null,\"error\":\"Serialization error: {e}\",\"diagnostics\":[]}}"
        )
    })
}

fn err_envelope(message: impl Into<String>, diagnostics: Vec<Diagnostic>) -> String {
    let env = WasmEnvelope::<()> {
        response_schema_version: RESPONSE_SCHEMA_VERSION,
        ok: false,
        data: None,
        error: Some(message.into()),
        diagnostics,
    };
    serde_json::to_string(&env).unwrap_or_else(|e| {
        format!(
            "{{\"responseSchemaVersion\":{RESPONSE_SCHEMA_VERSION},\"ok\":false,\"data\":null,\"error\":\"Serialization error: {e}\",\"diagnostics\":[]}}"
        )
    })
}

fn parse_solver_config(config_json: &str) -> Result<SolverConfig, String> {
    if config_json.trim().is_empty() {
        return Ok(SolverConfig::default());
    }
    serde_json::from_str::<SolverConfig>(config_json)
        .map_err(|e| format!("Invalid solver config JSON: {e}"))
}

fn parse_method(method: &str) -> Result<IntegrationMethod, String> {
    match method.trim() {
        "backward_euler" | "BackwardEuler" => Ok(IntegrationMethod::BackwardEuler),
        "trapezoidal" | "Trapezoidal" => Ok(IntegrationMethod::Trapezoidal),
        other => Err(format!(
            "Unsupported integration method '{other}'; expected 'backward_euler' or 'trapezoidal'."
        )),
    }
}

/// Returns JSON-serialized engine capabilities and scaffold status for the Web Worker.
#[wasm_bindgen]
pub fn engine_info_json() -> String {
    let status = engine_status();
    serde_json::to_string(&status).unwrap_or_else(|e| {
        format!("{{\"error\":\"Failed to serialize engine status: {e}\"}}")
    })
}

/// Validates a project JSON envelope using circuit-core and returns JSON validation output.
#[wasm_bindgen]
pub fn validate_project_envelope_json(input: &str) -> String {
    let result = validate_project_envelope(input);
    serde_json::to_string(&result).unwrap_or_else(|e| {
        format!("{{\"ok\":false,\"errors\":[\"Serialization error: {e}\"]}}")
    })
}

/// Solves DC operating point from serialized `CircuitGraph` and optional `SolverConfig` JSON.
/// Always wraps result in a versioned response envelope and never masks solver failures as ok.
#[wasm_bindgen]
pub fn solve_dc_json(graph_json: &str, config_json: &str) -> String {
    let graph: CircuitGraph = match serde_json::from_str(graph_json) {
        Ok(g) => g,
        Err(e) => return err_envelope(format!("Invalid circuit graph JSON: {e}"), Vec::new()),
    };
    let config = match parse_solver_config(config_json) {
        Ok(c) => c,
        Err(e) => return err_envelope(e, Vec::new()),
    };

    let sol = solve_dc(&graph, &config);
    let diags = sol.diagnostics.clone();
    if sol.converged {
        ok_envelope(sol, diags)
    } else {
        let msg = diags
            .iter()
            .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
            .map(|d| d.message.clone())
            .unwrap_or_else(|| "DC operating-point solve failed to converge.".to_string());
        err_envelope(msg, diags)
    }
}

/// Measures equivalent isolated resistance or de-energized continuity between two terminals
/// via simulated MNA test excitation with independent sources isolated.
#[wasm_bindgen]
pub fn measure_impedance_json(
    graph_json: &str,
    probe_pos_json: &str,
    probe_neg_json: &str,
    mode: &str,
    config_json: &str,
) -> String {
    let graph: CircuitGraph = match serde_json::from_str(graph_json) {
        Ok(g) => g,
        Err(e) => return err_envelope(format!("Invalid circuit graph JSON: {e}"), Vec::new()),
    };
    let probe_pos: TerminalRef = match serde_json::from_str(probe_pos_json) {
        Ok(t) => t,
        Err(e) => return err_envelope(format!("Invalid probePos JSON: {e}"), Vec::new()),
    };
    let probe_neg: TerminalRef = match serde_json::from_str(probe_neg_json) {
        Ok(t) => t,
        Err(e) => return err_envelope(format!("Invalid probeNeg JSON: {e}"), Vec::new()),
    };
    let parsed_mode = match mode.trim() {
        "resistance_isolated" => MeasurementMode::ResistanceIsolated,
        "continuity_deenergized" => MeasurementMode::ContinuityDeenergized,
        other => {
            return err_envelope(
                format!("Unsupported impedance mode '{other}'; expected 'resistance_isolated' or 'continuity_deenergized'."),
                Vec::new(),
            )
        }
    };
    let config: MultimeterConfig = if config_json.trim().is_empty() {
        MultimeterConfig::default()
    } else {
        match serde_json::from_str(config_json) {
            Ok(c) => c,
            Err(e) => {
                return err_envelope(format!("Invalid multimeter config JSON: {e}"), Vec::new())
            }
        }
    };

    let result = measure_impedance(&graph, &probe_pos, &probe_neg, parsed_mode, &config);
    let diags = result.diagnostics.clone();
    if result.valid {
        ok_envelope(result, diags)
    } else {
        let msg = result
            .rejection_reason
            .unwrap_or_else(|| "Impedance measurement rejected.".to_string());
        err_envelope(msg, diags)
    }
}

/// Stateful WebAssembly transient simulation session hosted inside the Worker thread.
#[wasm_bindgen]
pub struct WasmTransientSession {
    inner: Option<TransientSession>,
    init_error: Option<String>,
    init_diagnostics: Vec<Diagnostic>,
}

#[wasm_bindgen]
impl WasmTransientSession {
    #[wasm_bindgen(constructor)]
    pub fn new(graph_json: &str, method: &str, config_json: &str) -> WasmTransientSession {
        let graph: CircuitGraph = match serde_json::from_str(graph_json) {
            Ok(g) => g,
            Err(e) => {
                return WasmTransientSession {
                    inner: None,
                    init_error: Some(format!("Invalid circuit graph JSON: {e}")),
                    init_diagnostics: Vec::new(),
                };
            }
        };
        let parsed_method = match parse_method(method) {
            Ok(m) => m,
            Err(e) => {
                return WasmTransientSession {
                    inner: None,
                    init_error: Some(e),
                    init_diagnostics: Vec::new(),
                };
            }
        };
        let config = match parse_solver_config(config_json) {
            Ok(c) => c,
            Err(e) => {
                return WasmTransientSession {
                    inner: None,
                    init_error: Some(e),
                    init_diagnostics: Vec::new(),
                };
            }
        };

        let session = TransientSession::new(&graph, parsed_method, config);
        if session.is_valid() {
            let diags = session.init_diagnostics().to_vec();
            WasmTransientSession {
                inner: Some(session),
                init_error: None,
                init_diagnostics: diags,
            }
        } else {
            let diags = session.init_diagnostics().to_vec();
            let msg = diags
                .iter()
                .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
                .map(|d| d.message.clone())
                .unwrap_or_else(|| "Transient session initialization failed.".to_string());
            WasmTransientSession {
                inner: None,
                init_error: Some(msg),
                init_diagnostics: diags,
            }
        }
    }

    pub fn is_valid(&self) -> bool {
        self.inner.as_ref().is_some_and(|s| s.is_valid())
    }

    pub fn initial_state_json(&self) -> String {
        match (&self.inner, &self.init_error) {
            (Some(s), None) => match s.initial_sample() {
                Some(sample) => ok_envelope(sample, s.init_diagnostics().to_vec()),
                None => err_envelope(
                    "Initial sample missing from transient session.",
                    s.init_diagnostics().to_vec(),
                ),
            },
            (_, Some(err)) => err_envelope(err.clone(), self.init_diagnostics.clone()),
            _ => err_envelope(
                "Transient session is not initialized.",
                self.init_diagnostics.clone(),
            ),
        }
    }

    pub fn step_json(&mut self, dt_s: f64) -> String {
        let Some(session) = self.inner.as_mut() else {
            return err_envelope(
                self.init_error
                    .clone()
                    .unwrap_or_else(|| "Transient session is invalid.".to_string()),
                self.init_diagnostics.clone(),
            );
        };

        match session.step(dt_s) {
            Ok(sample) => ok_envelope(sample, session.init_diagnostics().to_vec()),
            Err(diags) => {
                let msg = diags
                    .iter()
                    .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
                    .map(|d| d.message.clone())
                    .unwrap_or_else(|| "Transient step failed.".to_string());
                err_envelope(msg, diags)
            }
        }
    }

    pub fn run_batch_json(
        &mut self,
        steps: usize,
        dt_s: f64,
        max_waveform_samples: usize,
    ) -> String {
        let Some(session) = self.inner.as_mut() else {
            return err_envelope(
                self.init_error
                    .clone()
                    .unwrap_or_else(|| "Transient session is invalid.".to_string()),
                self.init_diagnostics.clone(),
            );
        };

        match session.run_batch(steps, dt_s, max_waveform_samples) {
            Ok(outcome) => {
                let diags = outcome.diagnostics.clone();
                ok_envelope(outcome, diags)
            }
            Err(diags) => {
                let msg = diags
                    .iter()
                    .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
                    .map(|d| d.message.clone())
                    .unwrap_or_else(|| "Transient batch failed.".to_string());
                err_envelope(msg, diags)
            }
        }
    }

    pub fn update_parameter_json(&mut self, component_id: &str, update_json: &str) -> String {
        let Some(session) = self.inner.as_mut() else {
            return err_envelope(
                self.init_error
                    .clone()
                    .unwrap_or_else(|| "Transient session is invalid.".to_string()),
                self.init_diagnostics.clone(),
            );
        };

        let update: ParameterUpdate = match serde_json::from_str(update_json) {
            Ok(u) => u,
            Err(e) => {
                return err_envelope(
                    format!("Invalid parameter update JSON: {e}"),
                    vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!("Invalid parameter update JSON: {e}"),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }],
                );
            }
        };

        match session.update_parameter(component_id, update) {
            Ok(outcome) => {
                let diags = outcome.diagnostics.clone();
                ok_envelope(outcome, diags)
            }
            Err(diags) => {
                let msg = diags
                    .iter()
                    .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
                    .map(|d| d.message.clone())
                    .unwrap_or_else(|| "Parameter update failed.".to_string());
                err_envelope(msg, diags)
            }
        }
    }

    pub fn reconcile_graph_json(&mut self, graph_json: &str) -> String {
        let Some(session) = self.inner.as_mut() else {
            return err_envelope(
                self.init_error
                    .clone()
                    .unwrap_or_else(|| "Transient session is invalid.".to_string()),
                self.init_diagnostics.clone(),
            );
        };

        let next_graph: CircuitGraph = match serde_json::from_str(graph_json) {
            Ok(g) => g,
            Err(e) => return err_envelope(format!("Invalid circuit graph JSON: {e}"), Vec::new()),
        };

        match session.reconcile_graph(next_graph) {
            Ok(outcome) => {
                let diags = outcome.diagnostics.clone();
                ok_envelope(outcome, diags)
            }
            Err(diags) => {
                let msg = diags
                    .iter()
                    .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
                    .map(|d| d.message.clone())
                    .unwrap_or_else(|| "Graph reconciliation failed.".to_string());
                err_envelope(msg, diags)
            }
        }
    }

    pub fn reset_json(&mut self) -> String {
        let Some(session) = self.inner.as_mut() else {
            return err_envelope(
                self.init_error
                    .clone()
                    .unwrap_or_else(|| "Transient session is invalid.".to_string()),
                self.init_diagnostics.clone(),
            );
        };

        match session.reset() {
            Ok(sample) => ok_envelope(sample, session.init_diagnostics().to_vec()),
            Err(diags) => {
                let msg = diags
                    .iter()
                    .find(|d| matches!(d.severity, DiagnosticSeverity::Error))
                    .map(|d| d.message.clone())
                    .unwrap_or_else(|| "Session reset failed.".to_string());
                err_envelope(msg, diags)
            }
        }
    }

    pub fn inspect_state_json(&self) -> String {
        let Some(session) = self.inner.as_ref() else {
            return err_envelope(
                self.init_error
                    .clone()
                    .unwrap_or_else(|| "Transient session is invalid.".to_string()),
                self.init_diagnostics.clone(),
            );
        };

        let snap = session.inspect_state();
        let diags = snap.diagnostics.clone();
        ok_envelope(snap, diags)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RC_GRAPH_JSON: &str = r#"{
        "components": [
            { "id": "gnd", "kind": { "type": "ground" } },
            { "id": "v1", "kind": { "type": "voltage_source", "voltage_v": 5.0, "internal_resistance_ohms": null } },
            { "id": "r1", "kind": { "type": "resistor", "resistance_ohms": 1000.0 } },
            { "id": "c1", "kind": { "type": "capacitor", "capacitance_f": 0.0001, "initial_voltage_v": 0.0 } }
        ],
        "wires": [
            { "id": "w0", "from": { "componentId": "v1", "pinId": "neg" }, "to": { "componentId": "gnd", "pinId": "gnd" }, "kind": { "kind": "ideal" } },
            { "id": "w1", "from": { "componentId": "v1", "pinId": "pos" }, "to": { "componentId": "r1", "pinId": "a" }, "kind": { "kind": "ideal" } },
            { "id": "w2", "from": { "componentId": "r1", "pinId": "b" }, "to": { "componentId": "c1", "pinId": "pos" }, "kind": { "kind": "ideal" } },
            { "id": "w3", "from": { "componentId": "c1", "pinId": "neg" }, "to": { "componentId": "gnd", "pinId": "gnd" }, "kind": { "kind": "ideal" } }
        ]
    }"#;

    #[test]
    fn wasm_exports_return_valid_json() {
        let info_str = engine_info_json();
        let info: serde_json::Value = serde_json::from_str(&info_str).unwrap();
        assert_eq!(info["engineName"], "pulse-circuit-core");
        assert_eq!(info["stage"], "m2.1-advanced-diodes");
        assert_eq!(info["mnaSolverReady"], true);
        assert_eq!(info["schemaVersion"], 1);

        let mm_ok: serde_json::Value = serde_json::from_str(&measure_impedance_json(
            RC_GRAPH_JSON,
            r#"{"componentId":"r1","pinId":"a"}"#,
            r#"{"componentId":"r1","pinId":"b"}"#,
            "resistance_isolated",
            "",
        ))
        .unwrap();
        assert_eq!(mm_ok["ok"], true);
        assert!((mm_ok["data"]["resistanceOhms"].as_f64().unwrap() - 1000.0).abs() < 1e-4);

        let mm_energized: serde_json::Value = serde_json::from_str(&measure_impedance_json(
            RC_GRAPH_JSON,
            r#"{"componentId":"r1","pinId":"a"}"#,
            r#"{"componentId":"r1","pinId":"b"}"#,
            "resistance_isolated",
            r#"{"testVoltageV":1.0,"continuityThresholdOhms":50.0,"circuitEnergized":true}"#,
        ))
        .unwrap();
        assert_eq!(mm_energized["ok"], false);

        let val_str = validate_project_envelope_json(
            r#"{"schemaVersion":1,"id":"a","name":"b","components":[],"connections":[],"simulationSettings":{}}"#,
        );
        let val: serde_json::Value = serde_json::from_str(&val_str).unwrap();
        assert_eq!(val["ok"], true);
    }

    #[test]
    fn wasm_solve_dc_and_transient_session_work_and_report_errors() {
        let dc_str = solve_dc_json(RC_GRAPH_JSON, "");
        let dc: serde_json::Value = serde_json::from_str(&dc_str).unwrap();
        assert_eq!(dc["ok"], true);
        assert_eq!(dc["responseSchemaVersion"], 1);
        assert!((dc["data"]["terminalVoltages"]["r1:b"].as_f64().unwrap() - 5.0).abs() < 1e-12);

        let mut sess = WasmTransientSession::new(RC_GRAPH_JSON, "trapezoidal", "");
        assert!(sess.is_valid());

        let batch: serde_json::Value =
            serde_json::from_str(&sess.run_batch_json(100, 0.001, 25)).unwrap();
        assert_eq!(batch["ok"], true);
        let vc_tau = batch["data"]["latestSample"]["capacitorVoltages"]["c1"]
            .as_f64()
            .unwrap();
        assert!((vc_tau - 3.160603).abs() < 1e-4);

        let upd: serde_json::Value = serde_json::from_str(
            &sess.update_parameter_json("r1", r#"{"kind":"resistance","resistance_ohms":2000.0}"#),
        )
        .unwrap();
        assert_eq!(upd["ok"], true);
        assert_eq!(upd["data"]["reconciliation"]["preservedCapacitors"][0], "c1");

        // Invalid resistance error does not corrupt session
        let bad_upd: serde_json::Value = serde_json::from_str(
            &sess.update_parameter_json("r1", r#"{"kind":"resistance","resistance_ohms":-5.0}"#),
        )
        .unwrap();
        assert_eq!(bad_upd["ok"], false);
        assert!(sess.is_valid());

        let reset: serde_json::Value = serde_json::from_str(&sess.reset_json()).unwrap();
        assert_eq!(reset["ok"], true);
        assert_eq!(reset["data"]["timeS"].as_f64().unwrap(), 0.0);

        // Shorted source returns ok: false
        let bad_graph = r#"{
            "components": [
                { "id": "gnd", "kind": { "type": "ground" } },
                { "id": "v1", "kind": { "type": "voltage_source", "voltage_v": 5.0, "internal_resistance_ohms": null } }
            ],
            "wires": [
                { "id": "w0", "from": { "componentId": "v1", "pinId": "neg" }, "to": { "componentId": "gnd", "pinId": "gnd" }, "kind": { "kind": "ideal" } },
                { "id": "w1", "from": { "componentId": "v1", "pinId": "pos" }, "to": { "componentId": "v1", "pinId": "neg" }, "kind": { "kind": "ideal" } }
            ]
        }"#;
        let bad_sess = WasmTransientSession::new(bad_graph, "backward_euler", "");
        assert!(!bad_sess.is_valid());
        let bad_init: serde_json::Value =
            serde_json::from_str(&bad_sess.initial_state_json()).unwrap();
        assert_eq!(bad_init["ok"], false);
    }
}
