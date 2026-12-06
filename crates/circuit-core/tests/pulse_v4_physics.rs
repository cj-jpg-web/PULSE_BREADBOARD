use circuit_core::{
    solve_dc, verify_kcl_kvl, CircuitGraph, Component, ComponentKind, ComponentOperatingState,
    DiodeModelParams, IntegrationMethod, SolverConfig, TerminalRef, TransientConfig,
    TransientSession, Wire, WireKind,
};

fn ideal_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Ideal,
    }
}

fn resistive_wire(id: &str, c1: &str, p1: &str, c2: &str, p2: &str, r: f64) -> Wire {
    Wire {
        id: id.to_string(),
        from: TerminalRef::new(c1, p1),
        to: TerminalRef::new(c2, p2),
        kind: WireKind::Resistive { resistance_ohms: r },
    }
}

fn d17_schottky_params() -> DiodeModelParams {
    DiodeModelParams {
        is_a: 2.0e-6,
        n: 1.08,
        vt_v: 0.02585,
        rs_ohms: 0.08,
        g_min: 1e-12,
        g_leak_s: 1e-7,
        bv_v: Some(150.0),
        ibv_a: 1e-4,
        nbv: 1.2,
        bidirectional: false,
        max_surge_current_a: Some(5.0),
        failed_open: false,
    }
}

fn p6ke15a_tvs_params() -> DiodeModelParams {
    DiodeModelParams {
        is_a: 1.0e-11,
        n: 1.5,
        vt_v: 0.02585,
        rs_ohms: 0.35,
        g_min: 1e-12,
        g_leak_s: 1e-7,
        bv_v: Some(15.0),
        ibv_a: 1.0e-3,
        nbv: 1.2,
        bidirectional: false,
        max_surge_current_a: None,
        failed_open: false,
    }
}

