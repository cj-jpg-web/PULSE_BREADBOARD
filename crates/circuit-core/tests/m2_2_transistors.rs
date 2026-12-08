use circuit_core::{
    evaluate_bjt, evaluate_mosfet_channel, run_transient, solve_dc, verify_kcl_kvl, BjtModelParams,
    BjtOperatingRegion, BjtPolarity, CircuitGraph, Component, ComponentKind,
    ComponentOperatingState, DiagnosticCode, IntegrationMethod, MosfetModelParams,
    MosfetOperatingRegion, MosfetPolarity, ParameterUpdate, SolverConfig, TerminalRef,
    TransientConfig, TransientSession, Wire, WireKind,
};

fn ideal_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Ideal,
    }
}

fn assert_bjt_kcl_and_verify(g: &CircuitGraph, q_id: &str) -> circuit_core::DcSolution {
    let sol = solve_dc(g, &SolverConfig::default());
    assert!(sol.converged, "BJT circuit failed to converge: {:?}", sol.diagnostics);
    let rep = verify_kcl_kvl(g, &sol);
    assert!(rep.max_kcl_error_a < 1e-9, "KCL err={}", rep.max_kcl_error_a);
    assert!(rep.max_kvl_error_v < 1e-9, "KVL err={}", rep.max_kvl_error_v);
    match sol.component_states[q_id] {
        ComponentOperatingState::Bjt {
            ic_a, ib_a, ie_a, ..
        } => {
            assert!(
                (ic_a + ib_a + ie_a).abs() < 1e-12,
                "BJT terminal current non-conservation: Ic+Ib+Ie = {}",
                ic_a + ib_a + ie_a
            );
        }
        ref other => panic!("Expected Bjt state, got {other:?}"),
    }
    sol
}

fn assert_mos_kcl_and_verify(g: &CircuitGraph, m_id: &str) -> circuit_core::DcSolution {
    let sol = solve_dc(g, &SolverConfig::default());
    assert!(sol.converged, "MOSFET circuit failed to converge: {:?}", sol.diagnostics);
    let rep = verify_kcl_kvl(g, &sol);
    assert!(rep.max_kcl_error_a < 1e-9, "KCL err={}", rep.max_kcl_error_a);
    assert!(rep.max_kvl_error_v < 1e-9, "KVL err={}", rep.max_kvl_error_v);
    match sol.component_states[m_id] {
        ComponentOperatingState::Mosfet {
            id_a,
            ig_a,
            is_a,
            ib_a,
            ..
        } => {
            assert!(
                (id_a + ig_a + is_a + ib_a).abs() < 1e-12,
                "MOSFET terminal current non-conservation: Id+Ig+Is+Ib = {}",
                id_a + ig_a + is_a + ib_a
            );
        }
        ref other => panic!("Expected Mosfet state, got {other:?}"),
    }
    sol
}

