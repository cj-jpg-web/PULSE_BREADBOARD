use circuit_core::{
    evaluate_junction, solve_dc, verify_kcl_kvl, CircuitGraph, Component, ComponentKind,
    ComponentOperatingState, DiagnosticCode, DiodeModelParams, DiodeOperatingRegion, SolverConfig,
    TerminalRef, Wire, WireKind,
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
fn evaluate_junction_c1_continuity_and_bidirectional_symmetry() {
    let params_vec = vec![
        DiodeModelParams::silicon_1n4148_full(),
        DiodeModelParams::zener_5v1(),
        DiodeModelParams::tvs_15v_unidirectional(),
        DiodeModelParams::tvs_15v_bidirectional(),
    ];

    let eps = 1e-7;
    for p in &params_vec {
        let e0 = evaluate_junction(p, 0.0);
        assert!(e0.current_a.abs() < 1e-24, "I(0) must vanish: {e0:?}");
        assert!(e0.conductance_s > 0.0);

        for &vj in &[-25.0, -16.7, -5.1, -1.0, 0.4, 0.85, 5.0, 16.7, 25.0] {
            let e_mid = evaluate_junction(p, vj);
            let e_hi = evaluate_junction(p, vj + eps);
            let e_lo = evaluate_junction(p, vj - eps);
            let num_deriv = (e_hi.current_a - e_lo.current_a) / (2.0 * eps);
            let tol = 1e-4 * e_mid.conductance_s.abs().max(1.0);
            assert!(
                (num_deriv - e_mid.conductance_s).abs() < tol,
                "Derivative mismatch at Vj={vj}: analytic={}, numeric={}",
                e_mid.conductance_s,
                num_deriv
            );
        }
    }

    let bi = DiodeModelParams::tvs_15v_bidirectional();
    for &vj in &[0.5, 5.0, 16.7, 17.5, 22.0] {
        let ep = evaluate_junction(&bi, vj);
        let en = evaluate_junction(&bi, -vj);
        assert!(
            (ep.current_a + en.current_a).abs() < 1e-12,
            "Bidirectional TVS must be odd-symmetric at ±{vj}V"
        );
        assert!(
            (ep.conductance_s - en.conductance_s).abs() < 1e-12,
            "Bidirectional TVS conductance must be even-symmetric at ±{vj}V"
        );
    }
}

#[test]
fn zener_shunt_regulator_line_and_load_regulation_and_cutoff() {
    let zener_params = DiodeModelParams::zener_5v1();

    // Unloaded shunt regulator across +Vin -> 470 Ohm -> dz1 (cathode at regulated node, anode to GND)
    for vin in [8.0_f64, 12.0, 18.0] {
        let g = CircuitGraph {
            components: vec![
                Component::new("gnd", ComponentKind::Ground),
                Component::new(
                    "v1",
                    ComponentKind::VoltageSource {
                        voltage_v: vin,
                        internal_resistance_ohms: None,
                    },
                ),
                Component::new("r_s", ComponentKind::Resistor { resistance_ohms: 470.0 }),
                Component::new("dz1", ComponentKind::ZenerDiode { params: zener_params }),
            ],
            wires: vec![
                ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
                ideal_wire("w1", "v1", "pos", "r_s", "a"),
                ideal_wire("w2", "r_s", "b", "dz1", "cathode"),
                ideal_wire("w3", "dz1", "anode", "gnd", "gnd"),
            ],
        };
        let sol = solve_dc(&g, &SolverConfig::default());
        assert!(sol.converged, "Zener failed to converge at Vin={vin}V");
        let rep = verify_kcl_kvl(&g, &sol);
        assert!(rep.max_kcl_error_a < 1e-10, "KCL={}", rep.max_kcl_error_a);
        assert!(rep.max_kvl_error_v < 1e-10, "KVL={}", rep.max_kvl_error_v);

        let v_reg = sol.terminal_voltages["dz1:cathode"];
        assert!(
            v_reg > 5.05 && v_reg < 5.45,
            "Expected regulated ~5.1-5.3V at Vin={vin}V, got {v_reg}"
        );
        match sol.component_states["dz1"] {
            ComponentOperatingState::ZenerDiode {
                voltage_v,
                junction_voltage_v,
                current_a,
                conducting,
                region,
                ..
            } => {
                assert!(conducting);
                assert_eq!(region, DiodeOperatingRegion::ReverseBreakdown);
                assert!((voltage_v + v_reg).abs() < 1e-12);
                assert!(current_a < -5e-3);
                // Exact constitutive check: Rs + breakdown junction
                let eval = evaluate_junction(&zener_params, junction_voltage_v);
                assert!((eval.current_a - current_a).abs() < 1e-9);
            }
            ref other => panic!("Unexpected Zener state: {other:?}"),
        }
    }

    // Loaded shunt regulator (Vin = 12V, Rs = 220 Ohm, Rload = 1 kOhm)
    let g_load = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_s", ComponentKind::Resistor { resistance_ohms: 220.0 }),
            Component::new("r_load", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("dz1", ComponentKind::ZenerDiode { params: zener_params }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r_s", "a"),
            ideal_wire("w2", "r_s", "b", "dz1", "cathode"),
            ideal_wire("w3", "dz1", "cathode", "r_load", "a"),
            ideal_wire("w4", "r_load", "b", "gnd", "gnd"),
            ideal_wire("w5", "dz1", "anode", "gnd", "gnd"),
        ],
    };
    let sol_load = solve_dc(&g_load, &SolverConfig::default());
    assert!(sol_load.converged);
    let v_reg_load = sol_load.terminal_voltages["dz1:cathode"];
    assert!(v_reg_load > 5.10 && v_reg_load < 5.45, "Loaded V_reg={v_reg_load}");

    // Below breakdown threshold (Vin = 3.0V -> reverse cutoff leakage only)
    let g_off = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v1",
                ComponentKind::VoltageSource {
                    voltage_v: 3.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_s", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new("dz1", ComponentKind::ZenerDiode { params: zener_params }),
        ],
        wires: vec![
            ideal_wire("w0", "v1", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v1", "pos", "r_s", "a"),
            ideal_wire("w2", "r_s", "b", "dz1", "cathode"),
            ideal_wire("w3", "dz1", "anode", "gnd", "gnd"),
        ],
    };
    let sol_off = solve_dc(&g_off, &SolverConfig::default());
    assert!(sol_off.converged);
    match sol_off.component_states["dz1"] {
        ComponentOperatingState::ZenerDiode {
            region, current_a, ..
        } => {
            assert_eq!(region, DiodeOperatingRegion::Cutoff);
            assert!(current_a.abs() < 1e-6);
        }
        ref other => panic!("Expected Zener cutoff, got {other:?}"),
    }
}

#[test]
fn tvs_unidirectional_vs_bidirectional_standoff_and_surge_clamping() {
    let uni = DiodeModelParams::tvs_15v_unidirectional();
    let bi = DiodeModelParams::tvs_15v_bidirectional();

    let run_surge = |params: DiodeModelParams, vin: f64| {
        // Test polarity: cathode wired to R_src (high side when Vin > 0 -> clamping breakdown), anode to GND
        let g = CircuitGraph {
            components: vec![
                Component::new("gnd", ComponentKind::Ground),
                Component::new(
                    "v_surge",
                    ComponentKind::VoltageSource {
                        voltage_v: vin,
                        internal_resistance_ohms: None,
                    },
                ),
                Component::new("r_src", ComponentKind::Resistor { resistance_ohms: 2.0 }),
                Component::new("tvs1", ComponentKind::TvsDiode { params }),
            ],
            wires: vec![
                ideal_wire("w0", "v_surge", "neg", "gnd", "gnd"),
                ideal_wire("w1", "v_surge", "pos", "r_src", "a"),
                ideal_wire("w2", "r_src", "b", "tvs1", "cathode"),
                ideal_wire("w3", "tvs1", "anode", "gnd", "gnd"),
            ],
        };
        let sol = solve_dc(&g, &SolverConfig::default());
        assert!(sol.converged, "TVS surge failed to converge at Vin={vin}V");
        let rep = verify_kcl_kvl(&g, &sol);
        assert!(rep.max_kcl_error_a < 1e-9, "KCL={}", rep.max_kcl_error_a);
        assert!(rep.max_kvl_error_v < 1e-9, "KVL={}", rep.max_kvl_error_v);
        sol
    };

    // 1. Normal +12V standoff: minimal leakage (< 5 uA), clamping == false
    let st_uni = run_surge(uni, 12.0);
    let st_bi = run_surge(bi, 12.0);
    for sol in [&st_uni, &st_bi] {
        match sol.component_states["tvs1"] {
            ComponentOperatingState::TvsDiode {
                clamping,
                current_a,
                region,
                ..
            } => {
                assert!(!clamping);
                assert_eq!(region, DiodeOperatingRegion::Cutoff);
                assert!(current_a.abs() < 5e-6);
            }
            ref other => panic!("Expected TVS standoff, got {other:?}"),
        }
    }

    // 2. Positive +60V / 2 Ohm surge -> clamps around ~17-27V instead of 60V
    let pos_uni = run_surge(uni, 60.0);
    let v_clamp_uni = pos_uni.terminal_voltages["tvs1:cathode"];
    assert!(v_clamp_uni > 16.5 && v_clamp_uni < 28.0, "Uni clamp={v_clamp_uni}");
    match pos_uni.component_states["tvs1"] {
        ComponentOperatingState::TvsDiode {
            clamping, region, ..
        } => {
            assert!(clamping);
            assert_eq!(region, DiodeOperatingRegion::ReverseBreakdown);
        }
        ref other => panic!("{other:?}"),
    }

    // 3. Negative -60V / 2 Ohm surge:
    //    - Unidirectional TVS forward-conducts (~1-12V)
    //    - Bidirectional TVS clamps symmetrically (-V_clamp_bi == +V_clamp_bi)
    let neg_uni = run_surge(uni, -60.0);
    let v_neg_uni = neg_uni.terminal_voltages["tvs1:cathode"];
    assert!(v_neg_uni < -0.5 && v_neg_uni > -14.0, "Uni forward clamp={v_neg_uni}");
    match neg_uni.component_states["tvs1"] {
        ComponentOperatingState::TvsDiode {
            clamping, region, ..
        } => {
            assert!(!clamping);
            assert_eq!(region, DiodeOperatingRegion::ForwardConduction);
        }
        ref other => panic!("{other:?}"),
    }

    let pos_bi = run_surge(bi, 60.0);
    let neg_bi = run_surge(bi, -60.0);
    let vp = pos_bi.terminal_voltages["tvs1:cathode"];
    let vn = neg_bi.terminal_voltages["tvs1:cathode"];
    assert!(
        (vp + vn).abs() < 1e-9,
        "Bidirectional TVS must clamp ±60V symmetrically: +{vp}V vs {vn}V"
    );
    assert!(matches!(
        pos_bi.component_states["tvs1"],
        ComponentOperatingState::TvsDiode {
            clamping: true,
            region: DiodeOperatingRegion::ClampingNegative,
            ..
        }
    ));
    assert!(matches!(
        neg_bi.component_states["tvs1"],
        ComponentOperatingState::TvsDiode {
            clamping: true,
            region: DiodeOperatingRegion::ClampingPositive,
            ..
        }
    ));
}

#[test]
fn full_wave_four_diode_bridge_rectifier_both_polarities() {
    let d_params = DiodeModelParams::silicon_1n4148_full();

    for vin in [10.0_f64, -10.0_f64] {
        // AC source across nodes ac_p (v1:pos) and ac_n (v1:neg).
        // Load R_load between dc_p and gnd.
        // Bridge: d1(ac_p -> dc_p), d2(gnd -> ac_n), d3(ac_n -> dc_p), d4(gnd -> ac_p)
        let g = CircuitGraph {
            components: vec![
                Component::new("gnd", ComponentKind::Ground),
                Component::new(
                    "v_ac",
                    ComponentKind::VoltageSource {
                        voltage_v: vin,
                        internal_resistance_ohms: Some(1.0),
                    },
                ),
                Component::new("d1", ComponentKind::Diode { params: d_params }),
                Component::new("d2", ComponentKind::Diode { params: d_params }),
                Component::new("d3", ComponentKind::Diode { params: d_params }),
                Component::new("d4", ComponentKind::Diode { params: d_params }),
                Component::new("r_load", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            ],
            wires: vec![
                ideal_wire("w_p1", "v_ac", "pos", "d1", "anode"),
                ideal_wire("w_p2", "v_ac", "pos", "d4", "cathode"),
                ideal_wire("w_n1", "v_ac", "neg", "d3", "anode"),
                ideal_wire("w_n2", "v_ac", "neg", "d2", "cathode"),
                ideal_wire("w_dc1", "d1", "cathode", "r_load", "a"),
                ideal_wire("w_dc2", "d3", "cathode", "r_load", "a"),
                ideal_wire("w_g1", "d2", "anode", "gnd", "gnd"),
                ideal_wire("w_g2", "d4", "anode", "gnd", "gnd"),
                ideal_wire("w_g3", "r_load", "b", "gnd", "gnd"),
            ],
        };

        let sol = solve_dc(&g, &SolverConfig::default());
        assert!(sol.converged, "Bridge failed at Vin={vin}V");
        let v_dc = sol.terminal_voltages["r_load:a"];
        // Two silicon diode drops subtracted from 10V -> ~8.5-8.9V positive DC output for BOTH ±10V
        assert!(
            v_dc > 8.2 && v_dc < 9.0,
            "Bridge DC output at Vin={vin}V should be ~8.6V, got {v_dc}"
        );
        let rep = verify_kcl_kvl(&g, &sol);
        assert!(rep.max_kcl_error_a < 1e-10);
        assert!(rep.max_kvl_error_v < 1e-10);
    }
}

#[test]
fn rejects_invalid_diode_params_and_reports_surge_non_convergence() {
    // 1. Bidirectional TVS without breakdown voltage bv_v must fail compilation explicitly
    let bad_params = DiodeModelParams {
        bv_v: None,
        bidirectional: true,
        ..DiodeModelParams::tvs_15v_bidirectional()
    };
    let g_bad = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new("tvs1", ComponentKind::TvsDiode { params: bad_params }),
        ],
        wires: vec![
            ideal_wire("w0", "tvs1", "cathode", "gnd", "gnd"),
            ideal_wire("w1", "tvs1", "anode", "gnd", "gnd"),
        ],
    };
    let sol_bad = solve_dc(&g_bad, &SolverConfig::default());
    assert!(!sol_bad.converged);
    assert!(sol_bad
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::SingularMatrix));

    // 2. Truncated max_newton_iterations=2 on steep breakdown surge explicitly reports NonConvergence
    let g_steep = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v_surge",
                ComponentKind::VoltageSource {
                    voltage_v: 60.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_src", ComponentKind::Resistor { resistance_ohms: 2.0 }),
            Component::new(
                "tvs1",
                ComponentKind::TvsDiode {
                    params: DiodeModelParams::tvs_15v_bidirectional(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v_surge", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v_surge", "pos", "r_src", "a"),
            ideal_wire("w2", "r_src", "b", "tvs1", "cathode"),
            ideal_wire("w3", "tvs1", "anode", "gnd", "gnd"),
        ],
    };
    let nonconv = solve_dc(
        &g_steep,
        &SolverConfig {
            max_newton_iterations: 2,
            ..SolverConfig::default()
        },
    );
    assert!(!nonconv.converged);
    assert!(nonconv
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::NonConvergence));
}