fn build_bb1_to_ipem_power_graph(
    ups_v: f64,
    r_lim_ohms: f64,
    include_tvs: bool,
    reverse_tvs: bool,
    include_c1: bool,
    ups_connected: bool,
) -> CircuitGraph {
    let mut components = vec![
        Component::new("gnd", ComponentKind::Ground),
        Component::new(
            "ups",
            ComponentKind::VoltageSource {
                voltage_v: ups_v,
                internal_resistance_ohms: Some(0.25),
            },
        ),
        Component::new(
            "ups_sw",
            ComponentKind::SpstSwitch {
                closed: ups_connected,
                r_on_ohms: 0.01,
            },
        ),
        Component::new(
            "f1",
            ComponentKind::Fuse {
                rating_a: 1.0,
                i2t_melt_a2s: 6.73,
                r_cold_ohms: 0.05,
                blown: false,
            },
        ),
        Component::new(
            "r_lim",
            ComponentKind::Resistor {
                resistance_ohms: r_lim_ohms,
            },
        ),
        Component::new(
            "d17",
            ComponentKind::Diode {
                params: d17_schottky_params(),
            },
        ),
        Component::new(
            "c69_c71",
            ComponentKind::Capacitor {
                capacitance_f: 230e-6,
                initial_voltage_v: 0.0,
            },
        ),
        Component::new(
            "ap63203",
            ComponentKind::BuckRegulator {
                v_out_v: 3.3,
                v_in_min_v: 3.8,
                v_in_max_v: 32.0,
                efficiency: 0.88,
                r_out_ohms: 0.05,
                quiescent_a: 0.001,
                destroyed: false,
            },
        ),
        // Nominal ~1.65 W ESP32-C5 + peripherals 3.3V load -> R = 3.3^2 / 1.65 = 6.6 Ohm
        Component::new(
            "esp_load",
            ComponentKind::Resistor {
                resistance_ohms: 6.6,
            },
        ),
    ];

    let mut wires = vec![
        ideal_wire("w_ups_gnd", "ups", "neg", "gnd", "gnd"),
        ideal_wire("w_ups_sw", "ups", "pos", "ups_sw", "a"),
        ideal_wire("w_sw_f1", "ups_sw", "b", "f1", "a"),
        ideal_wire("w_f1_rlim", "f1", "b", "r_lim", "a"),
        resistive_wire("w_rail_dc", "r_lim", "b", "d17", "anode", 0.02),
        ideal_wire("w_d17_c69", "d17", "cathode", "c69_c71", "pos"),
        ideal_wire("w_c69_gnd", "c69_c71", "neg", "gnd", "gnd"),
        ideal_wire("w_d17_buck", "d17", "cathode", "ap63203", "vin"),
        ideal_wire("w_buck_gnd", "ap63203", "gnd", "gnd", "gnd"),
        ideal_wire("w_buck_load", "ap63203", "vout", "esp_load", "a"),
        ideal_wire("w_load_gnd", "esp_load", "b", "gnd", "gnd"),
    ];

    if include_tvs {
        components.push(Component::new(
            "tvs_d1",
            ComponentKind::TvsDiode {
                params: p6ke15a_tvs_params(),
            },
        ));
        if reverse_tvs {
            // Reversed polarity: anode to +12V rail, cathode to GND -> forward dead short
            wires.push(ideal_wire("w_tvs_1", "r_lim", "b", "tvs_d1", "anode"));
            wires.push(ideal_wire("w_tvs_2", "tvs_d1", "cathode", "gnd", "gnd"));
        } else {
            // Normal polarity: cathode to +12V rail, anode to GND -> clamps >15V
            wires.push(ideal_wire("w_tvs_1", "r_lim", "b", "tvs_d1", "cathode"));
            wires.push(ideal_wire("w_tvs_2", "tvs_d1", "anode", "gnd", "gnd"));
        }
    }

    if include_c1 {
        components.push(Component::new(
            "c1_esr",
            ComponentKind::Resistor {
                resistance_ohms: 0.15,
            },
        ));
        components.push(Component::new(
            "c1",
            ComponentKind::Capacitor {
                capacitance_f: 470e-6,
                initial_voltage_v: 0.0,
            },
        ));
        wires.push(ideal_wire("w_c1_a", "r_lim", "b", "c1_esr", "a"));
        wires.push(ideal_wire("w_c1_b", "c1_esr", "b", "c1", "pos"));
        wires.push(ideal_wire("w_c1_gnd", "c1", "neg", "gnd", "gnd"));
    }

    CircuitGraph { components, wires }
}

