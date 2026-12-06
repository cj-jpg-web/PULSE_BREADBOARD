use circuit_core::{
    breadboard_internal_group_for_profile, solve_dc, BreadboardKind, BreadboardProfile,
    CircuitGraph, Component, ComponentKind, ComponentOperatingState, IntegrationMethod,
    ParameterUpdate, RailSegmentation, SolverConfig, TerminalRef, TransientSession, Wire, WireKind,
};
use std::collections::BTreeMap;

fn ideal_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Ideal,
    }
}

#[test]
fn breadboard_profiles_support_continuous_split_segmented_and_custom_groups() {
    let mut overrides = BTreeMap::new();
    overrides.insert(
        "T+".to_string(),
        RailSegmentation::Segments {
            ranges: vec![(1, 20), (21, 40), (41, 63)],
        },
    );
    let profile = BreadboardProfile {
        columns: 63,
        rail_segmentation: RailSegmentation::Continuous,
        rail_overrides: overrides,
        custom_groups: vec![vec!["j:10".to_string(), "a:10".to_string()]],
    };

    // T- follows Continuous default across cols 1 and 60
    assert_eq!(
        breadboard_internal_group_for_profile("bb", &profile, "T-:1"),
        breadboard_internal_group_for_profile("bb", &profile, "T-:60")
    );
    // T+ has 3 independent segments
    assert_ne!(
        breadboard_internal_group_for_profile("bb", &profile, "T+:10"),
        breadboard_internal_group_for_profile("bb", &profile, "T+:25")
    );
    assert_ne!(
        breadboard_internal_group_for_profile("bb", &profile, "T+:25"),
        breadboard_internal_group_for_profile("bb", &profile, "T+:50")
    );

    // Custom internal group bridges j:10 and a:10 inside compile_graph
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "bb",
                ComponentKind::Breadboard {
                    kind: BreadboardKind::Bb830,
                    profile: Some(profile),
                },
            ),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 6.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "r1",
                ComponentKind::Resistor {
                    resistance_ohms: 300.0,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "bb", "j:10"),
            ideal_wire("w2", "r1", "a", "bb", "a:10"),
            ideal_wire("w3", "r1", "b", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert!((sol.terminal_voltages["r1:a"] - 6.0).abs() < 1e-12);
    assert!(matches!(
        sol.component_states["r1"],
        ComponentOperatingState::Resistor { current_a, .. } if (current_a - 0.02).abs() < 1e-12
    ));
}

#[test]
fn live_parameter_update_preserves_capacitor_voltage_and_updates_tau() {
    // 5 V -> R1 (1 kOhm) -> C1 (100 uF) -> GND
    // Charge for 50 ms (tau1 = 100 ms), then change R1 -> 2 kOhm (tau2 = 200 ms)
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "r1",
                ComponentKind::Resistor {
                    resistance_ohms: 1000.0,
                },
            ),
            Component::new(
                "c1",
                ComponentKind::Capacitor {
                    capacitance_f: 100e-6,
                    initial_voltage_v: 0.0,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "c1", "pos"),
            ideal_wire("w3", "c1", "neg", "gnd", "gnd"),
        ],
    };

    let mut session = TransientSession::new(
        &graph,
        IntegrationMethod::Trapezoidal,
        SolverConfig::default(),
    );
    let batch1 = session.run_batch(50, 0.001, 50).unwrap();
    let v_before = batch1.latest_sample.capacitor_voltages["c1"];
    let expected_50ms = 5.0 * (1.0 - (-0.05_f64 / 0.1).exp());
    assert!((v_before - expected_50ms).abs() < 1e-4);

    // Double R1 to 2 kOhm live: V_C must stay v_before, and I_C must halve immediately!
    let outcome = session
        .update_parameter("r1", ParameterUpdate::Resistance { resistance_ohms: 2000.0 })
        .unwrap();
    assert_eq!(outcome.reconciliation.preserved_capacitors, vec!["c1"]);
    assert!(outcome.reconciliation.removed_capacitors.is_empty());
    let v_after_update = outcome.sample.capacitor_voltages["c1"];
    let i_after_update = outcome.sample.branch_currents["c1"];
    assert!((v_after_update - v_before).abs() < 1e-12);
    assert!((i_after_update - (5.0 - v_before) / 2000.0).abs() < 1e-12);

    // Run 100 ms more with tau2 = 200 ms: Vc(t0 + dt) = 5 - (5 - Vc(t0)) * exp(-0.1 / 0.2)
    let batch2 = session.run_batch(100, 0.001, 20).unwrap();
    let v_final = batch2.latest_sample.capacitor_voltages["c1"];
    let exact_final = 5.0 - (5.0 - v_before) * (-0.1_f64 / 0.2).exp();
    assert!((v_final - exact_final).abs() < 1e-4);
    assert_eq!(batch2.waveform_samples.len(), 20);
}

#[test]
fn reconcile_graph_purges_removed_capacitor_and_reset_is_reproducible() {
    let base_graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new(
                "c1",
                ComponentKind::Capacitor {
                    capacitance_f: 100e-6,
                    initial_voltage_v: 0.0,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "c1", "pos"),
            ideal_wire("w3", "c1", "neg", "gnd", "gnd"),
        ],
    };

    let mut s1 = TransientSession::new(
        &base_graph,
        IntegrationMethod::BackwardEuler,
        SolverConfig::default(),
    );
    let mut s2 = TransientSession::new(
        &base_graph,
        IntegrationMethod::BackwardEuler,
        SolverConfig::default(),
    );

    let r1 = s1.run_batch(25, 0.001, 25).unwrap();
    let r2 = s2.run_batch(25, 0.001, 25).unwrap();
    assert_eq!(r1.latest_sample, r2.latest_sample);

    // Reset returns cleanly to t=0 and reproduces identical trajectory
    s1.reset().unwrap();
    assert_eq!(s1.current_time_s(), 0.0);
    assert_eq!(s1.capacitor_states()["c1"].voltage_v, 0.0);
    let r1_again = s1.run_batch(25, 0.001, 25).unwrap();
    assert_eq!(r1_again.latest_sample, r2.latest_sample);

    // Remove c1 and add c2 in its place -> c1 purged, c2 reported reinitialized
    let swapped_graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new(
                "c2",
                ComponentKind::Capacitor {
                    capacitance_f: 47e-6,
                    initial_voltage_v: 1.5,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "c2", "pos"),
            ideal_wire("w3", "c2", "neg", "gnd", "gnd"),
        ],
    };

    let rec = s1.reconcile_graph(swapped_graph).unwrap();
    assert!(rec.reconciliation.preserved_capacitors.is_empty());
    assert_eq!(rec.reconciliation.removed_capacitors, vec!["c1"]);
    assert_eq!(rec.reconciliation.reinitialized_capacitors, vec!["c2"]);
    assert!(!s1.capacitor_states().contains_key("c1"));
    assert!((s1.capacitor_states()["c2"].voltage_v - 1.5).abs() < 1e-12);
}
