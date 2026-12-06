use crate::bjt::BjtModelParams;
use crate::diode::DiodeModelParams;
use crate::graph::{
    compile_graph, CircuitGraph, CompilationMode, CompiledCircuit, CompiledElement, ComponentKind,
};
use crate::inductor::{compute_inductor_companion, InductorState};
use crate::mna::{
    extract_results, solve_compiled, CapacitorCompanion, ComponentOperatingState,
    NonlinearSeedState, RuntimeFaultState, SolverConfig,
};
use crate::mosfet::MosfetModelParams;
use crate::types::{Diagnostic, DiagnosticCode, DiagnosticSeverity};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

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
    pub component_states: BTreeMap<String, ComponentOperatingState>,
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ParameterUpdate {
    Resistance { resistance_ohms: f64 },
    PotentiometerWiper { wiper_position: f64 },
    SwitchClosed { closed: bool },
    PushButtonPressed { pressed: bool },
    VoltageSource { voltage_v: f64 },
    CurrentSource { current_a: f64 },
    CapacitorCapacitance { capacitance_f: f64 },
    CapacitorInitialVoltage { initial_voltage_v: f64 },
    AcVoltageSource {
        v_rms: f64,
        freq_hz: f64,
        #[serde(default)]
        phase_deg: f64,
    },
    DpstSwitchClosed { closed: bool },
    FuseBlown { blown: bool },
    BuckDestroyed { destroyed: bool },
    DiodeFailedOpen { failed_open: bool },
    CurrentTransformerConfig {
        polarity_sign: f64,
        cancelled: bool,
        turns_ratio: f64,
    },
    TransformerTurnsRatio { turns_ratio: f64 },
    RepairAllFaults,
    DiodeParams { params: DiodeModelParams },
    BjtParams { params: BjtModelParams },
    MosfetParams { params: MosfetModelParams },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateReconciliationReport {
    pub preserved_capacitors: Vec<String>,
    pub reinitialized_capacitors: Vec<String>,
    pub removed_capacitors: Vec<String>,
    pub topology_changed: bool,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParameterUpdateOutcome {
    pub sample: TransientSample,
    pub reconciliation: StateReconciliationReport,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchStepOutcome {
    pub steps_executed: usize,
    pub latest_sample: TransientSample,
    pub waveform_samples: Vec<TransientSample>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSnapshot {
    pub valid: bool,
    pub time_s: f64,
    pub method: IntegrationMethod,
    pub capacitor_states: BTreeMap<String, CapacitorState>,
    pub latest_sample: Option<TransientSample>,
    pub diagnostics: Vec<Diagnostic>,
}

/// Stateful transient solver preserving capacitor voltages/currents and diode operating
/// points cleanly across timesteps and live parameter updates without depending on browser FPS.
pub struct TransientSession {
    graph: CircuitGraph,
    compiled_step: CompiledCircuit,
    method: IntegrationMethod,
    solver: SolverConfig,
    time_s: f64,
    capacitor_states: BTreeMap<String, CapacitorState>,
    capacitor_signatures: BTreeMap<String, (BTreeSet<String>, BTreeSet<String>)>,
    inductor_states: BTreeMap<String, InductorState>,
    fault_state: RuntimeFaultState,
    nonlinear_seeds: NonlinearSeedState,
    initial_sample: Option<TransientSample>,
    last_sample: Option<TransientSample>,
    init_diagnostics: Vec<Diagnostic>,
    runtime_diagnostics: Vec<Diagnostic>,
    valid: bool,
}

fn capacitor_terminal_signature(
    graph: &CircuitGraph,
    cap_id: &str,
) -> (BTreeSet<String>, BTreeSet<String>) {
    let pos_key = format!("{cap_id}:pos");
    let neg_key = format!("{cap_id}:neg");
    let mut pos_peers = BTreeSet::new();
    let mut neg_peers = BTreeSet::new();
    for w in &graph.wires {
        let kf = w.from.key();
        let kt = w.to.key();
        if kf == pos_key {
            pos_peers.insert(kt);
        } else if kt == pos_key {
            pos_peers.insert(kf);
        } else if kf == neg_key {
            neg_peers.insert(kt);
        } else if kt == neg_key {
            neg_peers.insert(kf);
        }
    }
    (pos_peers, neg_peers)
}

fn solve_clamped_operating_point(
    graph: &CircuitGraph,
    compiled_step: &CompiledCircuit,
    clamped_voltages: &BTreeMap<String, f64>,
    clamped_currents: &BTreeMap<String, f64>,
    fault_state: &RuntimeFaultState,
    seeds: Option<&NonlinearSeedState>,
    time_s: f64,
    solver: &SolverConfig,
) -> Result<
    (
        TransientSample,
        BTreeMap<String, CapacitorState>,
        BTreeMap<String, InductorState>,
        NonlinearSeedState,
        Vec<Diagnostic>,
    ),
    Vec<Diagnostic>,
> {
    let mut clamp_graph = graph.clone();
    for comp in &mut clamp_graph.components {
        if let ComponentKind::Capacitor {
            capacitance_f,
            initial_voltage_v,
        } = &mut comp.kind
        {
            if *capacitance_f <= 0.0 || !capacitance_f.is_finite() {
                return Err(vec![Diagnostic {
                    code: DiagnosticCode::SingularMatrix,
                    severity: DiagnosticSeverity::Error,
                    message: format!(
                        "Capacitor '{}' has invalid capacitance {} F.",
                        comp.id, capacitance_f
                    ),
                    component_id: Some(comp.id.clone()),
                    node_id: None,
                }]);
            }
            if let Some(&v_override) = clamped_voltages.get(&comp.id) {
                *initial_voltage_v = v_override;
            }
        } else if let ComponentKind::Inductor {
            inductance_h,
            initial_current_a,
            ..
        } = &mut comp.kind
        {
            if *inductance_h <= 0.0 || !inductance_h.is_finite() {
                return Err(vec![Diagnostic {
                    code: DiagnosticCode::SingularMatrix,
                    severity: DiagnosticSeverity::Error,
                    message: format!(
                        "Inductor '{}' has invalid inductance {} H.",
                        comp.id, inductance_h
                    ),
                    component_id: Some(comp.id.clone()),
                    node_id: None,
                }]);
            }
            if let Some(&i_override) = clamped_currents.get(&comp.id) {
                *initial_current_a = i_override;
            }
        }
    }

    let compiled_init = compile_graph(&clamp_graph, CompilationMode::TransientInitClamp);
    let empty_caps = BTreeMap::new();
    let empty_inds = BTreeMap::new();
    let init_step = solve_compiled(
        &compiled_init,
        time_s,
        &empty_caps,
        &empty_inds,
        fault_state,
        seeds,
        solver,
    );

    if !init_step.converged {
        return Err(init_step.diagnostics);
    }

    let mut extracted = extract_results(
        &compiled_init,
        &init_step,
        time_s,
        &empty_caps,
        &empty_inds,
        fault_state,
    );
    let mut capacitor_states = BTreeMap::new();
    let mut inductor_states = BTreeMap::new();
    let mut capacitor_voltages = BTreeMap::new();

    for el in &compiled_step.elements {
        if let CompiledElement::Capacitor {
            component_id,
            capacitance_f,
            ..
        } = el
        {
            let v_c = clamped_voltages
                .get(component_id)
                .copied()
                .unwrap_or(0.0);
            let i_c = -extracted
                .branch_currents
                .get(component_id)
                .copied()
                .unwrap_or(0.0);
            capacitor_states.insert(
                component_id.clone(),
                CapacitorState {
                    voltage_v: v_c,
                    current_a: i_c,
                },
            );
            capacitor_voltages.insert(component_id.clone(), v_c);
            extracted.branch_currents.insert(component_id.clone(), i_c);
            extracted.component_states.insert(
                component_id.clone(),
                ComponentOperatingState::Capacitor {
                    voltage_v: v_c,
                    current_a: i_c,
                    energy_j: 0.5 * capacitance_f * v_c * v_c,
                },
            );
        } else if let CompiledElement::Inductor {
            component_id,
            a,
            b,
            inductance_h,
            ..
        } = el
        {
            let i_l = clamped_currents
                .get(component_id)
                .copied()
                .unwrap_or(0.0);
            let va = compiled_init
                .terminal_nodes
                .get(&format!("{component_id}:a"))
                .and_then(|n| init_step.node_voltages.get(n))
                .copied()
                .unwrap_or_else(|| init_step.node_voltages.get(a).copied().unwrap_or(0.0));
            let vb = compiled_init
                .terminal_nodes
                .get(&format!("{component_id}:b"))
                .and_then(|n| init_step.node_voltages.get(n))
                .copied()
                .unwrap_or_else(|| init_step.node_voltages.get(b).copied().unwrap_or(0.0));
            let v_l = va - vb;
            inductor_states.insert(
                component_id.clone(),
                InductorState {
                    current_a: i_l,
                    voltage_v: v_l,
                },
            );
            extracted.branch_currents.insert(component_id.clone(), i_l);
            extracted.component_states.insert(
                component_id.clone(),
                ComponentOperatingState::Inductor {
                    voltage_v: v_l,
                    current_a: i_l,
                    energy_j: 0.5 * inductance_h * i_l * i_l,
                },
            );
        }
    }

    let sample = TransientSample {
        time_s,
        node_voltages: init_step.node_voltages,
        terminal_voltages: extracted.terminal_voltages,
        branch_currents: extracted.branch_currents,
        wire_currents: extracted.wire_currents,
        capacitor_voltages,
        component_states: extracted.component_states,
        newton_iterations: init_step.newton_iterations,
        max_residual: init_step.max_residual,
    };

    Ok((
        sample,
        capacitor_states,
        inductor_states,
        NonlinearSeedState {
            diodes: init_step.diode_junction_voltages,
            bjts: init_step.bjt_junction_voltages,
            mosfets: init_step.mosfet_states,
            bucks: init_step.buck_states,
        },
        init_step.diagnostics,
    ))
}

fn build_initial_fault_state(graph: &CircuitGraph) -> RuntimeFaultState {
    let mut fs = RuntimeFaultState::default();
    for comp in &graph.components {
        match &comp.kind {
            ComponentKind::Fuse { blown, .. } => {
                fs.fuse_blown.insert(comp.id.clone(), *blown);
                fs.fuse_i2t.insert(comp.id.clone(), 0.0);
            }
            ComponentKind::Diode { params } => {
                fs.diode_failed.insert(comp.id.clone(), params.failed_open);
            }
            ComponentKind::BuckRegulator { destroyed, .. } => {
                fs.buck_destroyed.insert(comp.id.clone(), *destroyed);
            }
            _ => {}
        }
    }
    fs
}

impl TransientSession {
    pub fn new(graph: &CircuitGraph, method: IntegrationMethod, solver: SolverConfig) -> Self {
        let compiled_step = compile_graph(graph, CompilationMode::TransientStep);

        let mut initial_clamps = BTreeMap::new();
        let mut initial_ind_clamps = BTreeMap::new();
        let mut capacitor_signatures = BTreeMap::new();
        for comp in &graph.components {
            if let ComponentKind::Capacitor {
                initial_voltage_v, ..
            } = comp.kind
            {
                initial_clamps.insert(comp.id.clone(), initial_voltage_v);
                capacitor_signatures
                    .insert(comp.id.clone(), capacitor_terminal_signature(graph, &comp.id));
            } else if let ComponentKind::Inductor {
                initial_current_a, ..
            } = comp.kind
            {
                initial_ind_clamps.insert(comp.id.clone(), initial_current_a);
            }
        }
        let fault_state = build_initial_fault_state(graph);

        match solve_clamped_operating_point(
            graph,
            &compiled_step,
            &initial_clamps,
            &initial_ind_clamps,
            &fault_state,
            None,
            0.0,
            &solver,
        ) {
            Ok((sample, capacitor_states, inductor_states, nonlinear_seeds, diagnostics)) => Self {
                graph: graph.clone(),
                compiled_step,
                method,
                solver,
                time_s: 0.0,
                capacitor_states,
                capacitor_signatures,
                inductor_states,
                fault_state,
                nonlinear_seeds,
                initial_sample: Some(sample.clone()),
                last_sample: Some(sample),
                init_diagnostics: diagnostics,
                runtime_diagnostics: Vec::new(),
                valid: true,
            },
            Err(diagnostics) => Self {
                graph: graph.clone(),
                compiled_step,
                method,
                solver,
                time_s: 0.0,
                capacitor_states: BTreeMap::new(),
                capacitor_signatures,
                inductor_states: BTreeMap::new(),
                fault_state,
                nonlinear_seeds: NonlinearSeedState::default(),
                initial_sample: None,
                last_sample: None,
                init_diagnostics: diagnostics,
                runtime_diagnostics: Vec::new(),
                valid: false,
            },
        }
    }

    fn combined_diagnostics(&self) -> Vec<Diagnostic> {
        let mut out = self.init_diagnostics.clone();
        out.extend(self.runtime_diagnostics.iter().cloned());
        out
    }

    pub fn initial_sample(&self) -> Option<&TransientSample> {
        self.initial_sample.as_ref()
    }

    pub fn last_sample(&self) -> Option<&TransientSample> {
        self.last_sample.as_ref()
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

    pub fn inspect_state(&self) -> SessionSnapshot {
        SessionSnapshot {
            valid: self.valid,
            time_s: self.time_s,
            method: self.method,
            capacitor_states: self.capacitor_states.clone(),
            latest_sample: self.last_sample.clone(),
            diagnostics: self.init_diagnostics.clone(),
        }
    }

    /// Resets the simulation session cleanly back to t = 0 with declared initial capacitor voltages.
    pub fn reset(&mut self) -> Result<TransientSample, Vec<Diagnostic>> {
        let fresh = Self::new(&self.graph, self.method, self.solver);
        *self = fresh;
        if let Some(ref sample) = self.initial_sample {
            Ok(sample.clone())
        } else {
            Err(self.init_diagnostics.clone())
        }
    }

    /// Applies a live component parameter update while preserving compatible capacitor states.
    /// Rejects invalid values explicitly without corrupting the active session state.
    pub fn update_parameter(
        &mut self,
        component_id: &str,
        update: ParameterUpdate,
    ) -> Result<ParameterUpdateOutcome, Vec<Diagnostic>> {
        if !self.valid {
            return Err(self.init_diagnostics.clone());
        }

        if matches!(update, ParameterUpdate::RepairAllFaults) {
            let mut next_graph = self.graph.clone();
            for comp in &mut next_graph.components {
                match &mut comp.kind {
                    ComponentKind::Fuse { blown, .. } => *blown = false,
                    ComponentKind::Diode { params } => params.failed_open = false,
                    ComponentKind::BuckRegulator { destroyed, .. } => *destroyed = false,
                    _ => {}
                }
            }
            self.fault_state = build_initial_fault_state(&next_graph);
            self.runtime_diagnostics.clear();
            return self.reconcile_internal(next_graph, None, false);
        }

        let mut next_graph = self.graph.clone();
        let target = next_graph
            .components
            .iter_mut()
            .find(|c| c.id == component_id)
            .ok_or_else(|| {
                vec![Diagnostic {
                    code: DiagnosticCode::DisconnectedComponent,
                    severity: DiagnosticSeverity::Error,
                    message: format!("Component '{component_id}' not found in circuit graph."),
                    component_id: Some(component_id.to_string()),
                    node_id: None,
                }]
            })?;

        let mut force_reinit_cap = false;

        match (&mut target.kind, update) {
            (
                ComponentKind::Resistor { resistance_ohms },
                ParameterUpdate::Resistance {
                    resistance_ohms: next_r,
                },
            ) => {
                if !next_r.is_finite() || next_r <= 0.0 {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid resistance {next_r} Ω for resistor '{component_id}'."
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *resistance_ohms = next_r;
            }
            (
                ComponentKind::Potentiometer { wiper_position, .. },
                ParameterUpdate::PotentiometerWiper {
                    wiper_position: next_pos,
                },
            ) => {
                if !next_pos.is_finite() || !(0.0..=1.0).contains(&next_pos) {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Potentiometer wiper_position must be within [0.0, 1.0] (got {next_pos})."
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *wiper_position = next_pos;
            }
            (
                ComponentKind::SpstSwitch { closed, .. },
                ParameterUpdate::SwitchClosed { closed: next_closed },
            ) => {
                *closed = next_closed;
            }
            (
                ComponentKind::PushButton { pressed, .. },
                ParameterUpdate::PushButtonPressed {
                    pressed: next_pressed,
                },
            ) => {
                *pressed = next_pressed;
            }
            (
                ComponentKind::VoltageSource { voltage_v, .. },
                ParameterUpdate::VoltageSource { voltage_v: next_v },
            ) => {
                if !next_v.is_finite() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid voltage {next_v} V for source '{component_id}'."
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *voltage_v = next_v;
            }
            (
                ComponentKind::CurrentSource { current_a },
                ParameterUpdate::CurrentSource { current_a: next_i },
            ) => {
                if !next_i.is_finite() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid current {next_i} A for source '{component_id}'."
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *current_a = next_i;
            }
            (
                ComponentKind::Capacitor { capacitance_f, .. },
                ParameterUpdate::CapacitorCapacitance {
                    capacitance_f: next_c,
                },
            ) => {
                if !next_c.is_finite() || next_c <= 0.0 {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid capacitance {next_c} F for capacitor '{component_id}'."
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *capacitance_f = next_c;
            }
            (
                ComponentKind::Capacitor {
                    initial_voltage_v, ..
                },
                ParameterUpdate::CapacitorInitialVoltage {
                    initial_voltage_v: next_v0,
                },
            ) => {
                if !next_v0.is_finite() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid initial voltage {next_v0} V for capacitor '{component_id}'."
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *initial_voltage_v = next_v0;
                force_reinit_cap = true;
            }
            (
                ComponentKind::Diode { params }
                | ComponentKind::Led { params }
                | ComponentKind::ZenerDiode { params }
                | ComponentKind::TvsDiode { params },
                ParameterUpdate::DiodeParams { params: next_params },
            ) => {
                if let Err(err_msg) = next_params.validate() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid semiconductor parameters for '{component_id}': {err_msg}"
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *params = next_params;
            }
            (
                ComponentKind::Bjt { params },
                ParameterUpdate::BjtParams { params: next_params },
            ) => {
                if let Err(err_msg) = next_params.validate() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid BJT parameters for '{component_id}': {err_msg}"
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *params = next_params;
            }
            (
                ComponentKind::Mosfet { params },
                ParameterUpdate::MosfetParams { params: next_params },
            ) => {
                if let Err(err_msg) = next_params.validate() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!(
                            "Invalid MOSFET parameters for '{component_id}': {err_msg}"
                        ),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *params = next_params;
            }
            (
                ComponentKind::AcVoltageSource {
                    v_rms,
                    freq_hz,
                    phase_deg,
                    ..
                },
                ParameterUpdate::AcVoltageSource {
                    v_rms: next_vrms,
                    freq_hz: next_freq,
                    phase_deg: next_phase,
                },
            ) => {
                if !next_vrms.is_finite() || !next_freq.is_finite() || !next_phase.is_finite() {
                    return Err(vec![Diagnostic {
                        code: DiagnosticCode::SingularMatrix,
                        severity: DiagnosticSeverity::Error,
                        message: format!("Invalid AC parameters for '{component_id}'."),
                        component_id: Some(component_id.to_string()),
                        node_id: None,
                    }]);
                }
                *v_rms = next_vrms;
                *freq_hz = next_freq;
                *phase_deg = next_phase;
            }
            (
                ComponentKind::DpstSwitch { closed, .. },
                ParameterUpdate::DpstSwitchClosed { closed: next_closed },
            ) => {
                *closed = next_closed;
            }
            (
                ComponentKind::Fuse { blown, .. },
                ParameterUpdate::FuseBlown { blown: next_blown },
            ) => {
                *blown = next_blown;
                self.fault_state.fuse_blown.insert(component_id.to_string(), next_blown);
                if !next_blown {
                    self.fault_state.fuse_i2t.insert(component_id.to_string(), 0.0);
                }
            }
            (
                ComponentKind::BuckRegulator { destroyed, .. },
                ParameterUpdate::BuckDestroyed {
                    destroyed: next_destroyed,
                },
            ) => {
                *destroyed = next_destroyed;
                self.fault_state
                    .buck_destroyed
                    .insert(component_id.to_string(), next_destroyed);
            }
            (
                ComponentKind::Diode { params },
                ParameterUpdate::DiodeFailedOpen {
                    failed_open: next_failed,
                },
            ) => {
                params.failed_open = next_failed;
                self.fault_state
                    .diode_failed
                    .insert(component_id.to_string(), next_failed);
            }
            (
                ComponentKind::CurrentTransformer {
                    polarity_sign,
                    cancelled,
                    turns_ratio,
                    ..
                },
                ParameterUpdate::CurrentTransformerConfig {
                    polarity_sign: next_pol,
                    cancelled: next_canc,
                    turns_ratio: next_ratio,
                },
            ) => {
                *polarity_sign = if next_pol < 0.0 { -1.0 } else { 1.0 };
                *cancelled = next_canc;
                *turns_ratio = next_ratio.max(1.0);
            }
            (
                ComponentKind::Transformer { turns_ratio, .. },
                ParameterUpdate::TransformerTurnsRatio {
                    turns_ratio: next_ratio,
                },
            ) => {
                *turns_ratio = next_ratio;
            }
            _ => {
                return Err(vec![Diagnostic {
                    code: DiagnosticCode::DisconnectedComponent,
                    severity: DiagnosticSeverity::Error,
                    message: format!(
                        "Parameter update does not match component type of '{component_id}'."
                    ),
                    component_id: Some(component_id.to_string()),
                    node_id: None,
                }]);
            }
        }

        self.reconcile_internal(
            next_graph,
            if force_reinit_cap {
                Some(component_id)
            } else {
                None
            },
            false,
        )
    }

    /// Reconciles an updated `CircuitGraph` with the running simulation, preserving compatible
    /// capacitor voltages, purging removed capacitors, and reporting any reinitialized components.
    pub fn reconcile_graph(
        &mut self,
        next_graph: CircuitGraph,
    ) -> Result<ParameterUpdateOutcome, Vec<Diagnostic>> {
        if !self.valid {
            return Err(self.init_diagnostics.clone());
        }
        self.reconcile_internal(next_graph, None, true)
    }

    fn reconcile_internal(
        &mut self,
        next_graph: CircuitGraph,
        force_reinit_cap_id: Option<&str>,
        topology_changed: bool,
    ) -> Result<ParameterUpdateOutcome, Vec<Diagnostic>> {
        let next_compiled_step = compile_graph(&next_graph, CompilationMode::TransientStep);
        if next_compiled_step.has_fatal_errors {
            return Err(next_compiled_step.diagnostics);
        }

        let mut preserved_capacitors = Vec::new();
        let mut reinitialized_capacitors = Vec::new();
        let mut removed_capacitors = Vec::new();
        let mut notes = Vec::new();

        let mut next_caps: BTreeMap<String, f64> = BTreeMap::new();
        let mut next_sigs = BTreeMap::new();
        let mut cap_clamps = BTreeMap::new();

        for comp in &next_graph.components {
            if let ComponentKind::Capacitor {
                initial_voltage_v, ..
            } = comp.kind
            {
                let sig = capacitor_terminal_signature(&next_graph, &comp.id);
                next_caps.insert(comp.id.clone(), initial_voltage_v);
                next_sigs.insert(comp.id.clone(), sig.clone());

                let forced = force_reinit_cap_id == Some(comp.id.as_str());
                let prev_state = self.capacitor_states.get(&comp.id).copied();
                let prev_sig = self.capacitor_signatures.get(&comp.id);
                let sig_matches = prev_sig == Some(&sig);

                if !forced && prev_state.is_some() && (!topology_changed || sig_matches) {
                    let st = prev_state.unwrap();
                    preserved_capacitors.push(comp.id.clone());
                    cap_clamps.insert(comp.id.clone(), st.voltage_v);
                } else {
                    reinitialized_capacitors.push(comp.id.clone());
                    cap_clamps.insert(comp.id.clone(), initial_voltage_v);
                    if prev_state.is_some() && !sig_matches {
                        notes.push(format!(
                            "Capacitor '{}' terminal connections changed; reinitialized to {:.4} V.",
                            comp.id, initial_voltage_v
                        ));
                    } else if forced {
                        notes.push(format!(
                            "Capacitor '{}' explicitly reinitialized to {:.4} V.",
                            comp.id, initial_voltage_v
                        ));
                    } else {
                        notes.push(format!(
                            "New capacitor '{}' initialized at {:.4} V.",
                            comp.id, initial_voltage_v
                        ));
                    }
                }
            }
        }

        for old_cap in self.capacitor_states.keys() {
            if !next_caps.contains_key(old_cap) {
                removed_capacitors.push(old_cap.clone());
                notes.push(format!("Removed stale state for deleted capacitor '{old_cap}'."));
            }
        }

        let mut retained_seeds = NonlinearSeedState::default();
        for comp in &next_graph.components {
            match comp.kind {
                ComponentKind::Diode { .. }
                | ComponentKind::Led { .. }
                | ComponentKind::ZenerDiode { .. }
                | ComponentKind::TvsDiode { .. } => {
                    if let Some(&vj) = self.nonlinear_seeds.diodes.get(&comp.id) {
                        retained_seeds.diodes.insert(comp.id.clone(), vj);
                    }
                }
                ComponentKind::Bjt { .. } => {
                    if let Some(&pair) = self.nonlinear_seeds.bjts.get(&comp.id) {
                        retained_seeds.bjts.insert(comp.id.clone(), pair);
                    }
                }
                ComponentKind::Mosfet { .. } => {
                    if let Some(&arr) = self.nonlinear_seeds.mosfets.get(&comp.id) {
                        retained_seeds.mosfets.insert(comp.id.clone(), arr);
                    }
                }
                _ => {}
            }
        }

        let mut ind_clamps = BTreeMap::new();
        for comp in &next_graph.components {
            if let ComponentKind::Inductor {
                initial_current_a, ..
            } = comp.kind
            {
                if let Some(&prev_i) = self
                    .inductor_states
                    .get(&comp.id)
                    .map(|s| &s.current_a)
                    .filter(|_| !topology_changed)
                {
                    ind_clamps.insert(comp.id.clone(), prev_i);
                } else {
                    ind_clamps.insert(comp.id.clone(), initial_current_a);
                }
            }
        }

        let mut next_fault_state = build_initial_fault_state(&next_graph);
        for (id, blown) in &self.fault_state.fuse_blown {
            if let Some(entry) = next_fault_state.fuse_blown.get_mut(id) {
                if *blown && !*entry {
                    // Only keep latched blow if caller didn't explicitly un-blow via update
                    if let Some(comp) = next_graph.components.iter().find(|c| &c.id == id) {
                        if let ComponentKind::Fuse { blown: graph_blown, .. } = comp.kind {
                            *entry = *blown || graph_blown;
                        }
                    }
                }
            }
        }
        for (id, acc) in &self.fault_state.fuse_i2t {
            if next_fault_state.fuse_i2t.contains_key(id)
                && *next_fault_state.fuse_blown.get(id).unwrap_or(&false)
            {
                next_fault_state.fuse_i2t.insert(id.clone(), *acc);
            }
        }
        for (id, failed) in &self.fault_state.diode_failed {
            if let Some(entry) = next_fault_state.diode_failed.get_mut(id) {
                *entry = *entry || *failed;
            }
        }
        for (id, dest) in &self.fault_state.buck_destroyed {
            if let Some(entry) = next_fault_state.buck_destroyed.get_mut(id) {
                *entry = *entry || *dest;
            }
        }

        let (sample, new_cap_states, new_ind_states, new_seeds, diagnostics) =
            solve_clamped_operating_point(
                &next_graph,
                &next_compiled_step,
                &cap_clamps,
                &ind_clamps,
                &next_fault_state,
                Some(&retained_seeds),
                self.time_s,
                &self.solver,
            )?;

        self.graph = next_graph;
        self.compiled_step = next_compiled_step;
        self.capacitor_states = new_cap_states;
        self.capacitor_signatures = next_sigs;
        self.inductor_states = new_ind_states;
        self.fault_state = next_fault_state;
        self.nonlinear_seeds = new_seeds;
        self.last_sample = Some(sample.clone());
        self.init_diagnostics = diagnostics.clone();

        Ok(ParameterUpdateOutcome {
            sample,
            reconciliation: StateReconciliationReport {
                preserved_capacitors,
                reinitialized_capacitors,
                removed_capacitors,
                topology_changed,
                notes,
            },
            diagnostics: self.combined_diagnostics(),
        })
    }

    /// Advances the circuit state by `dt_s` seconds and returns the new sample.
    pub fn step(&mut self, dt_s: f64) -> Result<TransientSample, Vec<Diagnostic>> {
        if !self.valid {
            return Err(self.combined_diagnostics());
        }
        if !dt_s.is_finite() || dt_s <= 0.0 {
            return Err(vec![Diagnostic {
                code: DiagnosticCode::SingularMatrix,
                severity: DiagnosticSeverity::Error,
                message: format!(
                    "Transient timestep dt_s must be positive and finite (got {dt_s})."
                ),
                component_id: None,
                node_id: None,
            }]);
        }

        let next_time_s = self.time_s + dt_s;
        let mut companions = BTreeMap::new();
        let mut ind_companions = BTreeMap::new();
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
            } else if let CompiledElement::Inductor {
                component_id,
                inductance_h,
                ..
            } = el
            {
                let prev = self
                    .inductor_states
                    .get(component_id)
                    .copied()
                    .unwrap_or(InductorState {
                        current_a: 0.0,
                        voltage_v: 0.0,
                    });
                ind_companions.insert(
                    component_id.clone(),
                    compute_inductor_companion(*inductance_h, dt_s, self.method, prev),
                );
            }
        }

        let step_out = solve_compiled(
            &self.compiled_step,
            next_time_s,
            &companions,
            &ind_companions,
            &self.fault_state,
            Some(&self.nonlinear_seeds),
            &self.solver,
        );

        if !step_out.converged {
            self.valid = false;
            return Err(step_out.diagnostics);
        }

        let mut extracted = extract_results(
            &self.compiled_step,
            &step_out,
            next_time_s,
            &companions,
            &ind_companions,
            &self.fault_state,
        );

        let v = |n: usize| -> f64 { step_out.node_voltages.get(&n).copied().unwrap_or(0.0) };
        let mut capacitor_voltages = BTreeMap::new();

        for el in &self.compiled_step.elements {
            match el {
                CompiledElement::Capacitor {
                    component_id,
                    pos,
                    neg,
                    ..
                } => {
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
                CompiledElement::Inductor {
                    component_id,
                    int_node,
                    b,
                    ..
                } => {
                    let v_now = v(*int_node) - v(*b);
                    let comp = ind_companions[component_id];
                    let i_now = comp.g_eq * v_now + comp.i_eq;
                    self.inductor_states.insert(
                        component_id.clone(),
                        InductorState {
                            current_a: i_now,
                            voltage_v: v_now,
                        },
                    );
                }
                CompiledElement::Fuse {
                    component_id,
                    i2t_melt_a2s,
                    ..
                } => {
                    let already_blown = self
                        .fault_state
                        .fuse_blown
                        .get(component_id)
                        .copied()
                        .unwrap_or(false);
                    if !already_blown {
                        let i_f = extracted
                            .branch_currents
                            .get(component_id)
                            .copied()
                            .unwrap_or(0.0);
                        let acc = self
                            .fault_state
                            .fuse_i2t
                            .get(component_id)
                            .copied()
                            .unwrap_or(0.0)
                            + i_f * i_f * dt_s;
                        self.fault_state.fuse_i2t.insert(component_id.clone(), acc);
                        let now_blown = acc >= *i2t_melt_a2s;
                        if now_blown {
                            self.fault_state.fuse_blown.insert(component_id.clone(), true);
                            self.runtime_diagnostics.push(Diagnostic {
                                code: DiagnosticCode::OpenBranch,
                                severity: DiagnosticSeverity::Warning,
                                message: format!(
                                    "Fuse '{}' melted open (I2t={:.3} A2s >= {:.3} A2s).",
                                    component_id, acc, i2t_melt_a2s
                                ),
                                component_id: Some(component_id.clone()),
                                node_id: None,
                            });
                        }
                        extracted.component_states.insert(
                            component_id.clone(),
                            ComponentOperatingState::Fuse {
                                current_a: i_f,
                                i2t_accumulated_a2s: acc,
                                i2t_melt_a2s: *i2t_melt_a2s,
                                blown: now_blown,
                            },
                        );
                    }
                }
                CompiledElement::Diode {
                    component_id,
                    params,
                    ..
                } => {
                    if let Some(limit) = params.max_surge_current_a {
                        let already_failed = self
                            .fault_state
                            .diode_failed
                            .get(component_id)
                            .copied()
                            .unwrap_or(false);
                        let i_d = extracted
                            .branch_currents
                            .get(component_id)
                            .copied()
                            .unwrap_or(0.0);
                        if !already_failed && i_d > limit {
                            self.fault_state.diode_failed.insert(component_id.clone(), true);
                            self.runtime_diagnostics.push(Diagnostic {
                                code: DiagnosticCode::OpenBranch,
                                severity: DiagnosticSeverity::Warning,
                                message: format!(
                                    "Diode '{}' failed open: surge {:.2} A exceeded I_FSM {:.2} A.",
                                    component_id, i_d, limit
                                ),
                                component_id: Some(component_id.clone()),
                                node_id: None,
                            });
                            if let Some(ComponentOperatingState::Diode { failed_open, .. }) =
                                extracted.component_states.get_mut(component_id)
                            {
                                *failed_open = true;
                            }
                        }
                    }
                }
                CompiledElement::BuckRegulator {
                    component_id,
                    vin,
                    gnd,
                    v_in_max_v,
                    ..
                } => {
                    let already_destroyed = self
                        .fault_state
                        .buck_destroyed
                        .get(component_id)
                        .copied()
                        .unwrap_or(false);
                    let v_in = v(*vin) - v(*gnd);
                    if !already_destroyed && v_in > *v_in_max_v {
                        self.fault_state
                            .buck_destroyed
                            .insert(component_id.clone(), true);
                        self.runtime_diagnostics.push(Diagnostic {
                            code: DiagnosticCode::OpenBranch,
                            severity: DiagnosticSeverity::Warning,
                            message: format!(
                                "Regulator '{}' destroyed: V_in={:.2} V exceeded abs max {:.1} V.",
                                component_id, v_in, v_in_max_v
                            ),
                            component_id: Some(component_id.clone()),
                            node_id: None,
                        });
                        if let Some(ComponentOperatingState::BuckRegulator {
                            destroyed,
                            regulating,
                            ..
                        }) = extracted.component_states.get_mut(component_id)
                        {
                            *destroyed = true;
                            *regulating = false;
                        }
                    }
                }
                _ => {}
            }
        }

        self.nonlinear_seeds = NonlinearSeedState {
            diodes: step_out.diode_junction_voltages,
            bjts: step_out.bjt_junction_voltages,
            mosfets: step_out.mosfet_states,
            bucks: step_out.buck_states,
        };
        self.time_s = next_time_s;

        let sample = TransientSample {
            time_s: self.time_s,
            node_voltages: step_out.node_voltages,
            terminal_voltages: extracted.terminal_voltages,
            branch_currents: extracted.branch_currents,
            wire_currents: extracted.wire_currents,
            capacitor_voltages,
            component_states: extracted.component_states,
            newton_iterations: step_out.newton_iterations,
            max_residual: step_out.max_residual,
        };
        self.last_sample = Some(sample.clone());

        Ok(sample)
    }

    /// Executes `steps` numerical timesteps of `dt_s` and returns a decimated waveform window
    /// bounded by `max_waveform_samples` (always preserving the final sample).
    pub fn run_batch(
        &mut self,
        steps: usize,
        dt_s: f64,
        max_waveform_samples: usize,
    ) -> Result<BatchStepOutcome, Vec<Diagnostic>> {
        if !self.valid {
            return Err(self.combined_diagnostics());
        }
        if steps == 0 {
            let latest = self
                .last_sample
                .clone()
                .ok_or_else(|| self.combined_diagnostics())?;
            return Ok(BatchStepOutcome {
                steps_executed: 0,
                latest_sample: latest.clone(),
                waveform_samples: vec![latest],
                diagnostics: self.combined_diagnostics(),
            });
        }

        let max_keep = max_waveform_samples.max(1);
        let stride = (steps / max_keep).max(1);
        let mut waveform_samples = Vec::with_capacity(max_keep.min(steps) + 1);
        let mut latest_sample: Option<TransientSample> = None;

        for idx in 0..steps {
            let sample = self.step(dt_s)?;
            if idx % stride == 0 || idx + 1 == steps {
                if idx + 1 == steps && waveform_samples.len() >= max_keep && max_keep > 1 {
                    waveform_samples.pop();
                }
                if waveform_samples.len() < max_keep {
                    waveform_samples.push(sample.clone());
                }
            }
            latest_sample = Some(sample);
        }

        let final_sample = latest_sample.unwrap();
        Ok(BatchStepOutcome {
            steps_executed: steps,
            latest_sample: final_sample,
            waveform_samples,
            diagnostics: self.combined_diagnostics(),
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