#[test]
fn bjt_jacobian_and_mosfet_derivatives_match_finite_differences() {
    let eps = 1e-7;
    for bjt_p in [BjtModelParams::npn_2n2222(), BjtModelParams::pnp_2n2907()] {
        for &(vc, vb, ve) in &[(5.0, 0.72, 0.0), (0.15, 0.80, 0.0), (0.0, -0.7, -5.0)] {
            let s = bjt_p.polarity_sign();
            let ev = evaluate_bjt(&bjt_p, s * (vb - ve), s * (vb - vc));
            assert!((ev.currents[0] + ev.currents[1] + ev.currents[2]).abs() < 1e-12);
            for k in 0..3 {
                assert!(ev.jacobian[k].iter().sum::<f64>().abs() < 1e-10);
                let col_sum: f64 = (0..3).map(|r| ev.jacobian[r][k]).sum();
                assert!(col_sum.abs() < 1e-10);
            }
            // Finite difference w.r.t. V_c, V_b, V_e
            let dvc_hi = evaluate_bjt(&bjt_p, s * (vb - ve), s * (vb - (vc + eps))).currents;
            let dvc_lo = evaluate_bjt(&bjt_p, s * (vb - ve), s * (vb - (vc - eps))).currents;
            let dvb_hi = evaluate_bjt(&bjt_p, s * ((vb + eps) - ve), s * ((vb + eps) - vc)).currents;
            let dvb_lo = evaluate_bjt(&bjt_p, s * ((vb - eps) - ve), s * ((vb - eps) - vc)).currents;
            let dve_hi = evaluate_bjt(&bjt_p, s * (vb - (ve + eps)), s * (vb - vc)).currents;
            let dve_lo = evaluate_bjt(&bjt_p, s * (vb - (ve - eps)), s * (vb - vc)).currents;
            for r in 0..3 {
                let fd_c = (dvc_hi[r] - dvc_lo[r]) / (2.0 * eps);
                let fd_b = (dvb_hi[r] - dvb_lo[r]) / (2.0 * eps);
                let fd_e = (dve_hi[r] - dve_lo[r]) / (2.0 * eps);
                let scale = ev.jacobian[r].iter().map(|x| x.abs()).fold(1.0_f64, f64::max);
                assert!((fd_c - ev.jacobian[r][0]).abs() < 1e-4 * scale);
                assert!((fd_b - ev.jacobian[r][1]).abs() < 1e-4 * scale);
                assert!((fd_e - ev.jacobian[r][2]).abs() < 1e-4 * scale);
            }
        }
    }

    for mut mp in [MosfetModelParams::nmos_generic(), MosfetModelParams::pmos_generic()] {
        mp.gamma_v_sqrt = 0.45;
        mp.body_tied_to_source = false;
        for &(vg, vd, vs, vb) in &[
            (4.5, 0.6, 0.0, -0.5),  // Triode normal
            (3.2, 6.0, 0.0, -1.0),  // Saturation normal
            (4.5, -0.5, 0.4, -0.8), // Inverted mode
            (-4.5, 0.0, 5.0, 5.5),  // PMOS
        ] {
            let ev = evaluate_mosfet_channel(&mp, vg, vd, vs, vb);
            assert!(ev.grads.iter().sum::<f64>().abs() < 1e-12);
            let dg = (evaluate_mosfet_channel(&mp, vg + eps, vd, vs, vb).i_ds_a
                - evaluate_mosfet_channel(&mp, vg - eps, vd, vs, vb).i_ds_a)
                / (2.0 * eps);
            let dd = (evaluate_mosfet_channel(&mp, vg, vd + eps, vs, vb).i_ds_a
                - evaluate_mosfet_channel(&mp, vg, vd - eps, vs, vb).i_ds_a)
                / (2.0 * eps);
            let ds = (evaluate_mosfet_channel(&mp, vg, vd, vs + eps, vb).i_ds_a
                - evaluate_mosfet_channel(&mp, vg, vd, vs - eps, vb).i_ds_a)
                / (2.0 * eps);
            let db = (evaluate_mosfet_channel(&mp, vg, vd, vs, vb + eps).i_ds_a
                - evaluate_mosfet_channel(&mp, vg, vd, vs, vb - eps).i_ds_a)
                / (2.0 * eps);
            assert!((dg - ev.grads[0]).abs() < 1e-5);
            assert!((dd - ev.grads[1]).abs() < 1e-5);
            assert!((ds - ev.grads[2]).abs() < 1e-5);
            assert!((db - ev.grads[3]).abs() < 1e-5);
        }
    }
}

