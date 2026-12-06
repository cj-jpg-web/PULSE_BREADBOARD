use circuit_core::{
    evaluate_junction, run_transient, solve_dc, verify_kcl_kvl, BreadboardKind, CircuitGraph,
    Component, ComponentKind, DiagnosticCode, DiodeModelParams, IntegrationMethod, SolverConfig,
    TerminalRef, TransientConfig, TransientSession, Wire, WireKind,
};

fn ideal_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Ideal,
    }
}

fn resistive_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str, resistance_ohms: f64) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Resistive { resistance_ohms },
    }
}

fn probe_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::CurrentProbe,
    }
}

fn assert_kcl_kvl(graph: &CircuitGraph, sol: &circuit_core::DcSolution, tol_a: f64, tol_v: f64) {
    let report = verify_kcl_kvl(graph, sol);
    assert!(
        report.max_kcl_error_a <= tol_a,
        "KCL error {:.3e} A exceeded tolerance {:.3e} A",
        report.max_kcl_error_a,
        tol_a
    );
    assert!(
        report.max_kvl_error_v <= tol_v,
        "KVL error {:.3e} V exceeded tolerance {:.3e} V",
        report.max_kvl_error_v,
        tol_v
    );
}

#[test]
fn benchmark_01_voltage_divider() {
    // 10 V -> R1 (1 kOhm) -> V_out -> R2 (2 kOhm) -> GND
    // Analytical: V_out = 10 * 2000 / 3000 = 20/3 V, I = 10 / 3000 A
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 10.0,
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
                "r2",
                ComponentKind::Resistor {
                    resistance_ohms: 2000.0,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w1", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w2", "v1", "pos", "r1", "a"),
            ideal_wire("w3", "r1", "b", "r2", "a"),
            ideal_wire("w4", "r2", "b", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert_kcl_kvl(&graph, &sol, 1e-12, 1e-12);

    let v_out = sol.terminal_voltages["r2:a"];
    let expected_v = 20.0 / 3.0;
    let i_div = sol.branch_currents["r1"];
    let expected_i = 10.0 / 3000.0;

    println!(
        "[Benchmark 01 Voltage Divider] V_out={v_out:.9} V (expected {expected_v:.9} V), I={i_div:.9} A (expected {expected_i:.9} A)"
    );
    assert!((v_out - expected_v).abs() < 1e-12);
    assert!((i_div - expected_i).abs() < 1e-12);
    assert!((sol.branch_currents["v1"] - expected_i).abs() < 1e-12);
}

#[test]
fn benchmark_02_series_resistors() {
    // 12 V -> 100 -> 200 -> 300 -> GND (R_total = 600 Ohm, I = 0.02 A)
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("r2", ComponentKind::Resistor { resistance_ohms: 200.0 }),
            Component::new("r3", ComponentKind::Resistor { resistance_ohms: 300.0 }),
        ],
        wires: vec![
            ideal_wire("w1", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w2", "v1", "pos", "r1", "a"),
            ideal_wire("w3", "r1", "b", "r2", "a"),
            ideal_wire("w4", "r2", "b", "r3", "a"),
            ideal_wire("w5", "r3", "b", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert_kcl_kvl(&graph, &sol, 1e-12, 1e-12);

    let v_12 = sol.terminal_voltages["r2:a"];
    let v_23 = sol.terminal_voltages["r3:a"];
    let i_ser = sol.branch_currents["v1"];

    println!(
        "[Benchmark 02 Series Resistors] I={i_ser:.9} A (expected 0.02), V12={v_12:.9} V (expected 10.0), V23={v_23:.9} V (expected 6.0)"
    );
    assert!((i_ser - 0.02).abs() < 1e-12);
    assert!((v_12 - 10.0).abs() < 1e-12);
    assert!((v_23 - 6.0).abs() < 1e-12);
}

#[test]
fn benchmark_03_parallel_resistors() {
    // 12 V across 100 || 200 || 300 Ohm -> I1=0.12 A, I2=0.06 A, I3=0.04 A, Itot=0.22 A
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new("r2", ComponentKind::Resistor { resistance_ohms: 200.0 }),
            Component::new("r3", ComponentKind::Resistor { resistance_ohms: 300.0 }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1a", "v1", "pos", "r1", "a"),
            ideal_wire("w2a", "v1", "pos", "r2", "a"),
            ideal_wire("w3a", "v1", "pos", "r3", "a"),
            ideal_wire("w1b", "r1", "b", "gnd", "gnd"),
            ideal_wire("w2b", "r2", "b", "gnd", "gnd"),
            ideal_wire("w3b", "r3", "b", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert_kcl_kvl(&graph, &sol, 1e-12, 1e-12);

    println!(
        "[Benchmark 03 Parallel Resistors] I1={:.6} A, I2={:.6} A, I3={:.6} A, Itot={:.6} A",
        sol.branch_currents["r1"],
        sol.branch_currents["r2"],
        sol.branch_currents["r3"],
        sol.branch_currents["v1"]
    );
    assert!((sol.branch_currents["r1"] - 0.12).abs() < 1e-12);
    assert!((sol.branch_currents["r2"] - 0.06).abs() < 1e-12);
    assert!((sol.branch_currents["r3"] - 0.04).abs() < 1e-12);
    assert!((sol.branch_currents["v1"] - 0.22).abs() < 1e-12);
}

#[test]
fn benchmark_04_resistor_bridge_network() {
    // Unbalanced Wheatstone Bridge: Vs = 10 V
    // Top node A = 10 V, left node B, right node C, bottom = GND
    // R1(A-B)=1k, R2(B-GND)=2k, R3(A-C)=3k, R4(C-GND)=4k, R5(B-C)=500
    // Exact nodal equations at B and C:
    //   (1/1000 + 1/2000 + 1/500)*Vb - (1/500)*Vc = 10/1000 => 3.5e-3*Vb - 2e-3*Vc = 0.01
    //   -(1/500)*Vb + (1/3000 + 1/4000 + 1/500)*Vc = 10/3000 => -2e-3*Vb + (31/12000)*Vc = 1/300
    // Solving 2x2:
    //   det = 3.5e-3 * (31/12000) - 4e-6 = 9.041666666666667e-6 - 4e-6 = 5.041666666666667e-6 = 121/24_000_000
    //   Vb = (0.01*(31/12000) + 2e-3*(1/300)) / det = (31/1_200_000 + 1/150_000) / (121/24_000_000)
    //      = (39/1_200_000) / (121/24_000_000) = 780 / 121 V = 6.446280991735537 V
    //   Vc = (3.5e-3*(1/300) + 0.01*2e-3) / det = (7/600_000 + 12/600_000) / (121/24_000_000)
    //      = (19/600_000) / (121/24_000_000) = 760 / 121 V = 6.280991735537190 V
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 10.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("r2", ComponentKind::Resistor { resistance_ohms: 2000.0 }),
            Component::new("r3", ComponentKind::Resistor { resistance_ohms: 3000.0 }),
            Component::new("r4", ComponentKind::Resistor { resistance_ohms: 4000.0 }),
            Component::new("r5", ComponentKind::Resistor { resistance_ohms: 500.0 }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "v1", "pos", "r3", "a"),
            ideal_wire("w3", "r1", "b", "r2", "a"),
            ideal_wire("w4", "r1", "b", "r5", "a"),
            ideal_wire("w5", "r3", "b", "r4", "a"),
            ideal_wire("w6", "r3", "b", "r5", "b"),
            ideal_wire("w7", "r2", "b", "gnd", "gnd"),
            ideal_wire("w8", "r4", "b", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert_kcl_kvl(&graph, &sol, 1e-12, 1e-12);

    let vb = sol.terminal_voltages["r1:b"];
    let vc = sol.terminal_voltages["r3:b"];
    let exp_vb = 780.0 / 121.0;
    let exp_vc = 760.0 / 121.0;
    let i_bridge = sol.branch_currents["r5"];
    let exp_ib = (exp_vb - exp_vc) / 500.0;

    println!(
        "[Benchmark 04 Wheatstone Bridge] Vb={vb:.9} V (exp {exp_vb:.9}), Vc={vc:.9} V (exp {exp_vc:.9}), I_bridge={i_bridge:.9} A (exp {exp_ib:.9})"
    );
    assert!((vb - exp_vb).abs() < 1e-11);
    assert!((vc - exp_vc).abs() < 1e-11);
    assert!((i_bridge - exp_ib).abs() < 1e-12);
}

#[test]
fn benchmark_05_multiple_voltage_sources() {
    // V1 = 12 V (neg=GND) -> R1 (1k) -> Vx -> R2 (2k) -> V2 (5 V, neg=GND)
    // and Vx -> R3 (4k) -> GND
    // KCL at Vx: (Vx - 12)/1000 + (Vx - 5)/2000 + Vx/4000 = 0
    // Multiply by 4000: 4(Vx-12) + 2(Vx-5) + Vx = 0 => 7*Vx = 58 => Vx = 58/7 V
    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "v2",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("r2", ComponentKind::Resistor { resistance_ohms: 2000.0 }),
            Component::new("r3", ComponentKind::Resistor { resistance_ohms: 4000.0 }),
        ],
        wires: vec![
            ideal_wire("w0a", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w0b", "v2", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "v2", "pos", "r2", "a"),
            ideal_wire("w3", "r1", "b", "r3", "a"),
            ideal_wire("w4", "r2", "b", "r3", "a"),
            ideal_wire("w5", "r3", "b", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert_kcl_kvl(&graph, &sol, 1e-12, 1e-12);

    let vx = sol.terminal_voltages["r3:a"];
    let exp_vx = 58.0 / 7.0;
    println!("[Benchmark 05 Multi-Source] Vx={vx:.9} V (exp {exp_vx:.9} V)");
    assert!((vx - exp_vx).abs() < 1e-11);
    assert!((sol.branch_currents["v1"] - (12.0 - exp_vx) / 1000.0).abs() < 1e-12);
    assert!((sol.branch_currents["v2"] - (5.0 - exp_vx) / 2000.0).abs() < 1e-12);
}

#[test]
fn benchmark_06_open_circuit() {
    // 5 V -> open SPST switch -> 220 Ohm -> LED -> GND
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
                "sw1",
                ComponentKind::SpstSwitch {
                    closed: false,
                    r_on_ohms: 0.01,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 220.0 }),
            Component::new("led1", ComponentKind::Led { params: DiodeModelParams::red_led() }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "sw1", "a"),
            ideal_wire("w2", "sw1", "b", "r1", "a"),
            ideal_wire("w3", "r1", "b", "led1", "anode"),
            ideal_wire("w4", "led1", "cathode", "gnd", "gnd"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(sol.converged);
    assert_kcl_kvl(&graph, &sol, 1e-12, 1e-12);
    assert!(sol
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::OpenBranch));
    assert!(sol.branch_currents["v1"].abs() < 1e-12);
    assert!(sol.branch_currents["r1"].abs() < 1e-12);
    assert!(sol.branch_currents["led1"].abs() < 1e-12);
    assert!(sol.terminal_voltages["r1:a"].abs() < 1e-12);
}

#[test]
fn benchmark_07_floating_node() {
    // Case A: Ground exists, but R2+R3 form an isolated floating island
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
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("r_iso1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("r_iso2", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "gnd", "gnd"),
            ideal_wire("w3", "r_iso1", "b", "r_iso2", "a"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(!sol.converged);
    assert!(sol
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::FloatingNode));

    // Case B: Missing Ground entirely
    let no_gnd = CircuitGraph {
        components: vec![
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
        ],
        wires: vec![
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "v1", "neg", "r1", "b"),
        ],
    };
    let sol_no_gnd = solve_dc(&no_gnd, &SolverConfig::default());
    assert!(!sol_no_gnd.converged);
    assert!(sol_no_gnd
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::FloatingNode));
}

#[test]
fn benchmark_08_direct_short_circuit() {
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
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w_short", "v1", "pos", "v1", "neg"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(!sol.converged);
    assert!(sol
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::DirectShortCircuit));
}

#[test]
fn benchmark_09_conflicting_voltage_constraints() {
    // Parallel 5 V and 10 V ideal sources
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
                "v2",
                ComponentKind::VoltageSource {
                    voltage_v: 10.0,
                    internal_resistance_ohms: None,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v2", "neg", "gnd", "gnd"),
            ideal_wire("w2", "v1", "pos", "v2", "pos"),
        ],
    };

    let sol = solve_dc(&graph, &SolverConfig::default());
    assert!(!sol.converged);
    assert!(sol
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::InconsistentVoltageConstraint));
}

#[test]
fn benchmark_10_rc_charging_backward_euler_and_trapezoidal() {
    // Vs = 5.0 V, R = 1 kOhm, C = 100 uF (tau = 0.1 s), Vc(0) = 0 V
    // Analytical: Vc(t) = 5 * (1 - exp(-t / 0.1))
    let r = 1000.0;
    let c = 100e-6;
    let tau = r * c;
    let vs = 5.0;

    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: vs,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: r }),
            Component::new(
                "c1",
                ComponentKind::Capacitor {
                    capacitance_f: c,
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

    // Backward Euler: dt = 0.5 ms (dt/tau = 0.005), 1000 steps -> t = 0.5 s (5*tau)
    let be = run_transient(
        &graph,
        &TransientConfig {
            dt_s: 0.0005,
            steps: 1000,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(be.converged);
    let max_be_err = be
        .samples
        .iter()
        .map(|s| {
            let exact = vs * (1.0 - (-s.time_s / tau).exp());
            (s.capacitor_voltages["c1"] - exact).abs()
        })
        .fold(0.0_f64, f64::max);
    let be_tau = &be.samples[200]; // t = 0.1 s = tau
    let exact_tau = vs * (1.0 - (-1.0_f64).exp());
    println!(
        "[Benchmark 10a RC Charging BE dt=0.5ms] Vc(tau)={:.6} V (exact {exact_tau:.6} V), max_err={max_be_err:.6} V",
        be_tau.capacitor_voltages["c1"]
    );
    assert!(max_be_err < 0.0125, "BE max error {max_be_err} V >= 12.5 mV");

    // Trapezoidal: dt = 1.0 ms (dt/tau = 0.01), 500 steps -> t = 0.5 s (5*tau)
    let trap = run_transient(
        &graph,
        &TransientConfig {
            dt_s: 0.001,
            steps: 500,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    assert!(trap.converged);
    let max_trap_err = trap
        .samples
        .iter()
        .map(|s| {
            let exact = vs * (1.0 - (-s.time_s / tau).exp());
            (s.capacitor_voltages["c1"] - exact).abs()
        })
        .fold(0.0_f64, f64::max);
    let trap_tau = &trap.samples[100]; // t = 0.1 s = tau
    println!(
        "[Benchmark 10b RC Charging Trap dt=1.0ms] Vc(tau)={:.6} V (exact {exact_tau:.6} V), max_err={max_trap_err:.6} V",
        trap_tau.capacitor_voltages["c1"]
    );
    assert!(max_trap_err < 0.0005, "Trap max error {max_trap_err} V >= 0.5 mV");
}

#[test]
fn benchmark_11_rc_discharging_and_state_preservation() {
    // Vc(0) = 5.0 V discharging into R = 1 kOhm, C = 100 uF (tau = 0.1 s)
    // Analytical: Vc(t) = 5.0 * exp(-t / 0.1)
    let r = 1000.0;
    let c = 100e-6;
    let tau = r * c;
    let v0 = 5.0;

    let graph = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: r }),
            Component::new(
                "c1",
                ComponentKind::Capacitor {
                    capacitance_f: c,
                    initial_voltage_v: v0,
                },
            ),
        ],
        wires: vec![
            ideal_wire("w1", "c1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "gnd", "gnd"),
            ideal_wire("w3", "c1", "neg", "gnd", "gnd"),
        ],
    };

    let trap = run_transient(
        &graph,
        &TransientConfig {
            dt_s: 0.001,
            steps: 500,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    assert!(trap.converged);
    // Verify consistent initial capacitor discharge current I_C(0) = -5 mA
    assert!((trap.samples[0].branch_currents["c1"] - (-0.005)).abs() < 1e-12);

    let max_trap_err = trap
        .samples
        .iter()
        .map(|s| {
            let exact = v0 * (-s.time_s / tau).exp();
            (s.capacitor_voltages["c1"] - exact).abs()
        })
        .fold(0.0_f64, f64::max);
    let exact_tau = v0 * (-1.0_f64).exp();
    println!(
        "[Benchmark 11 RC Discharging Trap dt=1.0ms] Vc(tau)={:.6} V (exact {exact_tau:.6} V), max_err={max_trap_err:.6} V",
        trap.samples[100].capacitor_voltages["c1"]
    );
    assert!(max_trap_err < 0.0005);

    // Also test step-by-step TransientSession state preservation across variable timesteps
    let mut session = TransientSession::new(
        &graph,
        IntegrationMethod::BackwardEuler,
        SolverConfig::default(),
    );
    assert!(session.is_valid());
    let s1 = session.step(0.0005).unwrap();
    let s2 = session.step(0.0005).unwrap();
    assert!((session.current_time_s() - 0.001).abs() < 1e-12);
    assert!(s2.capacitor_voltages["c1"] < s1.capacitor_voltages["c1"]);
    assert!(s1.capacitor_voltages["c1"] < v0);
}

#[test]
fn benchmark_12_and_13_led_220_vs_1k_operating_point_shift() {
    // Prove changing R from 220 Ohm to 1 kOhm shifts the nonlinear LED forward voltage V_LED
    // and satisfies the exact Shockley + Rs equation (never hardcoded 1.9 V!).
    let params = DiodeModelParams::red_led();

    let build_led_circuit = |r_ohms: f64| CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: r_ohms }),
            Component::new("led1", ComponentKind::Led { params }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "led1", "anode"),
            ideal_wire("w3", "led1", "cathode", "gnd", "gnd"),
        ],
    };

    let g220 = build_led_circuit(220.0);
    let sol220 = solve_dc(&g220, &SolverConfig::default());
    assert!(sol220.converged);
    assert_kcl_kvl(&g220, &sol220, 1e-9, 1e-9);

    let g1k = build_led_circuit(1000.0);
    let sol1k = solve_dc(&g1k, &SolverConfig::default());
    assert!(sol1k.converged);
    assert_kcl_kvl(&g1k, &sol1k, 1e-9, 1e-9);

    let v_led_220 = sol220.terminal_voltages["led1:anode"];
    let i_220 = sol220.branch_currents["led1"];
    let vj_220 = sol220.diode_junction_voltages["led1"];
    let eval_220 = evaluate_junction(&params, vj_220);

    let v_led_1k = sol1k.terminal_voltages["led1:anode"];
    let i_1k = sol1k.branch_currents["led1"];
    let vj_1k = sol1k.diode_junction_voltages["led1"];
    let eval_1k = evaluate_junction(&params, vj_1k);

    println!(
        "[Benchmark 12 LED 220 Ohm] V_led={v_led_220:.6} V (Vj={vj_220:.6} V), I={:.4} mA, iters={}",
        i_220 * 1e3,
        sol220.newton_iterations
    );
    println!(
        "[Benchmark 13 LED 1k Ohm]  V_led={v_led_1k:.6} V (Vj={vj_1k:.6} V), I={:.4} mA, iters={}",
        i_1k * 1e3,
        sol1k.newton_iterations
    );

    // Constitutive equation checks
    assert!((i_220 - eval_220.current_a).abs() < 1e-9);
    assert!((v_led_220 - (vj_220 + i_220 * params.rs_ohms)).abs() < 1e-9);
    assert!((5.0 - v_led_220 - 220.0 * i_220).abs() < 1e-9);

    assert!((i_1k - eval_1k.current_a).abs() < 1e-9);
    assert!((v_led_1k - (vj_1k + i_1k * params.rs_ohms)).abs() < 1e-9);
    assert!((5.0 - v_led_1k - 1000.0 * i_1k).abs() < 1e-9);

    // Genuine nonlinear operating point shift check
    assert!(
        v_led_1k < v_led_220 - 0.05,
        "Expected V_led(1k)={} < V_led(220)={} by >50 mV due to Shockley + Rs",
        v_led_1k,
        v_led_220
    );
    assert!(i_220 > i_1k * 3.0);
}

#[test]
fn benchmark_14_wire_currents_and_breadboard_topology() {
    // A. Selective CurrentProbe on series breadboard jumper + breadboard ravine & split rail isolation
    let graph_bb = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "bb1",
                ComponentKind::Breadboard {
                    kind: BreadboardKind::Bb400,
                    profile: None,
                },
            ),
            Component::new(
                "bb2",
                ComponentKind::Breadboard {
                    kind: BreadboardKind::Bb830,
                    profile: None,
                },
            ),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 9.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 300.0 }),
            // Verify Bb830 right-half rail stays isolated unless bridged: connect r_right across col 40 top/bot
        ],
        wires: vec![
            ideal_wire("w_gnd", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w_rail_gnd", "bb1", "T-:2", "gnd", "gnd"),
            // Feed V1+ into bb1:j:5; place CurrentProbe jumper from bb1:f:5 -> bb1:e:5 (across center ravine!)
            ideal_wire("w_vpos", "v1", "pos", "bb1", "j:5"),
            probe_wire("w_probe_ravine", "bb1", "f:5", "bb1", "e:5"),
            // Seat R1 from bb1:a:5 to bb1:T-:10
            ideal_wire("w_r1a", "r1", "a", "bb1", "a:5"),
            ideal_wire("w_r1b", "r1", "b", "bb1", "T-:10"),
        ],
    };

    let sol_bb = solve_dc(&graph_bb, &SolverConfig::default());
    assert!(sol_bb.converged);
    assert_kcl_kvl(&graph_bb, &sol_bb, 1e-12, 1e-12);
    // I = 9.0 / 300.0 = 0.03 A flowing across the ravine probe
    assert!((sol_bb.wire_currents["w_probe_ravine"] - 0.03).abs() < 1e-12);

    // B. Parallel resistive wires split current strictly by conductance ratio (0.05 Ohm vs 0.10 Ohm -> 2:1)
    let graph_parallel_wires = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 10.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_load", ComponentKind::Resistor { resistance_ohms: 100.0 }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            resistive_wire("w_fast", "v1", "pos", "r_load", "a", 0.05),
            resistive_wire("w_slow", "v1", "pos", "r_load", "a", 0.10),
            ideal_wire("w_ret", "r_load", "b", "gnd", "gnd"),
        ],
    };

    let sol_pw = solve_dc(&graph_parallel_wires, &SolverConfig::default());
    assert!(sol_pw.converged);
    assert_kcl_kvl(&graph_parallel_wires, &sol_pw, 1e-12, 1e-12);
    let i_fast = sol_pw.wire_currents["w_fast"];
    let i_slow = sol_pw.wire_currents["w_slow"];
    let i_load = sol_pw.branch_currents["r_load"];
    println!(
        "[Benchmark 14b Parallel Resistive Wires] I_fast={i_fast:.9} A, I_slow={i_slow:.9} A, ratio={:.6}",
        i_fast / i_slow
    );
    assert!((i_fast / i_slow - 2.0).abs() < 1e-12);
    assert!((i_fast + i_slow - i_load).abs() < 1e-12);

    // C. Parallel CurrentProbe loop is rejected explicitly as underdetermined
    let graph_bad_probes = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 100.0 }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            probe_wire("p1", "v1", "pos", "r1", "a"),
            probe_wire("p2", "v1", "pos", "r1", "a"),
            ideal_wire("w_ret", "r1", "b", "gnd", "gnd"),
        ],
    };
    let sol_bad = solve_dc(&graph_bad_probes, &SolverConfig::default());
    assert!(!sol_bad.converged);
    assert!(sol_bad
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::InconsistentVoltageConstraint));
}

#[test]
fn benchmark_15_non_convergence_reported_explicitly() {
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
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 220.0 }),
            Component::new(
                "led1",
                ComponentKind::Led {
                    params: DiodeModelParams::red_led(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "led1", "anode"),
            ideal_wire("w3", "led1", "cathode", "gnd", "gnd"),
        ],
    };

    // Force iteration budget = 1 so Newton-Raphson cannot converge
    let sol = solve_dc(
        &graph,
        &SolverConfig {
            max_newton_iterations: 1,
            ..SolverConfig::default()
        },
    );
    assert!(!sol.converged);
    assert!(sol
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::NonConvergence));
}
