use crate::graph::{
    breadboard_internal_group_for_profile, compile_graph, BreadboardProfile, CircuitGraph,
    CompilationMode, Component, ComponentKind, TerminalRef, Wire, WireKind,
};
use crate::mna::{solve_dc, ComponentOperatingState, SolverConfig};
use crate::types::{Diagnostic, MeasurementMode};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MultimeterConfig {
    pub test_voltage_v: f64,
    pub continuity_threshold_ohms: f64,
    pub circuit_energized: bool,
    #[serde(default)]
    pub solver: SolverConfig,
}

impl Default for MultimeterConfig {
    fn default() -> Self {
        Self {
            test_voltage_v: 1.0,
            continuity_threshold_ohms: 50.0,
            circuit_energized: false,
            solver: SolverConfig::default(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImpedanceMeasurementResult {
    pub valid: bool,
    pub mode: MeasurementMode,
    pub resistance_ohms: Option<f64>,
    pub continuity: Option<bool>,
    pub is_open_circuit: bool,
    pub is_short_circuit: bool,
    pub contains_nonlinear: bool,
    pub test_voltage_v: f64,
    pub test_current_a: Option<f64>,
    pub rejection_reason: Option<String>,
    pub note: Option<String>,
    pub diagnostics: Vec<Diagnostic>,
}

fn validate_probe_terminal(graph: &CircuitGraph, probe: &TerminalRef) -> Result<bool, String> {
    let comp = graph
        .components
        .iter()
        .find(|c| c.id == probe.component_id)
        .ok_or_else(|| format!("Probe references missing component '{}'.", probe.component_id))?;

    match &comp.kind {
        ComponentKind::Breadboard { kind, profile } => {
            let eff = profile.clone().unwrap_or_else(|| kind.default_profile());
            if breadboard_internal_group_for_profile(&comp.id, &eff, &probe.pin_id).is_none() {
                return Err(format!(
                    "Probe pin '{}' is not a valid hole on breadboard '{}'.",
                    probe.pin_id, comp.id
                ));
            }
            Ok(false)
        }
        ComponentKind::VoltageSource { .. }
        | ComponentKind::AcVoltageSource { .. }
        | ComponentKind::CurrentSource { .. } => {
            if !comp.declared_pins().contains(&probe.pin_id.as_str()) {
                return Err(format!(
                    "Probe pin '{}' does not exist on component '{}'.",
                    probe.pin_id, comp.id
                ));
            }
            Ok(true)
        }
        _ => {
            if !comp.declared_pins().contains(&probe.pin_id.as_str()) {
                return Err(format!(
                    "Probe pin '{}' does not exist on component '{}'.",
                    probe.pin_id, comp.id
                ));
            }
            Ok(false)
        }
    }
}

fn rejected(
    mode: MeasurementMode,
    test_voltage_v: f64,
    reason: impl Into<String>,
) -> ImpedanceMeasurementResult {
    ImpedanceMeasurementResult {
        valid: false,
        mode,
        resistance_ohms: None,
        continuity: None,
        is_open_circuit: false,
        is_short_circuit: false,
        contains_nonlinear: false,
        test_voltage_v,
        test_current_a: None,
        rejection_reason: Some(reason.into()),
        note: None,
        diagnostics: Vec::new(),
    }
}

fn is_dc_conducting_component(comp: &Component) -> bool {
    match &comp.kind {
        ComponentKind::Resistor { .. }
        | ComponentKind::Potentiometer { .. }
        | ComponentKind::Inductor { .. }
        | ComponentKind::Transformer { .. }
        | ComponentKind::CurrentTransformer { .. }
        | ComponentKind::Diode { .. }
        | ComponentKind::Led { .. }
        | ComponentKind::ZenerDiode { .. }
        | ComponentKind::TvsDiode { .. }
        | ComponentKind::Bjt { .. }
        | ComponentKind::Mosfet { .. } => true,
        ComponentKind::Fuse { blown, .. } => !blown,
        ComponentKind::SpstSwitch { closed, .. } => *closed,
        ComponentKind::DpstSwitch { closed, .. } => *closed,
        ComponentKind::PushButton { pressed, .. } => *pressed,
        _ => false,
    }
}

/// Measures equivalent passive resistance or continuity between two terminals using an
/// isolated test excitation solved through the MNA solver with active sources disabled.
pub fn measure_impedance(
    graph: &CircuitGraph,
    probe_pos: &TerminalRef,
    probe_neg: &TerminalRef,
    mode: MeasurementMode,
    config: &MultimeterConfig,
) -> ImpedanceMeasurementResult {
    if mode != MeasurementMode::ResistanceIsolated && mode != MeasurementMode::ContinuityDeenergized
    {
        return rejected(
            mode,
            config.test_voltage_v,
            "Impedance solver only accepts resistance_isolated or continuity_deenergized modes.",
        );
    }

    if config.circuit_energized {
        return rejected(
            mode,
            config.test_voltage_v,
            "Cannot measure resistance or continuity while the circuit is energized (simulation running). Pause/Reset simulation or isolate the subcircuit first.",
        );
    }

    if !config.test_voltage_v.is_finite() || config.test_voltage_v <= 0.0 {
        return rejected(
            mode,
            config.test_voltage_v,
            "Multimeter test voltage must be finite and strictly positive.",
        );
    }

    let pos_is_src = match validate_probe_terminal(graph, probe_pos) {
        Ok(flag) => flag,
        Err(msg) => return rejected(mode, config.test_voltage_v, msg),
    };
    let neg_is_src = match validate_probe_terminal(graph, probe_neg) {
        Ok(flag) => flag,
        Err(msg) => return rejected(mode, config.test_voltage_v, msg),
    };

    if pos_is_src || neg_is_src {
        return rejected(
            mode,
            config.test_voltage_v,
            "Active power/current sources are isolated (open-circuited) during resistance and continuity tests; move the probe onto the breadboard hole or passive component terminal instead.",
        );
    }

    if probe_pos == probe_neg {
        return rejected(
            mode,
            config.test_voltage_v,
            format!(
                "Red and Black probes are on the same terminal ('{}'). Select two distinct terminals.",
                probe_pos.key()
            ),
        );
    }

    // Isolate independent sources and find the DC-conducting passive component reachable
    // from probe_pos. Capacitors, open switches/pushbuttons, and sources do not conduct DC.
    let mut source_ids: HashSet<String> = HashSet::new();
    let mut breadboards: HashMap<String, BreadboardProfile> = HashMap::new();

    for comp in &graph.components {
        match &comp.kind {
            ComponentKind::VoltageSource { .. }
            | ComponentKind::AcVoltageSource { .. }
            | ComponentKind::CurrentSource { .. } => {
                source_ids.insert(comp.id.clone());
            }
            ComponentKind::Breadboard { kind, profile } => {
                breadboards.insert(
                    comp.id.clone(),
                    profile.clone().unwrap_or_else(|| kind.default_profile()),
                );
            }
            _ => {}
        }
    }

    let passive_wires: Vec<Wire> = graph
        .wires
        .iter()
        .filter(|w| !source_ids.contains(&w.from.component_id) && !source_ids.contains(&w.to.component_id))
        .cloned()
        .collect();

    let mut dc_adj: HashMap<String, Vec<String>> = HashMap::new();
    let mut add_edge = |a: &str, b: &str| {
        dc_adj.entry(a.to_string()).or_default().push(b.to_string());
        dc_adj.entry(b.to_string()).or_default().push(a.to_string());
    };

    for comp in &graph.components {
        if is_dc_conducting_component(comp) {
            if let ComponentKind::DpstSwitch { .. } = &comp.kind {
                add_edge(&format!("{}:a1", comp.id), &format!("{}:b1", comp.id));
                add_edge(&format!("{}:a2", comp.id), &format!("{}:b2", comp.id));
                continue;
            }
            if matches!(
                comp.kind,
                ComponentKind::Transformer { .. } | ComponentKind::CurrentTransformer { .. }
            ) {
                add_edge(&format!("{}:p1", comp.id), &format!("{}:p2", comp.id));
                add_edge(&format!("{}:s1", comp.id), &format!("{}:s2", comp.id));
                continue;
            }
            if let ComponentKind::Mosfet { params } = &comp.kind {
                if params.g_gate_leak_s <= 1e-9 {
                    // Gate oxide is insulated in DC ohmmeter tests; only connect D <-> S (<-> Body)
                    let d_key = format!("{}:drain", comp.id);
                    let s_key = format!("{}:source", comp.id);
                    add_edge(&d_key, &s_key);
                    if !params.body_tied_to_source {
                        add_edge(&d_key, &format!("{}:body", comp.id));
                    }
                    continue;
                }
            }
            let pins = comp.declared_pins();
            if pins.len() >= 2 {
                let first = format!("{}:{}", comp.id, pins[0]);
                for pin in &pins[1..] {
                    add_edge(&first, &format!("{}:{}", comp.id, pin));
                }
            }
        }
    }

    let mut bb_groups: HashMap<String, Vec<String>> = HashMap::new();
    let mut register_bb_pin = |t: &TerminalRef| {
        if let Some(profile) = breadboards.get(&t.component_id) {
            if let Some(group) =
                breadboard_internal_group_for_profile(&t.component_id, profile, &t.pin_id)
            {
                bb_groups.entry(group).or_default().push(t.key());
            }
        }
    };
    register_bb_pin(probe_pos);
    register_bb_pin(probe_neg);

    for (board_id, profile) in &breadboards {
        for group_pins in &profile.custom_groups {
            for pin in group_pins {
                register_bb_pin(&TerminalRef::new(board_id, pin));
            }
        }
    }

    for wire in &passive_wires {
        add_edge(&wire.from.key(), &wire.to.key());
        register_bb_pin(&wire.from);
        register_bb_pin(&wire.to);
    }

    for group_keys in bb_groups.values() {
        if let Some(first) = group_keys.first() {
            for other in &group_keys[1..] {
                add_edge(first, other);
            }
        }
    }

    for (board_id, profile) in &breadboards {
        for group_pins in &profile.custom_groups {
            if let Some(first_pin) = group_pins.first() {
                let first = format!("{board_id}:{first_pin}");
                for pin in &group_pins[1..] {
                    add_edge(&first, &format!("{board_id}:{pin}"));
                }
            }
        }
    }

    // BFS from probe_pos across DC-conducting paths
    let mut dc_reachable: HashSet<String> = HashSet::new();
    let mut queue: VecDeque<String> = VecDeque::new();
    dc_reachable.insert(probe_pos.key());
    queue.push_back(probe_pos.key());
    while let Some(curr) = queue.pop_front() {
        if let Some(neighbors) = dc_adj.get(&curr) {
            for next in neighbors {
                if dc_reachable.insert(next.clone()) {
                    queue.push_back(next.clone());
                }
            }
        }
    }

    // Check nonlinear elements in either probe's neighborhood for diagnostic context
    let contains_nonlinear = graph.components.iter().any(|c| {
        matches!(
            c.kind,
            ComponentKind::Diode { .. }
                | ComponentKind::Led { .. }
                | ComponentKind::ZenerDiode { .. }
                | ComponentKind::TvsDiode { .. }
                | ComponentKind::Bjt { .. }
                | ComponentKind::Mosfet { .. }
        ) && c
            .declared_pins()
            .iter()
            .any(|p| dc_reachable.contains(&format!("{}:{p}", c.id)))
    });

    if !dc_reachable.contains(&probe_neg.key()) {
        let continuity = match mode {
            MeasurementMode::ContinuityDeenergized => Some(false),
            _ => None,
        };
        return ImpedanceMeasurementResult {
            valid: true,
            mode,
            resistance_ohms: None,
            continuity,
            is_open_circuit: true,
            is_short_circuit: false,
            contains_nonlinear,
            test_voltage_v: config.test_voltage_v,
            test_current_a: Some(0.0),
            rejection_reason: None,
            note: Some("No DC-conducting path between probes (open circuit / OL).".into()),
            diagnostics: Vec::new(),
        };
    }

    let pruned_components: Vec<Component> = graph
        .components
        .iter()
        .filter(|comp| match &comp.kind {
            ComponentKind::Breadboard { .. } => true,
            _ if is_dc_conducting_component(comp) => comp
                .declared_pins()
                .iter()
                .all(|p| dc_reachable.contains(&format!("{}:{p}", comp.id))),
            _ => false,
        })
        .cloned()
        .collect();

    let pruned_wires: Vec<Wire> = passive_wires
        .into_iter()
        .filter(|w| dc_reachable.contains(&w.from.key()) && dc_reachable.contains(&w.to.key()))
        .collect();

    let mut pruned_graph = CircuitGraph {
        components: pruned_components,
        wires: pruned_wires,
    };

    // Check if probes are already merged onto the exact same equipotential node before adding __mm_vtest
    let mut pre_check = pruned_graph.clone();
    pre_check.wires.push(Wire {
        id: "__mm_probe_pos_ref".to_string(),
        from: probe_pos.clone(),
        to: probe_pos.clone(),
        kind: WireKind::Ideal,
    });
    pre_check.wires.push(Wire {
        id: "__mm_probe_neg_ref".to_string(),
        from: probe_neg.clone(),
        to: probe_neg.clone(),
        kind: WireKind::Ideal,
    });
    let pre_compiled = compile_graph(&pre_check, CompilationMode::Dc);
    if let (Some(&node_pos), Some(&node_neg)) = (
        pre_compiled.terminal_nodes.get(&probe_pos.key()),
        pre_compiled.terminal_nodes.get(&probe_neg.key()),
    ) {
        if node_pos == node_neg {
            let continuity = match mode {
                MeasurementMode::ContinuityDeenergized => Some(true),
                _ => None,
            };
            return ImpedanceMeasurementResult {
                valid: true,
                mode,
                resistance_ohms: Some(0.0),
                continuity,
                is_open_circuit: false,
                is_short_circuit: true,
                contains_nonlinear,
                test_voltage_v: config.test_voltage_v,
                test_current_a: None,
                rejection_reason: None,
                note: Some("Probes share a direct equipotential conductor (0.000 Ohm).".into()),
                diagnostics: pre_compiled.diagnostics,
            };
        }
    }

    pruned_graph
        .components
        .push(Component::new("__mm_gnd", ComponentKind::Ground));
    pruned_graph.components.push(Component::new(
        "__mm_vtest",
        ComponentKind::VoltageSource {
            voltage_v: config.test_voltage_v,
            internal_resistance_ohms: None,
        },
    ));
    pruned_graph.wires.push(Wire {
        id: "__mm_w_gnd".to_string(),
        from: probe_neg.clone(),
        to: TerminalRef::new("__mm_gnd", "gnd"),
        kind: WireKind::Ideal,
    });
    pruned_graph.wires.push(Wire {
        id: "__mm_w_neg".to_string(),
        from: TerminalRef::new("__mm_vtest", "neg"),
        to: probe_neg.clone(),
        kind: WireKind::Ideal,
    });
    pruned_graph.wires.push(Wire {
        id: "__mm_w_pos".to_string(),
        from: TerminalRef::new("__mm_vtest", "pos"),
        to: probe_pos.clone(),
        kind: WireKind::Ideal,
    });

    let solution = solve_dc(&pruned_graph, &config.solver);
    if !solution.converged {
        return ImpedanceMeasurementResult {
            valid: false,
            mode,
            resistance_ohms: None,
            continuity: None,
            is_open_circuit: false,
            is_short_circuit: false,
            contains_nonlinear,
            test_voltage_v: config.test_voltage_v,
            test_current_a: None,
            rejection_reason: Some(
                "MNA test excitation failed to converge during isolated impedance measurement."
                    .into(),
            ),
            note: None,
            diagnostics: solution.diagnostics,
        };
    }

    let i_test = match solution.component_states.get("__mm_vtest") {
        Some(ComponentOperatingState::VoltageSource {
            delivered_current_a,
            ..
        }) => *delivered_current_a,
        _ => {
            return ImpedanceMeasurementResult {
                valid: false,
                mode,
                resistance_ohms: None,
                continuity: None,
                is_open_circuit: false,
                is_short_circuit: false,
                contains_nonlinear,
                test_voltage_v: config.test_voltage_v,
                test_current_a: None,
                rejection_reason: Some(
                    "Internal test source current was unavailable after MNA solve.".into(),
                ),
                note: None,
                diagnostics: solution.diagnostics,
            };
        }
    };

    let note = if contains_nonlinear {
        Some(format!(
            "Network contains nonlinear semiconductor junctions (Diode/LED); reported value is effective resistance at {:.2} V test excitation.",
            config.test_voltage_v
        ))
    } else {
        None
    };

    // Open-circuit / G_min leakage guard: any resistance >= 100 MOhm (I <= 10 nA at 1V) is OL.
    let is_open = !i_test.is_finite() || i_test <= 1e-10;
    if is_open {
        let continuity = match mode {
            MeasurementMode::ContinuityDeenergized => Some(false),
            _ => None,
        };
        return ImpedanceMeasurementResult {
            valid: true,
            mode,
            resistance_ohms: None,
            continuity,
            is_open_circuit: true,
            is_short_circuit: false,
            contains_nonlinear,
            test_voltage_v: config.test_voltage_v,
            test_current_a: Some(i_test),
            rejection_reason: None,
            note,
            diagnostics: solution.diagnostics,
        };
    }

    let r_eq = config.test_voltage_v / i_test;
    let is_short = r_eq <= 1e-4;
    let continuity = match mode {
        MeasurementMode::ContinuityDeenergized => Some(r_eq <= config.continuity_threshold_ohms),
        _ => None,
    };

    ImpedanceMeasurementResult {
        valid: true,
        mode,
        resistance_ohms: Some(r_eq),
        continuity,
        is_open_circuit: false,
        is_short_circuit: is_short,
        contains_nonlinear,
        test_voltage_v: config.test_voltage_v,
        test_current_a: Some(i_test),
        rejection_reason: None,
        note,
        diagnostics: solution.diagnostics,
    }
}