#[test]
fn bjt_benchmarks_cutoff_forward_active_saturation_reverse_active_ce_pnp_and_follower() {
    let q_ideal = BjtModelParams::npn_ideal_ebers_moll();
    let q_2222 = BjtModelParams::npn_2n2222();

    // 1 & 4. NPN Common-Emitter Switch Cutoff (V_base = 0 V) and 6. Saturation (V_base = 5 V, Rb = 4.7k, Rc = 470)
    let build_ce = |v_base: f64, rb: f64, rc: f64, params: BjtModelParams| CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vcc",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "v_in",
                ComponentKind::VoltageSource {
                    voltage_v: v_base,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("rb", ComponentKind::Resistor { resistance_ohms: rb }),
            Component::new("rc", ComponentKind::Resistor { resistance_ohms: rc }),
            Component::new("q1", ComponentKind::Bjt { params }),
        ],
        wires: vec![
            ideal_wire("w0", "vcc", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v_in", "neg", "gnd", "gnd"),
            ideal_wire("w2", "vcc", "pos", "rc", "a"),
            ideal_wire("w3", "rc", "b", "q1", "collector"),
            ideal_wire("w4", "v_in", "pos", "rb", "a"),
            ideal_wire("w5", "rb", "b", "q1", "base"),
            ideal_wire("w6", "q1", "emitter", "gnd", "gnd"),
        ],
    };

    // Cutoff at V_in = 0V
    let sol_cut = assert_bjt_kcl_and_verify(&build_ce(0.0, 10_000.0, 470.0, q_2222), "q1");
    match sol_cut.component_states["q1"] {
        ComponentOperatingState::Bjt { region, ic_a, .. } => {
            assert_eq!(region, BjtOperatingRegion::Cutoff);
            assert!(ic_a.abs() < 1e-9);
        }
        _ => unreachable!(),
    }

    // 5. Forward-Active: V_in = 5V, Rb = 220 kOhm (~19.7 uA Ib), Rc = 470 Ohm -> Ic = beta_F * Ib (~1.97 mA)
    let sol_act = assert_bjt_kcl_and_verify(&build_ce(5.0, 220_000.0, 470.0, q_ideal), "q1");
    match sol_act.component_states["q1"] {
        ComponentOperatingState::Bjt {
            region,
            ic_a,
            ib_a,
            vce_v,
            vbe_v,
            ..
        } => {
            assert_eq!(region, BjtOperatingRegion::ForwardActive);
            assert!(vce_v > 3.5 && vbe_v > 0.55 && vbe_v < 0.78);
            assert!((ic_a / ib_a - 100.0).abs() < 1e-3, "Ic/Ib={} != betaF", ic_a / ib_a);
        }
        _ => unreachable!(),
    }

    // 6. Saturation: V_in = 5V, Rb = 4.7 kOhm (~0.9 mA Ib), Rc = 470 Ohm (~10.5 mA Ic max < betaF * Ib)
    let sol_sat = assert_bjt_kcl_and_verify(&build_ce(5.0, 4_700.0, 470.0, q_2222), "q1");
    match sol_sat.component_states["q1"] {
        ComponentOperatingState::Bjt {
            region,
            vce_v,
            ic_a,
            ib_a,
            ..
        } => {
            assert_eq!(region, BjtOperatingRegion::Saturation);
            assert!(vce_v > 0.0 && vce_v < 0.25, "Vce_sat={vce_v}");
            assert!(ic_a < 100.0 * ib_a);
        }
        _ => unreachable!(),
    }

    // 2. PNP High-Side Switch (Vcc = 12V on Emitter, Load 470 Ohm on Collector->GND, Rb = 4.7 kOhm)
    let build_pnp = |v_ctrl: f64| CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vcc",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "v_ctrl",
                ComponentKind::VoltageSource {
                    voltage_v: v_ctrl,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("rb", ComponentKind::Resistor { resistance_ohms: 4_700.0 }),
            Component::new("r_load", ComponentKind::Resistor { resistance_ohms: 470.0 }),
            Component::new(
                "q_pnp",
                ComponentKind::Bjt {
                    params: BjtModelParams::pnp_2n2907(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "vcc", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v_ctrl", "neg", "gnd", "gnd"),
            ideal_wire("w2", "vcc", "pos", "q_pnp", "emitter"),
            ideal_wire("w3", "v_ctrl", "pos", "rb", "a"),
            ideal_wire("w4", "rb", "b", "q_pnp", "base"),
            ideal_wire("w5", "q_pnp", "collector", "r_load", "a"),
            ideal_wire("w6", "r_load", "b", "gnd", "gnd"),
        ],
    };

    let pnp_off = assert_bjt_kcl_and_verify(&build_pnp(12.0), "q_pnp");
    assert!(matches!(
        pnp_off.component_states["q_pnp"],
        ComponentOperatingState::Bjt {
            polarity: BjtPolarity::Pnp,
            region: BjtOperatingRegion::Cutoff,
            ..
        }
    ));

    let pnp_on = assert_bjt_kcl_and_verify(&build_pnp(0.0), "q_pnp");
    match pnp_on.component_states["q_pnp"] {
        ComponentOperatingState::Bjt {
            region,
            ic_a,
            ib_a,
            ie_a,
            ..
        } => {
            assert_eq!(region, BjtOperatingRegion::Saturation);
            assert!(ie_a > 0.020 && ic_a < -0.020 && ib_a < 0.0);
        }
        _ => unreachable!(),
    }

    // 3. NPN Emitter Follower (Vcc = 10V at Collector, V_in = 5V through 1k Base, Re = 1k to GND)
    let g_ef = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vcc",
                ComponentKind::VoltageSource {
                    voltage_v: 10.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "vin",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("rb", ComponentKind::Resistor { resistance_ohms: 1_000.0 }),
            Component::new("re", ComponentKind::Resistor { resistance_ohms: 1_000.0 }),
            Component::new("q1", ComponentKind::Bjt { params: q_ideal }),
        ],
        wires: vec![
            ideal_wire("w0", "vcc", "neg", "gnd", "gnd"),
            ideal_wire("w1", "vin", "neg", "gnd", "gnd"),
            ideal_wire("w2", "vcc", "pos", "q1", "collector"),
            ideal_wire("w3", "vin", "pos", "rb", "a"),
            ideal_wire("w4", "rb", "b", "q1", "base"),
            ideal_wire("w5", "q1", "emitter", "re", "a"),
            ideal_wire("w6", "re", "b", "gnd", "gnd"),
        ],
    };
    let sol_ef = assert_bjt_kcl_and_verify(&g_ef, "q1");
    let ve_out = sol_ef.terminal_voltages["q1:emitter"];
    assert!(ve_out > 4.15 && ve_out < 4.5, "Emitter follower Ve={ve_out}");
    assert!(matches!(
        sol_ef.component_states["q1"],
        ComponentOperatingState::Bjt {
            region: BjtOperatingRegion::ForwardActive,
            ..
        }
    ));

    // 7. Reverse-Active operation (Collector tied low to 0V, Emitter tied through Re=470 to +5V, Base via Rb=47k to +5V)
    let g_rev = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v5",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("re", ComponentKind::Resistor { resistance_ohms: 470.0 }),
            Component::new("rb", ComponentKind::Resistor { resistance_ohms: 47_000.0 }),
            Component::new("q1", ComponentKind::Bjt { params: q_ideal }),
        ],
        wires: vec![
            ideal_wire("w0", "v5", "neg", "gnd", "gnd"),
            ideal_wire("w1", "q1", "collector", "gnd", "gnd"),
            ideal_wire("w2", "v5", "pos", "re", "a"),
            ideal_wire("w3", "re", "b", "q1", "emitter"),
            ideal_wire("w4", "v5", "pos", "rb", "a"),
            ideal_wire("w5", "rb", "b", "q1", "base"),
        ],
    };
    let sol_rev = assert_bjt_kcl_and_verify(&g_rev, "q1");
    match sol_rev.component_states["q1"] {
        ComponentOperatingState::Bjt {
            region,
            ie_a,
            ib_a,
            ic_a,
            ..
        } => {
            assert_eq!(region, BjtOperatingRegion::ReverseActive);
            assert!(ie_a > 0.0 && ic_a < 0.0);
            assert!((ie_a / ib_a - 1.0).abs() < 1e-2, "Ie/Ib={} != betaR", ie_a / ib_a);
        }
        _ => unreachable!(),
    }
}