#[test]
fn pulse_v4_1_rlim_protects_d17_and_bypass_destroys_d17() {
    // 1A: Nominal R_lim = 2.2 Ohm keeps D17 surge peak < 5.0 A and brings up 3.3 V rail
    let g_nom = build_bb1_to_ipem_power_graph(12.6, 2.2, true, false, true, true);
    let res_nom = circuit_core::run_transient(
        &g_nom,
        &TransientConfig {
            dt_s: 0.0005,
            steps: 60,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(res_nom.converged);

    let mut d17_peak = 0.0_f64;
    for s in &res_nom.samples {
        if let Some(ComponentOperatingState::Diode {
            current_a,
            failed_open,
            ..
        }) = s.component_states.get("d17")
        {
            d17_peak = d17_peak.max(*current_a);
            assert!(!failed_open, "D17 should never fail with R_lim=2.2 Ohm");
        }
    }
    assert!(
        d17_peak > 0.5 && d17_peak < 4.5,
        "Expected D17 surge current cleanly below 5.0A I_FSM, got {d17_peak:.3} A"
    );
    let last_nom = res_nom.samples.last().unwrap();
    let v3v3_nom = last_nom.terminal_voltages["ap63203:vout"];
    assert!(
        (v3v3_nom - 3.3).abs() < 0.05,
        "Expected ~3.3V regulated rail, got {v3v3_nom:.4} V"
    );

    // 1B: Bypassing R_lim (0.01 Ohm) drives hot-plug D17 current > 5.0 A -> D17 latches failed_open!
    let g_bypass = build_bb1_to_ipem_power_graph(12.6, 0.01, true, false, true, true);
    let res_bypass = circuit_core::run_transient(
        &g_bypass,
        &TransientConfig {
            dt_s: 0.0002,
            steps: 100,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(res_bypass.converged);
    let last_bypass = res_bypass.samples.last().unwrap();
    match last_bypass.component_states.get("d17") {
        Some(ComponentOperatingState::Diode { failed_open, .. }) => {
            assert!(*failed_open, "Expected D17 to latch failed_open on 0 Ohm bypass");
        }
        other => panic!("Unexpected D17 state: {other:?}"),
    }
    let v3v3_dead = last_bypass.terminal_voltages["ap63203:vout"];
    assert!(
        v3v3_dead < 1.0,
        "Expected 3.3V rail to collapse into UVLO brownout after D17 failed open, got {v3v3_dead:.3} V"
    );
}

#[test]
fn pulse_v4_2_tvs_clamps_35v_surge_while_missing_tvs_destroys_ap63203() {
    // 2A: 35V surge WITH P6KE15A clamps < 24 V -> AP63203 survives and regulates 3.3 V
    let g_protected = build_bb1_to_ipem_power_graph(35.0, 2.2, true, false, true, true);
    let res_prot = circuit_core::run_transient(
        &g_protected,
        &TransientConfig {
            dt_s: 0.0005,
            steps: 40,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(res_prot.converged);
    let last_prot = res_prot.samples.last().unwrap();
    let vin_prot = last_prot.terminal_voltages["ap63203:vin"];
    assert!(
        vin_prot < 26.0,
        "P6KE15A should clamp 35V surge well below 32V abs max, got {vin_prot:.2} V"
    );
    match last_prot.component_states.get("ap63203") {
        Some(ComponentOperatingState::BuckRegulator {
            destroyed,
            regulating,
            ..
        }) => {
            assert!(!destroyed);
            assert!(*regulating);
        }
        other => panic!("Unexpected buck state: {other:?}"),
    }

    // 2B: 35V surge WITHOUT P6KE15A -> Vin exceeds 32 V -> AP63203 latches destroyed!
    let g_unprot = build_bb1_to_ipem_power_graph(35.0, 2.2, false, false, true, true);
    let res_unprot = circuit_core::run_transient(
        &g_unprot,
        &TransientConfig {
            dt_s: 0.0005,
            steps: 40,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(res_unprot.converged);
    let last_unprot = res_unprot.samples.last().unwrap();
    match last_unprot.component_states.get("ap63203") {
        Some(ComponentOperatingState::BuckRegulator {
            destroyed,
            v_out_v,
            ..
        }) => {
            assert!(*destroyed, "AP63203 should latch destroyed on unclamped 35V surge");
            assert!(*v_out_v < 0.05);
        }
        other => panic!("Unexpected buck state: {other:?}"),
    }
}

#[test]
fn pulse_v4_3_reversed_tvs_blows_f1_by_i2t_integration() {
    let g = build_bb1_to_ipem_power_graph(12.6, 0.2, true, true, true, true);
    // Short current ~ 12.6 / 0.85 ~ 15 A -> I^2 ~ 225 A^2 -> 6.73 A^2s melts in ~30 ms!
    let res = circuit_core::run_transient(
        &g,
        &TransientConfig {
            dt_s: 0.001,
            steps: 100,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(
        res.converged,
        "pulse_v4_3 failed at step={} diags={:?}",
        res.samples.len(),
        res.diagnostics
    );
    let last = res.samples.last().unwrap();
    match last.component_states.get("f1") {
        Some(ComponentOperatingState::Fuse {
            blown,
            i2t_accumulated_a2s,
            ..
        }) => {
            assert!(
                *blown && *i2t_accumulated_a2s >= 6.73,
                "Expected F1 to melt by I2t >= 6.73, got blown={blown}, i2t={i2t_accumulated_a2s:.3}"
            );
        }
        other => panic!("Unexpected fuse state: {other:?}"),
    }
    assert!(last.terminal_voltages["ap63203:vout"] < 0.1);
}

#[test]
fn pulse_v4_4_rlim_2k2_wrong_starves_buck_into_uvlo() {
    let g = build_bb1_to_ipem_power_graph(12.6, 2200.0, true, false, true, true);
    let res = circuit_core::run_transient(
        &g,
        &TransientConfig {
            dt_s: 0.002,
            steps: 80,
            method: IntegrationMethod::BackwardEuler,
            solver: SolverConfig::default(),
        },
    );
    assert!(
        res.converged,
        "pulse_v4_3 failed at step={} diags={:?}",
        res.samples.len(),
        res.diagnostics
    );
    let last = res.samples.last().unwrap();
    let v_in = last.terminal_voltages["ap63203:vin"];
    let v_out = last.terminal_voltages["ap63203:vout"];
    assert!(v_in < 3.9, "Expected 2.2k R_lim to drop Vin below UVLO, got {v_in:.3} V");
    assert!(v_out < 1.5, "Expected 3.3V output collapse under UVLO starvation, got {v_out:.3} V");
}

#[test]
fn pulse_v4_5_c1_holdup_exceeds_one_60hz_cycle() {
    let measure_holdup_ms = |include_c1: bool| -> f64 {
        let g = build_bb1_to_ipem_power_graph(12.6, 2.2, true, false, include_c1, true);
        let mut sess = TransientSession::new(
            &g,
            IntegrationMethod::BackwardEuler,
            SolverConfig::default(),
        );
        // Charge rail up for 30 ms
        let _ = sess.run_batch(60, 0.0005, 10).unwrap();
        // Disconnect AVIDUS UPS cleanly and record how long 3.3 V stays > 3.0 V
        sess.update_parameter(
            "ups_sw",
            circuit_core::ParameterUpdate::SwitchClosed { closed: false },
        )
        .unwrap();

        let mut holdup_s = 0.0_f64;
        for _ in 0..80 {
            let s = sess.step(0.0005).unwrap();
            if s.terminal_voltages["ap63203:vout"] >= 3.0 {
                holdup_s += 0.0005;
            } else {
                break;
            }
        }
        holdup_s * 1000.0
    };

    let ms_with_c1 = measure_holdup_ms(true);
    let ms_without_c1 = measure_holdup_ms(false);
    assert!(
        ms_with_c1 > 16.7,
        "Expected 700uF combined bank (470uF+230uF) holdup > 16.7ms, got {ms_with_c1:.2} ms"
    );
    assert!(
        ms_without_c1 < 10.0,
        "Expected 230uF-only holdup < 10.0ms, got {ms_without_c1:.2} ms"
    );
}

#[test]
fn pulse_v4_6_hv_bay_transformer_and_spst_flipped_plug_hazard() {
    let build_hv = |plug_flipped: bool, switch_closed: bool, spst_mode: bool| -> CircuitGraph {
        let mut comps = vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "mains",
                ComponentKind::AcVoltageSource {
                    v_rms: 230.0,
                    freq_hz: 60.0,
                    phase_deg: 0.0,
                    dc_offset_v: 0.0,
                    internal_resistance_ohms: Some(0.1),
                },
            ),
            Component::new(
                "tx3w",
                ComponentKind::Transformer {
                    turns_ratio: 12.0 / 230.0,
                    r_pri_ohms: 20.0,
                    r_sec_ohms: 2.5,
                    r_mag_ohms: 12000.0,
                    isolation_bleed_ohms: 1.0e7,
                },
            ),
            Component::new(
                "r85",
                ComponentKind::Resistor {
                    resistance_ohms: 100_000.0,
                },
            ),
            Component::new(
                "r86",
                ComponentKind::Resistor {
                    resistance_ohms: 1_000.0,
                },
            ),
        ];
        let mut wires = vec![
            ideal_wire("w_sec1", "tx3w", "s1", "r85", "a"),
            ideal_wire("w_sec_mid", "r85", "b", "r86", "a"),
            ideal_wire("w_sec2", "r86", "b", "tx3w", "s2"),
        ];

        let (src_l_pin, src_n_pin) = if plug_flipped {
            ("neg", "pos")
        } else {
            ("pos", "neg")
        };
        wires.push(ideal_wire("w_earth", "mains", "neg", "gnd", "gnd"));

        if spst_mode {
            comps.push(Component::new(
                "sw_l",
                ComponentKind::SpstSwitch {
                    closed: switch_closed,
                    r_on_ohms: 0.01,
                },
            ));
            wires.push(ideal_wire("w_l1", "mains", src_l_pin, "sw_l", "a"));
            wires.push(ideal_wire("w_l2", "sw_l", "b", "tx3w", "p1"));
            wires.push(ideal_wire("w_n", "mains", src_n_pin, "tx3w", "p2"));
        } else {
            comps.push(Component::new(
                "sw_dpst",
                ComponentKind::DpstSwitch {
                    closed: switch_closed,
                    r_on_ohms: 0.01,
                },
            ));
            wires.push(ideal_wire("w_l1", "mains", src_l_pin, "sw_dpst", "a1"));
            wires.push(ideal_wire("w_l2", "sw_dpst", "b1", "tx3w", "p1"));
            wires.push(ideal_wire("w_n1", "mains", src_n_pin, "sw_dpst", "a2"));
            wires.push(ideal_wire("w_n2", "sw_dpst", "b2", "tx3w", "p2"));
        }
        CircuitGraph {
            components: comps,
            wires,
        }
    };

    // 6A: Closed DPST steps 230Vrms -> ~12Vrms across TB11
    let g_closed = build_hv(false, true, false);
    let tr = circuit_core::run_transient(
        &g_closed,
        &TransientConfig {
            dt_s: 1.0 / 60.0 / 32.0,
            steps: 32,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    assert!(tr.converged);
    let mut sum_sq = 0.0;
    for s in &tr.samples[1..] {
        let v_tb11 = s.terminal_voltages["tx3w:s1"] - s.terminal_voltages["tx3w:s2"];
        sum_sq += v_tb11 * v_tb11;
    }
    let v_sec_rms = (sum_sq / 32.0).sqrt();
    assert!(
        (v_sec_rms - 12.0).abs() < 0.3,
        "Expected ~12 Vrms at TB11, got {v_sec_rms:.3} Vrms"
    );

    // 6B: Open DPST with flipped plug isolates BOTH poles -> p1 & p2 near 0 V
    let g_dpst_open = build_hv(true, false, false);
    let tr_dpst = circuit_core::run_transient(
        &g_dpst_open,
        &TransientConfig {
            dt_s: 1.0 / 60.0 / 16.0,
            steps: 8,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    let v_p2_dpst_peak = tr_dpst
        .samples
        .iter()
        .map(|s| s.terminal_voltages["tx3w:p2"].abs())
        .fold(0.0_f64, f64::max);
    assert!(
        v_p2_dpst_peak < 5.0,
        "Open DPST must isolate downstream HV safely, got {v_p2_dpst_peak:.2} V"
    );

    // 6C: Open SPST with flipped plug leaves Neutral/p2 HOT at ~325 V peak (230 Vrms) to Earth!
    let g_spst_open = build_hv(true, false, true);
    let tr_spst = circuit_core::run_transient(
        &g_spst_open,
        &TransientConfig {
            dt_s: 1.0 / 60.0 / 16.0,
            steps: 8,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    let v_p2_spst_peak = tr_spst
        .samples
        .iter()
        .map(|s| s.terminal_voltages["tx3w:p2"].abs())
        .fold(0.0_f64, f64::max);
    assert!(
        v_p2_spst_peak > 300.0,
        "Open SPST on flipped plug should leave internal node live at 230Vrms (~325V peak), got {v_p2_spst_peak:.2} V"
    );
}

#[test]
fn pulse_v4_7_ct_fan_inductive_kettle_resistive_and_ct_faults() {
    // Utility 230Vrms 60Hz -> CT1 (1:2000) -> parallel CB1 Fan (421.8 Ohm + 1.078 H) & CB2 Kettle (42.32 Ohm)
    let build_stage3 = |polarity: f64, cancelled: bool, secondary_connected: bool| {
        let mut components = vec![
            Component::new("gnd", ComponentKind::Ground),
            Component::new(
                "util",
                ComponentKind::AcVoltageSource {
                    v_rms: 230.0,
                    freq_hz: 60.0,
                    phase_deg: 0.0,
                    dc_offset_v: 0.0,
                    internal_resistance_ohms: Some(0.05),
                },
            ),
            Component::new(
                "ct1",
                ComponentKind::CurrentTransformer {
                    turns_ratio: 2000.0,
                    r_pri_ohms: 0.005,
                    r_sec_ohms: 40.0,
                    r_clamp_open_ohms: 100_000.0,
                    polarity_sign: polarity,
                    cancelled,
                    isolation_bleed_ohms: 1.0e7,
                },
            ),
            Component::new(
                "burden1",
                ComponentKind::Resistor {
                    resistance_ohms: 4.8,
                },
            ),
            Component::new(
                "fan_r",
                ComponentKind::Resistor {
                    resistance_ohms: 421.8,
                },
            ),
            Component::new(
                "fan_l",
                ComponentKind::Inductor {
                    inductance_h: 1.078,
                    series_resistance_ohms: 0.1,
                    initial_current_a: 0.0,
                },
            ),
            Component::new(
                "kettle_r",
                ComponentKind::Resistor {
                    resistance_ohms: 42.32,
                },
            ),
        ];

        let mut wires = vec![
            ideal_wire("w_gnd", "util", "neg", "gnd", "gnd"),
            ideal_wire("w_ct_in", "util", "pos", "ct1", "p1"),
            ideal_wire("w_fan1", "ct1", "p2", "fan_r", "a"),
            ideal_wire("w_fan2", "fan_r", "b", "fan_l", "a"),
            ideal_wire("w_fan3", "fan_l", "b", "gnd", "gnd"),
            ideal_wire("w_ket1", "ct1", "p2", "kettle_r", "a"),
            ideal_wire("w_ket2", "kettle_r", "b", "gnd", "gnd"),
        ];

        if secondary_connected {
            wires.push(ideal_wire("w_sec1", "ct1", "s1", "burden1", "a"));
            wires.push(ideal_wire("w_sec2", "ct1", "s2", "burden1", "b"));
        } else {
            // Keep burden1 grounded cleanly on one side while CT1 secondary is unplugged!
            components.push(Component::new(
                "r_open_ref",
                ComponentKind::Resistor {
                    resistance_ohms: 1.0e7,
                },
            ));
            wires.push(ideal_wire("w_b_gnd", "burden1", "a", "gnd", "gnd"));
            wires.push(ideal_wire("w_b_ref", "burden1", "b", "r_open_ref", "a"));
            wires.push(ideal_wire("w_ref_gnd", "r_open_ref", "b", "gnd", "gnd"));
        }

        CircuitGraph { components, wires }
    };

    // Steady AC sampling over cycle 3 (after inductor RL startup settles)
    let g_ok = build_stage3(1.0, false, true);
    let steps_per_cycle = 64usize;
    let dt = 1.0 / 60.0 / (steps_per_cycle as f64);
    let res_ok = circuit_core::run_transient(
        &g_ok,
        &TransientConfig {
            dt_s: dt,
            steps: steps_per_cycle * 6,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    assert!(res_ok.converged);

    let last_cycle = &res_ok.samples[res_ok.samples.len() - steps_per_cycle..];
    let mut sum_p_fan = 0.0;
    let mut sum_v2 = 0.0;
    let mut sum_i_fan2 = 0.0;
    let mut sum_p_kettle = 0.0;
    let mut sum_p_ct1 = 0.0;
    for s in last_cycle {
        let v_ac = s.terminal_voltages["util:pos"];
        let i_fan = s.branch_currents["fan_r"];
        let i_ket = s.branch_currents["kettle_r"];
        let v_b = s.terminal_voltages["burden1:a"] - s.terminal_voltages["burden1:b"];
        let i_pri_est = (v_b / 4.8) * 2000.0;

        sum_v2 += v_ac * v_ac;
        sum_i_fan2 += i_fan * i_fan;
        sum_p_fan += v_ac * i_fan;
        sum_p_kettle += v_ac * i_ket;
        sum_p_ct1 += v_ac * i_pri_est;
    }
    let n = steps_per_cycle as f64;
    let p_fan = sum_p_fan / n;
    let s_fan = (sum_v2 / n).sqrt() * (sum_i_fan2 / n).sqrt();
    let pf_fan = p_fan / s_fan;
    let p_kettle = sum_p_kettle / n;
    let p_ct1 = sum_p_ct1 / n;

    assert!(
        (p_fan - 65.0).abs() < 3.0 && (pf_fan - 0.72).abs() < 0.03,
        "Expected inductive fan ~65W PF 0.72, got P={p_fan:.2}W PF={pf_fan:.3}"
    );
    assert!(
        (p_kettle - 1250.0).abs() < 15.0,
        "Expected resistive kettle ~1250W, got P={p_kettle:.2}W"
    );
    assert!(
        (p_ct1 - (p_fan + p_kettle)).abs() < 20.0,
        "Expected CT1 readout ~(65+1250)=1315W, got {p_ct1:.2}W"
    );

    // L+N cancellation -> 0V across CT secondary
    let g_canc = build_stage3(1.0, true, true);
    let res_canc = circuit_core::run_transient(
        &g_canc,
        &TransientConfig {
            dt_s: dt,
            steps: 32,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    let max_b_canc = res_canc
        .samples
        .iter()
        .map(|s| (s.terminal_voltages["burden1:a"] - s.terminal_voltages["burden1:b"]).abs())
        .fold(0.0_f64, f64::max);
    assert!(max_b_canc < 1e-6, "Cancelled L+N CT must produce 0V, got {max_b_canc}");

    // Reversed polarity -> negative power
    let g_rev = build_stage3(-1.0, false, true);
    let res_rev = circuit_core::run_transient(
        &g_rev,
        &TransientConfig {
            dt_s: dt,
            steps: steps_per_cycle * 6,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    let last_rev = &res_rev.samples[res_rev.samples.len() - steps_per_cycle..];
    let p_rev: f64 = last_rev
        .iter()
        .map(|s| {
            let v_ac = s.terminal_voltages["util:pos"];
            let v_b = s.terminal_voltages["burden1:a"] - s.terminal_voltages["burden1:b"];
            v_ac * (v_b / 4.8) * 2000.0
        })
        .sum::<f64>()
        / n;
    assert!(
        p_rev < -1250.0,
        "Reversed CT K<-L should measure ~-1315W, got {p_rev:.1}W"
    );

    // Unplugged secondary under live load -> HV secondary spike hazard!
    let g_open = build_stage3(1.0, false, false);
    let res_open = circuit_core::run_transient(
        &g_open,
        &TransientConfig {
            dt_s: dt,
            steps: 32,
            method: IntegrationMethod::Trapezoidal,
            solver: SolverConfig::default(),
        },
    );
    let max_sec_open = res_open
        .samples
        .iter()
        .map(|s| (s.terminal_voltages["ct1:s1"] - s.terminal_voltages["ct1:s2"]).abs())
        .fold(0.0_f64, f64::max);
    assert!(
        max_sec_open > 100.0,
        "Unplugged CT secondary under ~5.7A load must spike dangerously (>100V), got {max_sec_open:.1}V"
    );

    // Verify clean DC KCL/KVL at t=0 as well
    let sol_dc = solve_dc(&g_ok, &SolverConfig::default());
    assert!(sol_dc.converged);
    let rep = verify_kcl_kvl(&g_ok, &sol_dc);
    assert!(rep.max_kcl_error_a < 1e-10);
    assert!(rep.max_kvl_error_v < 1e-10);
}
