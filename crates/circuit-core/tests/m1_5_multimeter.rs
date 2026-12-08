use circuit_core::{
    measure_impedance, BreadboardKind, CircuitGraph, Component, ComponentKind, DiodeModelParams,
    MeasurementMode, MultimeterConfig, TerminalRef, Wire, WireKind,
};

fn ideal_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Ideal,
    }
}

#[test]
fn single_resistor_isolated_even_with_source_present_in_schematic() {
    // 5V source is connected to breadboard rails, while a 220 Ohm resistor sits on strips.
    // Disabling sources isolates the supply so ohmmeter reads exact 220 Ohm.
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
                "bb",
                ComponentKind::Breadboard {
                    kind: BreadboardKind::Bb400,
                    profile: None,
                },
            ),
            Component::new(
                "r1",
                ComponentKind::Resistor {
                    resistance_ohms: 220.0,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w_vpos", "v1", "pos", "bb", "T+:1"),
            ideal_wire("w_vgnd", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w_gndbb", "gnd", "gnd", "bb", "T-:1"),
            ideal_wire("w_ra", "r1", "a", "bb", "e:5"),
            ideal_wire("w_rb", "r1", "b", "bb", "e:10"),
        ],
    };

    let res = measure_impedance(
        &graph,
        &TerminalRef::new("bb", "a:5"),
        &TerminalRef::new("bb", "b:10"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig::default(),
    );
    assert!(res.valid, "Expected valid measurement: {:?}", res);
    assert!(!res.is_open_circuit);
    let ohms = res.resistance_ohms.expect("resistance present");
    assert!((ohms - 220.0).abs() < 1e-3, "got {ohms}");
}

#[test]
fn series_parallel_network_and_wheatstone_bridge_match_thevenin_resistance() {
    // R1 = 100 in series with (R2 = 200 || R3 = 200) -> 100 + 100 = 200 Ohm
    let sp_graph = CircuitGraph {
        components: vec![
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("r2", ComponentKind::Resistor { resistance_ohms: 200.0 }),
            Component::new("r3", ComponentKind::Resistor { resistance_ohms: 200.0 }),
        ],
        wires: vec![
            ideal_wire("w1", "r1", "b", "r2", "a"),
            ideal_wire("w2", "r1", "b", "r3", "a"),
            ideal_wire("w3", "r2", "b", "r3", "b"),
        ],
    };
    let sp_res = measure_impedance(
        &sp_graph,
        &TerminalRef::new("r1", "a"),
        &TerminalRef::new("r2", "b"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig::default(),
    );
    assert!(sp_res.valid);
    assert!((sp_res.resistance_ohms.unwrap() - 200.0).abs() < 1e-4);

    // Balanced Wheatstone bridge with 100 Ohm on all 4 arms and 470 Ohm bridge -> R_eq = 100 Ohm
    let bridge = CircuitGraph {
        components: vec![
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("r2", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("r3", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("r4", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("rb", ComponentKind::Resistor { resistance_ohms: 470.0 }),
        ],
        wires: vec![
            ideal_wire("w_top1", "r1", "a", "r2", "a"),
            ideal_wire("w_mid_l", "r1", "b", "r3", "a"),
            ideal_wire("w_mid_r", "r2", "b", "r4", "a"),
            ideal_wire("w_br_l", "rb", "a", "r1", "b"),
            ideal_wire("w_br_r", "rb", "b", "r2", "b"),
            ideal_wire("w_bot", "r3", "b", "r4", "b"),
        ],
    };
    let br_res = measure_impedance(
        &bridge,
        &TerminalRef::new("r1", "a"),
        &TerminalRef::new("r3", "b"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig::default(),
    );
    assert!(br_res.valid);
    assert!((br_res.resistance_ohms.unwrap() - 100.0).abs() < 1e-4);
}

#[test]
fn open_circuit_and_continuity_modes_and_nonlinear_note() {
    let graph = CircuitGraph {
        components: vec![
            Component::new(
                "sw",
                ComponentKind::SpstSwitch {
                    closed: true,
                    r_on_ohms: 0.05,
                },
            ),
            Component::new(
                "sw_open",
                ComponentKind::SpstSwitch {
                    closed: false,
                    r_on_ohms: 0.05,
                },
            ),
            Component::new("r_hi", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("led1", ComponentKind::Led { params: DiodeModelParams::red_led() }),
        ],
        wires: vec![],
    };

    // Closed switch -> Continuity = true
    let cont_closed = measure_impedance(
        &graph,
        &TerminalRef::new("sw", "a"),
        &TerminalRef::new("sw", "b"),
        MeasurementMode::ContinuityDeenergized,
        &MultimeterConfig::default(),
    );
    assert!(cont_closed.valid);
    assert_eq!(cont_closed.continuity, Some(true));
    assert!((cont_closed.resistance_ohms.unwrap() - 0.05).abs() < 1e-4);

    // 1k Ohm resistor -> Continuity = false (threshold 50 Ohm)
    let cont_1k = measure_impedance(
        &graph,
        &TerminalRef::new("r_hi", "a"),
        &TerminalRef::new("r_hi", "b"),
        MeasurementMode::ContinuityDeenergized,
        &MultimeterConfig::default(),
    );
    assert!(cont_1k.valid);
    assert_eq!(cont_1k.continuity, Some(false));

    // Open switch -> OL & continuity = false
    let open_res = measure_impedance(
        &graph,
        &TerminalRef::new("sw_open", "a"),
        &TerminalRef::new("sw_open", "b"),
        MeasurementMode::ContinuityDeenergized,
        &MultimeterConfig::default(),
    );
    assert!(open_res.valid);
    assert!(open_res.is_open_circuit);
    assert_eq!(open_res.resistance_ohms, None);
    assert_eq!(open_res.continuity, Some(false));

    // Nonlinear LED triggers explanatory note
    let led_res = measure_impedance(
        &graph,
        &TerminalRef::new("led1", "anode"),
        &TerminalRef::new("led1", "cathode"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig::default(),
    );
    assert!(led_res.valid);
    assert!(led_res.contains_nonlinear);
    assert!(led_res.note.is_some());
}

#[test]
fn rejects_energized_shorted_and_invalid_probes() {
    let graph = CircuitGraph {
        components: vec![Component::new(
            "r1",
            ComponentKind::Resistor {
                resistance_ohms: 330.0,
            },
        )],
        wires: vec![],
    };

    // Energized rejection
    let energized = measure_impedance(
        &graph,
        &TerminalRef::new("r1", "a"),
        &TerminalRef::new("r1", "b"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig {
            circuit_energized: true,
            ..MultimeterConfig::default()
        },
    );
    assert!(!energized.valid);
    assert!(energized
        .rejection_reason
        .unwrap()
        .to_lowercase()
        .contains("energized"));

    // Same terminal rejection
    let same = measure_impedance(
        &graph,
        &TerminalRef::new("r1", "a"),
        &TerminalRef::new("r1", "a"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig::default(),
    );
    assert!(!same.valid);
    assert!(same.rejection_reason.unwrap().contains("same terminal"));

    // Invalid pin rejection
    let bad_pin = measure_impedance(
        &graph,
        &TerminalRef::new("r1", "missing_pin"),
        &TerminalRef::new("r1", "b"),
        MeasurementMode::ResistanceIsolated,
        &MultimeterConfig::default(),
    );
    assert!(!bad_pin.valid);
}
