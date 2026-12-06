use crate::graph::{compile_graph, CircuitGraph, CompilationMode, CompiledCircuit, CompiledElement};
use crate::mna::{extract_results, solve_compiled, CapacitorCompanion, SolverConfig};
use crate::types::{Diagnostic, DiagnosticCode, DiagnosticSeverity};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntegrationMethod {
    BackwardEuler,
    Trapezoidal,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransientConfig {
    pub dt_s: f64,
    pub steps: usize,
    pub method: IntegrationMethod,
    pub solver: SolverConfig,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapacitorState {
    pub voltage_v: f64,
    pub current_a: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransientSample {
    pub time_s: f64,
    pub node_voltages: BTreeMap<usize, f64>,
    pub terminal_voltages: BTreeMap<String, f64>,
    pub branch_currents: BTreeMap<String, f64>,
    pub wire_currents: BTreeMap<String, f64>,
    pub capacitor_voltages: BTreeMap<String, f64>,
    pub newton_iterations: usize,
    pub max_residual: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransientResult {
    pub converged: bool,
    pub samples: Vec<TransientSample>,
    pub diagnostics: Vec<Diagnostic>,
}

/// Stateful transient solver preserving capacitor voltages/currents and diode operating
/// points cleanly across timesteps without depending on browser animation frames.
pub struct TransientSession {
    compiled_step: CompiledCircuit,
    method: IntegrationMethod,
    solver: SolverConfig,
    time_s: f64,
    capacitor_states: BTreeMap<String, CapacitorState>,
    diode_vj: BTreeMap<String, f64>,
    initial_sample: Option<TransientSample>,
    init_diagnostics: Vec<Diagnostic>,
    valid: bool,
}

impl TransientSession {
    pub fn new(
        graph: &CircuitGraph,
        method: IntegrationMethod,
        solver: SolverConfig,
    ) -> Self {
        let compiled_init = compile_graph(graph, CompilationMode::TransientInitClamp);
        let compiled_step = compile_graph(graph, CompilationMode::TransientStep);

        let empty_caps = BTreeMap::new();
        let init_step = solve_compiled(&compiled_init, &empty_caps, None, &solver);

        if !init_step.converged {
            return Self {
                compiled_step,
                method,
                solver,
                time_s: 0.0,
                capacitor_states: BTreeMap::new(),
                diode_vj: BTreeMap::new(),
                initial_sample: None,
                init_diagnostics: init_step.diagnostics,
                valid: false,
            };
        }

        let (terminal_voltages, branch_currents, wire_currents) =
            extract_results(&compiled_init, &init_step, &empty_caps);

        let mut capacitor_states = BTreeMap::new();
        let mut capacitor_voltages = BTreeMap::new();

        for el in &compiled_step.elements {
            if let CompiledElement::Capacitor {
                component_id,
                initial_voltage_v,
                ..
            } = el
            {
                // Clamp V-source delivers -I_cap into external circuit, so current INTO capacitor
                // `pos` plate equals `-delivered_current`.
                let i_c0 = -branch_currents.get(component_id).copied().unwrap_or(0.0);
                capacitor_states.insert(
                    component_id.clone(),
                    CapacitorState {
                        voltage_v: *initial_voltage_v,
                        current_a: i_c0,
                    },
                );
                capacitor_voltages.insert(component_id.clone(), *initial_voltage_v);
            }
        }

        let mut fixed_branch_currents = branch_currents;
        for (cap_id, st) in &capacitor_states {
            fixed_branch_currents.insert(cap_id.clone(), st.current_a);
        }

        let sample = TransientSample {
            time_s: 0.0,
            node_voltages: init_step.node_voltages,
            terminal_voltages,
            branch_currents: fixed_branch_currents,
            wire_currents,
            capacitor_voltages,
            newton_iterations: init_step.newton_iterations,
            max_residual: init_step.max_residual,
        };

        Self {
            compiled_step,
            method,
            solver,
            time_s: 0.0,
            capacitor_states,
            diode_vj: init_step.diode_junction_voltages,
            initial_sample: Some(sample),
            init_diagnostics: init_step.diagnostics,
            valid: true,
        }
    }

    pub fn initial_sample(&self) -> Option<&TransientSample> {
        self.initial_sample.as_ref()
    }

    pub fn init_diagnostics(&self) -> &[Diagnostic] {
        &self.init_diagnostics
    }

    pub fn is_valid(&self) -> bool {
        self.valid
    }

    pub fn current_time_s(&self) -> f64 {
        self.time_s
    }

    pub fn capacitor_states(&self) -> &BTreeMap<String, CapacitorState> {
        &self.capacitor_states
    }

    /// Advances the circuit state by `dt_s` seconds and returns the new sample.
    pub fn step(&mut self, dt_s: f64) -> Result<TransientSample, Vec<Diagnostic>> {
        if !self.valid {
            return Err(self.init_diagnostics.clone());
        }
        if !dt_s.is_finite() || dt_s <= 0.0 {
            return Err(vec![Diagnostic {
                code: DiagnosticCode::SingularMatrix,
                severity: DiagnosticSeverity::Error,
                message: format!("Transient timestep dt_s must be positive and finite (got {dt_s})."),
                component_id: None,
                node_id: None,
            }]);
        }

        let mut companions = BTreeMap::new();
        for el in &self.compiled_step.elements {
            if let CompiledElement::Capacitor {
                component_id,
                capacitance_f,
                ..
            } = el
            {
                if *capacitance_f <= 0.0 || !capacitance_f.is_finite() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Capacitor '{component_id}' has invalid capacitance {capacitance_f} F."
                        ),
                        component_id: Some(component_id.clone()),
                        node_id: None,
                    }]);
                }
                let prev = self.capacitor_states[component_id];
                let comp = match self.method {
                    IntegrationMethod::BackwardEuler => {
                        let g_eq = capacitance_f / dt_s;
                        let i_eq = g_eq * prev.voltage_v;
                        CapacitorCompanion { g_eq, i_eq }
                    }
                    IntegrationMethod::Trapezoidal => {
                        let g_eq = (2.0 * capacitance_f) / dt_s;
                        let i_eq = g_eq * prev.voltage_v + prev.current_a;
                        CapacitorCompanion { g_eq, i_eq }
                    }
                };
                companions.insert(component_id.clone(), comp);
            }
        }

        let step_out = solve_compiled(
            &self.compiled_step,
            &companions,
            Some(&self.diode_vj),
            &self.solver,
        );

        if !step_out.converged {
            self.valid = false;
            return Err(step_out.diagnostics);
        }

        let (terminal_voltages, branch_currents, wire_currents) =
            extract_results(&self.compiled_step, &step_out, &companions);

        let v = |n: usize| -> f64 { step_out.node_voltages.get(&n).copied().unwrap_or(0.0) };
        let mut capacitor_voltages = BTreeMap::new();

        for el in &self.compiled_step.elements {
            if let CompiledElement::Capacitor {
                component_id,
                pos,
                neg,
                ..
            } = el
            {
                let v_now = v(*pos) - v(*neg);
                let comp = companions[component_id];
                let i_now = comp.g_eq * v_now - comp.i_eq;
                self.capacitor_states.insert(
                    component_id.clone(),
                    CapacitorState {
                        voltage_v: v_now,
                        current_a: i_now,
                    },
                );
                capacitor_voltages.insert(component_id.clone(), v_now);
            }
        }

        self.diode_vj = step_out.diode_junction_voltages;
        self.time_s += dt_s;

        Ok(TransientSample {
            time_s: self.time_s,
            node_voltages: step_out.node_voltages,
            terminal_voltages,
            branch_currents,
            wire_currents,
            capacitor_voltages,
            newton_iterations: step_out.newton_iterations,
            max_residual: step_out.max_residual,
        })
    }
}

/// Runs a complete transient simulation from `t = 0` for `config.steps` of `config.dt_s`.
pub fn run_transient(graph: &CircuitGraph, config: &TransientConfig) -> TransientResult {
    let mut session = TransientSession::new(graph, config.method, config.solver);
    if !session.is_valid() {
        return TransientResult {
            converged: false,
            samples: Vec::new(),
            diagnostics: session.init_diagnostics().to_vec(),
        };
    }

    let mut samples = Vec::with_capacity(config.steps + 1);
    if let Some(init) = session.initial_sample() {
        samples.push(init.clone());
    }

    let diagnostics = session.init_diagnostics().to_vec();
    for _ in 0..config.steps {
        match session.step(config.dt_s) {
            Ok(sample) => samples.push(sample),
            Err(errs) => {
                return TransientResult {
                    converged: false,
                    samples,
                    diagnostics: errs,
                };
            }
        }
    }

    TransientResult {
        converged: true,
        samples,
        diagnostics,
    }
}