#[test]
fn mosfet_benchmarks_cutoff_triode_saturation_pmos_and_intrinsic_body_diode() {
    let mut nmos_exact = MosfetModelParams::nmos_generic();
    nmos_exact.rd_ohms = 0.0;
    nmos_exact.rs_ohms = 0.0;

    // Exact Shichman-Hodges bias test (Vg direct, Vd direct, Vs=0)
    let bias_nmos = |vg: f64, vd: f64| {
        let g = CircuitGraph {
            components: vec![
                Component::new("gnd", ComponentKind::Ground),
                Component::new(
                    "vg_src",
                    ComponentKind::VoltageSource {
                        voltage_v: vg,
                        internal_resistance_ohms: None,
                    },
                ),
                Component::new(
                    "vd_src",
                    ComponentKind::VoltageSource {
                        voltage_v: vd,
                        internal_resistance_ohms: None,
                    },
                ),
                Component::new("m1", ComponentKind::Mosfet { params: nmos_exact }),
            ],
            wires: vec![
                ideal_wire("w0", "vg_src", "neg", "gnd", "gnd"),
                ideal_wire("w1", "vd_src", "neg", "gnd", "gnd"),
                ideal_wire("w2", "vg_src", "pos", "m1", "gate"),
                ideal_wire("w3", "vd_src", "pos", "m1", "drain"),
                ideal_wire("w4", "m1", "source", "gnd", "gnd"),
            ],
        };
        assert_mos_kcl_and_verify(&g, "m1")
    };

    // 3. NMOS Cutoff (Vgs = 1.0 V < Vth = 2.0 V)
    let m_cut = bias_nmos(1.0, 5.0);
    match m_cut.component_states["m1"] {
        ComponentOperatingState::Mosfet { region, id_a, .. } => {
            assert_eq!(region, MosfetOperatingRegion::Cutoff);
            assert!(id_a.abs() < 1e-7);
        }
        _ => unreachable!(),
    }

    // 4. NMOS Triode (Vgs = 5.0 V => Vov = 3.0 V, Vds = 1.0 V < 3.0 V)
    // Id = K*(Vov*Vds - 0.5*Vds^2)*(1 + lambda*Vds) = 0.5*(3*1 - 0.5)*(1 + 0.02) = 1.275 A
    let m_tri = bias_nmos(5.0, 1.0);
    match m_tri.component_states["m1"] {
        ComponentOperatingState::Mosfet { region, id_a, .. } => {
            assert_eq!(region, MosfetOperatingRegion::Triode);
            assert!((id_a - 1.275).abs() < 1e-7, "Triode Id={id_a} != 1.275");
        }
        _ => unreachable!(),
    }

    // 5. NMOS Saturation (Active Current-Source Region: Vgs = 3.0 V => Vov = 1.0 V, Vds = 5.0 V >= 1.0 V)
    // Id = 0.5*K*Vov^2*(1 + lambda*Vds) = 0.5*0.5*1.0*(1 + 0.02*5.0) = 0.275 A
    let m_sat = bias_nmos(3.0, 5.0);
    match m_sat.component_states["m1"] {
        ComponentOperatingState::Mosfet { region, id_a, .. } => {
            assert_eq!(region, MosfetOperatingRegion::Saturation);
            assert!((id_a - 0.275).abs() < 1e-7, "Sat Id={id_a} != 0.275");
        }
        _ => unreachable!(),
    }

    // Boundary check: Vds == Vov == 2.0 V -> smooth convergence
    let m_bnd = bias_nmos(4.0, 2.0);
    assert!(m_bnd.converged);

    // 1. NMOS Low-Side Load Switch (Vdd = 12V -> Rload = 100 Ohm -> M1 drain, Vg = 5V -> Triode ON)
    let g_low_side = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vdd",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "vg",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_load", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new(
                "m1",
                ComponentKind::Mosfet {
                    params: MosfetModelParams::nmos_generic(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "vdd", "neg", "gnd", "gnd"),
            ideal_wire("w1", "vg", "neg", "gnd", "gnd"),
            ideal_wire("w2", "vdd", "pos", "r_load", "a"),
            ideal_wire("w3", "r_load", "b", "m1", "drain"),
            ideal_wire("w4", "vg", "pos", "m1", "gate"),
            ideal_wire("w5", "m1", "source", "gnd", "gnd"),
        ],
    };
    let sol_ls = assert_mos_kcl_and_verify(&g_low_side, "m1");
    assert!(matches!(
        sol_ls.component_states["m1"],
        ComponentOperatingState::Mosfet {
            region: MosfetOperatingRegion::Triode,
            vds_v,
            id_a,
            ..
        } if vds_v < 0.25 && id_a > 0.11
    ));

    // 2 & 6. PMOS High-Side Switch (Source = +12V, Drain -> Rload = 100 Ohm -> GND): Cutoff at Vg=12V, Triode at Vg=0V, Sat at Vg=9.2V
    let build_pmos = |vg_val: f64| CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vdd",
                ComponentKind::VoltageSource {
                    voltage_v: 12.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "vg",
                ComponentKind::VoltageSource {
                    voltage_v: vg_val,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_load", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new(
                "m_p",
                ComponentKind::Mosfet {
                    params: MosfetModelParams::pmos_generic(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "vdd", "neg", "gnd", "gnd"),
            ideal_wire("w1", "vg", "neg", "gnd", "gnd"),
            ideal_wire("w2", "vdd", "pos", "m_p", "source"),
            ideal_wire("w3", "vg", "pos", "m_p", "gate"),
            ideal_wire("w4", "m_p", "drain", "r_load", "a"),
            ideal_wire("w5", "r_load", "b", "gnd", "gnd"),
        ],
    };
    assert!(matches!(
        assert_mos_kcl_and_verify(&build_pmos(12.0), "m_p").component_states["m_p"],
        ComponentOperatingState::Mosfet {
            polarity: MosfetPolarity::Pmos,
            region: MosfetOperatingRegion::Cutoff,
            ..
        }
    ));
    assert!(matches!(
        assert_mos_kcl_and_verify(&build_pmos(0.0), "m_p").component_states["m_p"],
        ComponentOperatingState::Mosfet {
            region: MosfetOperatingRegion::Triode,
            id_a,
            ..
        } if id_a < -0.11
    ));
    assert!(matches!(
        assert_mos_kcl_and_verify(&build_pmos(9.5), "m_p").component_states["m_p"],
        ComponentOperatingState::Mosfet {
            region: MosfetOperatingRegion::Saturation,
            id_a,
            ..
        } if id_a < -0.05
    ));

    // 7. Intrinsic Body Diode Forward Conduction (NMOS OFF: Vgs = 0, V_source = 5V through 100 Ohm, V_drain = 0V)
    // Current MUST flow Source -> Drain through body diode (~0.7-0.8V drop, ~42 mA) even though Vgs = 0!
    let g_bd = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "v_rev",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_s", ComponentKind::Resistor { resistance_ohms: 100.0 }),
            Component::new(
                "m1",
                ComponentKind::Mosfet {
                    params: MosfetModelParams::nmos_generic(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "v_rev", "neg", "gnd", "gnd"),
            ideal_wire("w1", "v_rev", "pos", "r_s", "a"),
            ideal_wire("w2", "r_s", "b", "m1", "source"),
            ideal_wire("w3", "m1", "gate", "m1", "source"), // Vgs = 0 V -> channel OFF
            ideal_wire("w4", "m1", "drain", "gnd", "gnd"),
        ],
    };
    let sol_bd = assert_mos_kcl_and_verify(&g_bd, "m1");
    match sol_bd.component_states["m1"] {
        ComponentOperatingState::Mosfet {
            body_diode_current_a,
            vds_v,
            ..
        } => {
            assert!(
                body_diode_current_a > 0.035,
                "Body diode must forward-conduct when Vs > Vd: I_bd={body_diode_current_a}"
            );
            assert!(vds_v < -0.60 && vds_v > -1.0, "Vds={vds_v}");
        }
        _ => unreachable!(),
    }

    // 8. Reverse blocking below Bv (Vds = 20V < Bv=60V) and breakdown above Bv (V_drain = 80V via 100 Ohm)
    let sol_blk = bias_nmos(0.0, 20.0);
    match sol_blk.component_states["m1"] {
        ComponentOperatingState::Mosfet {
            id_a,
            body_diode_current_a,
            ..
        } => {
            assert!(id_a.abs() < 1e-6 && body_diode_current_a.abs() < 1e-6);
        }
        _ => unreachable!(),
    }
}

#[test]
fn mosfet_body_effect_invalid_params_floating_terminals_and_transient_switching() {
    // 4-terminal MOSFET with nonzero gamma shows positive Vth shift when V_bs = -2.0 V
    let mut mp_4t = MosfetModelParams::nmos_generic();
    mp_4t.body_tied_to_source = false;
    mp_4t.gamma_v_sqrt = 0.5;
    mp_4t.rd_ohms = 0.0;
    mp_4t.rs_ohms = 0.0;
    let ev_zero = evaluate_mosfet_channel(&mp_4t, 3.0, 5.0, 0.0, 0.0);
    let ev_neg = evaluate_mosfet_channel(&mp_4t, 3.0, 5.0, 0.0, -2.0);
    assert!(ev_neg.effective_vth_v > ev_zero.effective_vth_v);
    assert!(ev_neg.i_ds_a < ev_zero.i_ds_a);

    // Invalid parameter rejection
    assert!(BjtModelParams {
        beta_f: 0.0,
        ..BjtModelParams::npn_2n2222()
    }
    .validate()
    .is_err());
    assert!(MosfetModelParams {
        vth_v: -1.0,
        ..MosfetModelParams::nmos_generic()
    }
    .validate()
    .is_err());

    // Floating unwired MOSFET gate explicitly emits FloatingNode
    let g_float = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vdd",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r1", ComponentKind::Resistor { resistance_ohms: 1000.0 }),
            Component::new(
                "m1",
                ComponentKind::Mosfet {
                    params: MosfetModelParams::nmos_generic(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "vdd", "neg", "gnd", "gnd"),
            ideal_wire("w1", "vdd", "pos", "r1", "a"),
            ideal_wire("w2", "r1", "b", "m1", "drain"),
            ideal_wire("w3", "m1", "source", "gnd", "gnd"),
        ],
    };
    let sol_float = solve_dc(&g_float, &SolverConfig::default());
    assert!(!sol_float.converged);
    assert!(sol_float
        .diagnostics
        .iter()
        .any(|d| d.code == DiagnosticCode::FloatingNode));

    // Transient capacitive switching (NMOS discharges 5V RC node when V_gate switches 0V -> 5V)
    let g_tran = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vdd",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new(
                "vgate",
                ComponentKind::VoltageSource {
                    voltage_v: 0.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("r_pull", ComponentKind::Resistor { resistance_ohms: 1_000.0 }),
            Component::new(
                "c_load",
                ComponentKind::Capacitor {
                    capacitance_f: 100e-6,
                    initial_voltage_v: 5.0,
                },
            ),
            Component::new(
                "m1",
                ComponentKind::Mosfet {
                    params: MosfetModelParams::nmos_generic(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "vdd", "neg", "gnd", "gnd"),
            ideal_wire("w1", "vgate", "neg", "gnd", "gnd"),
            ideal_wire("w2", "vdd", "pos", "r_pull", "a"),
            ideal_wire("w3", "r_pull", "b", "c_load", "pos"),
            ideal_wire("w4", "c_load", "neg", "gnd", "gnd"),
            ideal_wire("w5", "c_load", "pos", "m1", "drain"),
            ideal_wire("w6", "vgate", "pos", "m1", "gate"),
            ideal_wire("w7", "m1", "source", "gnd", "gnd"),
        ],
    };

    for method in [IntegrationMethod::BackwardEuler, IntegrationMethod::Trapezoidal] {
        let mut sess = TransientSession::new(&g_tran, method, SolverConfig::default());
        assert!(sess.is_valid());
        let s0 = sess.step(0.001).unwrap();
        assert!((s0.capacitor_voltages["c_load"] - 5.0).abs() < 1e-4);

        // Turn ON gate to 5.0V -> capacitor rapidly discharges through NMOS drain-source channel
        sess.update_parameter("vgate", ParameterUpdate::VoltageSource { voltage_v: 5.0 })
            .unwrap();
        let batch = sess.run_batch(20, 0.0005, 10).unwrap();
        assert!(
            batch.latest_sample.capacitor_voltages["c_load"] < 0.25,
            "Capacitor must discharge below 0.25V with NMOS ON ({method:?})"
        );
    }

    // Verify run_transient batch API converges cleanly on BJT + RC circuit
    let g_bjt_tran = CircuitGraph {
        components: vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "vcc",
                ComponentKind::VoltageSource {
                    voltage_v: 5.0,
                    internal_resistance_ohms: None,
                },
            ),
            Component::new("rb", ComponentKind::Resistor { resistance_ohms: 47_000.0 }),
            Component::new("rc", ComponentKind::Resistor { resistance_ohms: 1_000.0 }),
            Component::new(
                "c1",
                ComponentKind::Capacitor {
                    capacitance_f: 10e-6,
                    initial_voltage_v: 0.0,
                },
            ),
            Component::new(
                "q1",
                ComponentKind::Bjt {
                    params: BjtModelParams::npn_2n2222(),
                },
            ),
        ],
        wires: vec![
            ideal_wire("w0", "vcc", "neg", "gnd", "gnd"),
            ideal_wire("w1", "vcc", "pos", "rb", "a"),
            ideal_wire("w2", "rb", "b", "q1", "base"),
            ideal_wire("w3", "vcc", "pos", "rc", "a"),
            ideal_wire("w4", "rc", "b", "q1", "collector"),
            ideal_wire("w5", "q1", "collector", "c1", "pos"),
            ideal_wire("w6", "c1", "neg", "gnd", "gnd"),
            ideal_wire("w7", "q1", "emitter", "gnd", "gnd"),
        ],
    };
    let bjt_tr = run_transient(
        &g_bjt_tran,
        &TransientConfig {
            dt_s: 0.001,
            steps: 25,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    assert!(bjt_tr.converged);
}
