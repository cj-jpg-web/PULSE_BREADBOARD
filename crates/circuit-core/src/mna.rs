use crate::bjt::{
    classify_bjt_region, evaluate_bjt, limit_bjt_voltages, BjtOperatingRegion, BjtPolarity,
};
use crate::diode::{
    classify_diode_region, evaluate_junction, limit_junction_voltage, DiodeOperatingRegion,
};
use crate::graph::{
    compile_graph, CircuitGraph, CompilationMode, CompiledCircuit, CompiledElement,
    DiodeDeviceKind,
};
use crate::mosfet::{
    evaluate_mosfet_channel, limit_mosfet_vgs, MosfetOperatingRegion, MosfetPolarity,
};
use crate::linalg::{max_residual, solve_linear_system};
use crate::types::{Diagnostic, DiagnosticCode, DiagnosticSeverity};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SolverConfig {
    pub max_newton_iterations: usize,
    pub abs_tol: f64,
    pub rel_tol: f64,
    pub residual_tol: f64,
}

impl Default for SolverConfig {
    fn default() -> Self {
        Self {
            max_newton_iterations: 100,
            abs_tol: 1e-9,
            rel_tol: 1e-6,
            residual_tol: 1e-9,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ComponentOperatingState {
    Resistor {
        voltage_drop_v: f64,
        current_a: f64,
        power_w: f64,
    },
    Potentiometer {
        current_aw_a: f64,
        current_wb_a: f64,
        power_w: f64,
    },
    Capacitor {
        voltage_v: f64,
        current_a: f64,
        energy_j: f64,
    },
    Diode {
        voltage_v: f64,
        junction_voltage_v: f64,
        current_a: f64,
        conducting: bool,
        region: DiodeOperatingRegion,
        power_w: f64,
    },
    Led {
        voltage_v: f64,
        junction_voltage_v: f64,
        current_a: f64,
        conducting: bool,
        region: DiodeOperatingRegion,
        power_w: f64,
    },
    ZenerDiode {
        voltage_v: f64,
        junction_voltage_v: f64,
        current_a: f64,
        conducting: bool,
        region: DiodeOperatingRegion,
        power_w: f64,
    },
    TvsDiode {
        voltage_v: f64,
        junction_voltage_v: f64,
        current_a: f64,
        conducting: bool,
        clamping: bool,
        region: DiodeOperatingRegion,
        power_w: f64,
    },
    Switch {
        closed: bool,
        current_a: f64,
    },
    PushButton {
        pressed: bool,
        current_a: f64,
    },
    VoltageSource {
        voltage_v: f64,
        delivered_current_a: f64,
        power_w: f64,
    },
    CurrentSource {
        current_a: f64,
        voltage_drop_v: f64,
    },
    Bjt {
        polarity: BjtPolarity,
        vbe_v: f64,
        vbc_v: f64,
        vce_v: f64,
        ic_a: f64,
        ib_a: f64,
        ie_a: f64,
        region: BjtOperatingRegion,
        power_w: f64,
    },
    Mosfet {
        polarity: MosfetPolarity,
        vgs_v: f64,
        vds_v: f64,
        vbs_v: f64,
        id_a: f64,
        ig_a: f64,
        is_a: f64,
        ib_a: f64,
        body_diode_current_a: f64,
        gm_s: f64,
        gds_s: f64,
        region: MosfetOperatingRegion,
        power_w: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DcSolution {
    pub converged: bool,
    pub newton_iterations: usize,
    pub max_residual: f64,
    pub node_voltages: BTreeMap<usize, f64>,
    pub terminal_voltages: BTreeMap<String, f64>,
    pub branch_currents: BTreeMap<String, f64>,
    pub wire_currents: BTreeMap<String, f64>,
    pub component_states: BTreeMap<String, ComponentOperatingState>,
    pub diode_junction_voltages: BTreeMap<String, f64>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KclKvlReport {
    pub max_kcl_error_a: f64,
    pub max_kvl_error_v: f64,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct CapacitorCompanion {
    pub g_eq: f64,
    pub i_eq: f64,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct NonlinearSeedState {
    pub diodes: BTreeMap<String, f64>,
    pub bjts: BTreeMap<String, (f64, f64)>,
    pub mosfets: BTreeMap<String, [f64; 5]>,
}

pub(crate) struct MnaStepOutput {
    pub converged: bool,
    pub newton_iterations: usize,
    pub max_residual: f64,
    pub node_voltages: BTreeMap<usize, f64>,
    pub vsrc_currents: Vec<f64>,
    pub diode_junction_voltages: BTreeMap<String, f64>,
    pub bjt_junction_voltages: BTreeMap<String, (f64, f64)>,
    pub mosfet_states: BTreeMap<String, [f64; 5]>,
    pub diagnostics: Vec<Diagnostic>,
}

/// Stamps an arbitrary K-terminal linearized element `i_k = sum_l J[k][l]*V_l + ieq[k]`
/// using exact current-conservation orientation (currents enter device terminals).
#[inline]
pub(crate) fn stamp_multi_terminal<const K: usize>(
    a: &mut [Vec<f64>],
    b: &mut [f64],
    nodes: [usize; K],
    j: &[[f64; K]; K],
    ieq: &[f64; K],
) {
    for r in 0..K {
        let nr = nodes[r];
        if nr == 0 {
            continue;
        }
        b[nr - 1] -= ieq[r];
        for c in 0..K {
            let nc = nodes[c];
            if nc > 0 {
                a[nr - 1][nc - 1] += j[r][c];
            }
        }
    }
}

/// Stamps conductive branch `g` between nodes `u` and `v` (Node 0 = Ground).
#[inline]
pub(crate) fn stamp_conductance(a: &mut [Vec<f64>], u: usize, v: usize, g: f64) {
    if u > 0 {
        a[u - 1][u - 1] += g;
    }
    if v > 0 {
        a[v - 1][v - 1] += g;
    }
    if u > 0 && v > 0 {
        a[u - 1][v - 1] -= g;
        a[v - 1][u - 1] -= g;
    }
}

/// Stamps independent current source `i` flowing from `from` to `to`.
#[inline]
pub(crate) fn stamp_current_source(b: &mut [f64], from: usize, to: usize, current: f64) {
    if from > 0 {
        b[from - 1] -= current;
    }
    if to > 0 {
        b[to - 1] += current;
    }
}

/// Stamps ideal voltage constraint `V(pos) - V(neg) = voltage` using augmented row/col `k`.
#[inline]
pub(crate) fn stamp_voltage_source(
    a: &mut [Vec<f64>],
    b: &mut [f64],
    num_non_gnd: usize,
    pos: usize,
    neg: usize,
    voltage: f64,
    vsrc_idx: usize,
) {
    let k = num_non_gnd + vsrc_idx;
    if pos > 0 {
        a[pos - 1][k] += 1.0;
        a[k][pos - 1] += 1.0;
    }
    if neg > 0 {
        a[neg - 1][k] -= 1.0;
        a[k][neg - 1] -= 1.0;
    }
    b[k] = voltage;
}

pub(crate) fn solve_compiled(
    compiled: &CompiledCircuit,
    cap_companions: &BTreeMap<String, CapacitorCompanion>,
    seeds: Option<&NonlinearSeedState>,
    config: &SolverConfig,
) -> MnaStepOutput {
    let mut diagnostics = compiled.diagnostics.clone();

    if compiled.has_fatal_errors {
        return MnaStepOutput {
            converged: false,
            newton_iterations: 0,
            max_residual: f64::INFINITY,
            node_voltages: BTreeMap::new(),
            vsrc_currents: Vec::new(),
            diode_junction_voltages: BTreeMap::new(),
            bjt_junction_voltages: BTreeMap::new(),
            mosfet_states: BTreeMap::new(),
            diagnostics,
        };
    }

    let num_non_gnd = compiled.num_nodes.saturating_sub(1);
    let dim = num_non_gnd + compiled.num_vsrc;
    if dim == 0 {
        let mut node_voltages = BTreeMap::new();
        node_voltages.insert(0, 0.0);
        return MnaStepOutput {
            converged: true,
            newton_iterations: 1,
            max_residual: 0.0,
            node_voltages,
            vsrc_currents: Vec::new(),
            diode_junction_voltages: BTreeMap::new(),
            bjt_junction_voltages: BTreeMap::new(),
            mosfet_states: BTreeMap::new(),
            diagnostics,
        };
    }

    let mut diode_vj: BTreeMap<String, f64> = BTreeMap::new();
    let mut bjt_vj: BTreeMap<String, (f64, f64)> = BTreeMap::new();
    let mut mosfet_st: BTreeMap<String, [f64; 5]> = BTreeMap::new();
    let mut has_nonlinear = false;

    for el in &compiled.elements {
        match el {
            CompiledElement::Diode { component_id, .. } => {
                has_nonlinear = true;
                let init_v = seeds
                    .and_then(|s| s.diodes.get(component_id).copied())
                    .unwrap_or(0.0);
                diode_vj.insert(component_id.clone(), init_v);
            }
            CompiledElement::Bjt { component_id, .. } => {
                has_nonlinear = true;
                let init_pair = seeds
                    .and_then(|s| s.bjts.get(component_id).copied())
                    .unwrap_or((0.0, 0.0));
                bjt_vj.insert(component_id.clone(), init_pair);
            }
            CompiledElement::Mosfet { component_id, .. } => {
                has_nonlinear = true;
                let init_arr = seeds
                    .and_then(|s| s.mosfets.get(component_id).copied())
                    .unwrap_or([0.0; 5]);
                mosfet_st.insert(component_id.clone(), init_arr);
            }
            _ => {}
        }
    }

    let mut prev_x = vec![0.0_f64; dim];
    let max_iters = if has_nonlinear {
        config.max_newton_iterations.max(1)
    } else {
        1
    };

    let mut final_x = vec![0.0_f64; dim];
    let mut final_res = f64::INFINITY;
    let mut converged = false;
    let mut iterations_run = 0usize;

    for iter in 1..=max_iters {
        iterations_run = iter;
        let mut a = vec![vec![0.0_f64; dim]; dim];
        let mut b = vec![0.0_f64; dim];

        for el in &compiled.elements {
            match el {
                CompiledElement::Resistor {
                    a: na,
                    b: nb,
                    resistance_ohms,
                    ..
                } => {
                    stamp_conductance(&mut a, *na, *nb, 1.0 / resistance_ohms);
                }
                CompiledElement::Potentiometer {
                    a: na,
                    wiper,
                    b: nb,
                    r_aw,
                    r_wb,
                    ..
                } => {
                    stamp_conductance(&mut a, *na, *wiper, 1.0 / r_aw);
                    stamp_conductance(&mut a, *wiper, *nb, 1.0 / r_wb);
                }
                CompiledElement::IdealVoltageSource {
                    pos,
                    neg,
                    voltage_v,
                    vsrc_idx,
                    ..
                } => {
                    stamp_voltage_source(&mut a, &mut b, num_non_gnd, *pos, *neg, *voltage_v, *vsrc_idx);
                }
                CompiledElement::PracticalVoltageSource {
                    pos,
                    neg,
                    internal_node,
                    voltage_v,
                    internal_resistance_ohms,
                    vsrc_idx,
                    ..
                } => {
                    stamp_voltage_source(
                        &mut a,
                        &mut b,
                        num_non_gnd,
                        *internal_node,
                        *neg,
                        *voltage_v,
                        *vsrc_idx,
                    );
                    stamp_conductance(&mut a, *internal_node, *pos, 1.0 / internal_resistance_ohms);
                }
                CompiledElement::CurrentSource {
                    pos,
                    neg,
                    current_a,
                    ..
                } => {
                    // Current flows out of `pos` into circuit, returning into `neg`
                    stamp_current_source(&mut b, *neg, *pos, *current_a);
                }
                CompiledElement::Capacitor {
                    component_id,
                    pos,
                    neg,
                    ..
                } => {
                    if let Some(comp) = cap_companions.get(component_id) {
                        stamp_conductance(&mut a, *pos, *neg, comp.g_eq);
                        stamp_current_source(&mut b, *neg, *pos, comp.i_eq);
                    }
                }
                CompiledElement::Switch {
                    a: na,
                    b: nb,
                    closed,
                    r_on_ohms,
                    ..
                } => {
                    if *closed {
                        stamp_conductance(&mut a, *na, *nb, 1.0 / r_on_ohms);
                    }
                }
                CompiledElement::Diode {
                    component_id,
                    anode,
                    cathode,
                    internal_node,
                    params,
                    ..
                } => {
                    let vj = diode_vj[component_id];
                    let eval = evaluate_junction(params, vj);
                    let j_pos = if params.rs_ohms > 0.0 {
                        stamp_conductance(&mut a, *anode, *internal_node, 1.0 / params.rs_ohms);
                        *internal_node
                    } else {
                        // Tie unused internal node cleanly to anode when Rs == 0
                        stamp_conductance(&mut a, *anode, *internal_node, 1.0);
                        *anode
                    };
                    stamp_conductance(&mut a, j_pos, *cathode, eval.conductance_s);
                    stamp_current_source(&mut b, j_pos, *cathode, eval.ieq_a);
                }
                CompiledElement::Bjt {
                    component_id,
                    c,
                    b: nb,
                    e,
                    c_int,
                    b_int,
                    e_int,
                    params,
                } => {
                    if params.rc_ohms > 0.0 {
                        stamp_conductance(&mut a, *c, *c_int, 1.0 / params.rc_ohms);
                    }
                    if params.rb_ohms > 0.0 {
                        stamp_conductance(&mut a, *nb, *b_int, 1.0 / params.rb_ohms);
                    }
                    if params.re_ohms > 0.0 {
                        stamp_conductance(&mut a, *e, *e_int, 1.0 / params.re_ohms);
                    }
                    let (vbe, vbc) = bjt_vj[component_id];
                    let eval = evaluate_bjt(params, vbe, vbc);
                    stamp_multi_terminal(
                        &mut a,
                        &mut b,
                        [*c_int, *b_int, *e_int],
                        &eval.jacobian,
                        &eval.ieq,
                    );
                }
                CompiledElement::Mosfet {
                    component_id,
                    g,
                    d,
                    s,
                    body,
                    d_int,
                    s_int,
                    bd_int,
                    params,
                } => {
                    if params.rd_ohms > 0.0 {
                        stamp_conductance(&mut a, *d, *d_int, 1.0 / params.rd_ohms);
                    }
                    if params.rs_ohms > 0.0 {
                        stamp_conductance(&mut a, *s, *s_int, 1.0 / params.rs_ohms);
                    }
                    // High-impedance gate leakage / G_min conditioning to body
                    let g_gate = params.g_gate_leak_s + params.g_min;
                    stamp_conductance(&mut a, *g, *body, g_gate);

                    let st = mosfet_st[component_id];
                    let ch = evaluate_mosfet_channel(params, st[0], st[1], st[2], st[3]);
                    let [dg, dd, ds, db] = ch.grads;
                    let j_mos = [
                        [0.0, 0.0, 0.0, 0.0],
                        [dg, dd, ds, db],
                        [-dg, -dd, -ds, -db],
                        [0.0, 0.0, 0.0, 0.0],
                    ];
                    let ieq_mos = [0.0, ch.ieq_a, -ch.ieq_a, 0.0];
                    stamp_multi_terminal(
                        &mut a,
                        &mut b,
                        [*g, *d_int, *s_int, *body],
                        &j_mos,
                        &ieq_mos,
                    );

                    // Intrinsic body diode across body <-> d_int (polarity-dependent)
                    let (bd_anode_ext, bd_cathode) = match params.polarity {
                        MosfetPolarity::Nmos => (*body, *d_int),
                        MosfetPolarity::Pmos => (*d_int, *body),
                    };
                    let bd_eval = evaluate_junction(&params.body_diode, st[4]);
                    let bd_j_pos = if params.body_diode.rs_ohms > 0.0 {
                        stamp_conductance(
                            &mut a,
                            bd_anode_ext,
                            *bd_int,
                            1.0 / params.body_diode.rs_ohms,
                        );
                        *bd_int
                    } else {
                        bd_anode_ext
                    };
                    stamp_conductance(&mut a, bd_j_pos, bd_cathode, bd_eval.conductance_s);
                    stamp_current_source(&mut b, bd_j_pos, bd_cathode, bd_eval.ieq_a);
                }
                CompiledElement::ResistiveWire {
                    from,
                    to,
                    resistance_ohms,
                    ..
                } => {
                    stamp_conductance(&mut a, *from, *to, 1.0 / resistance_ohms);
                }
                CompiledElement::CurrentProbeWire {
                    from,
                    to,
                    vsrc_idx,
                    ..
                } => {
                    stamp_voltage_source(&mut a, &mut b, num_non_gnd, *from, *to, 0.0, *vsrc_idx);
                }
            }
        }

        let x = match solve_linear_system(&a, &b) {
            Ok(sol) => sol,
            Err(err) => {
                diagnostics.push(Diagnostic {
                    code: DiagnosticCode::SingularMatrix,
                    severity: DiagnosticSeverity::Error,
                    message: err.to_string(),
                    component_id: None,
                    node_id: None,
                });
                return MnaStepOutput {
                    converged: false,
                    newton_iterations: iter,
                    max_residual: f64::INFINITY,
                    node_voltages: BTreeMap::new(),
                    vsrc_currents: Vec::new(),
                    diode_junction_voltages: diode_vj,
                    bjt_junction_voltages: bjt_vj,
                    mosfet_states: mosfet_st,
                    diagnostics,
                };
            }
        };

        let linear_res = max_residual(&a, &x, &b);
        final_x = x.clone();
        final_res = linear_res;

        if !has_nonlinear {
            converged = linear_res <= config.residual_tol;
            break;
        }

        // Update diode junction voltages with SPICE-style logarithmic step limiting
        let mut max_step = 0.0_f64;
        let mut max_clamp_diff = 0.0_f64;
        let mut max_nl_kcl_err = 0.0_f64;

        for (xi, px) in x.iter().zip(prev_x.iter()) {
            let tol = config.abs_tol + config.rel_tol * xi.abs().max(px.abs());
            let diff = (xi - px).abs();
            if diff > tol && diff > max_step {
                max_step = diff;
            }
        }

        let node_v = |n: usize| -> f64 {
            if n == 0 {
                0.0
            } else {
                x[n - 1]
            }
        };

        for el in &compiled.elements {
            match el {
                CompiledElement::Diode {
                    component_id,
                    anode,
                    cathode,
                    internal_node,
                    params,
                    ..
                } => {
                    let v_old = diode_vj[component_id];
                    let j_pos = if params.rs_ohms > 0.0 {
                        *internal_node
                    } else {
                        *anode
                    };
                    let v_raw = node_v(j_pos) - node_v(*cathode);
                    let v_next = limit_junction_voltage(v_raw, v_old, params);
                    let clamp_diff = (v_next - v_raw).abs();
                    if clamp_diff > max_clamp_diff {
                        max_clamp_diff = clamp_diff;
                    }
                    let dv = (v_next - v_old).abs();
                    let tol = config.abs_tol + config.rel_tol * v_next.abs().max(v_old.abs());
                    if dv > tol && dv > max_step {
                        max_step = dv;
                    }

                    // True nonlinear constitutive check: I_Rs == I_shockley(v_raw)
                    let eval_raw = evaluate_junction(params, v_raw);
                    if params.rs_ohms > 0.0 {
                        let i_rs = (node_v(*anode) - node_v(*internal_node)) / params.rs_ohms;
                        let kcl_err = (i_rs - eval_raw.current_a).abs();
                        if kcl_err > max_nl_kcl_err {
                            max_nl_kcl_err = kcl_err;
                        }
                    } else {
                        let eval_old = evaluate_junction(params, v_old);
                        let cur_err = (eval_raw.current_a - eval_old.current_a).abs();
                        if cur_err > max_nl_kcl_err {
                            max_nl_kcl_err = cur_err;
                        }
                    }

                    diode_vj.insert(component_id.clone(), v_next);
                }
                CompiledElement::Bjt {
                    component_id,
                    c,
                    b: nb,
                    e,
                    c_int,
                    b_int,
                    e_int,
                    params,
                } => {
                    let (vbe_old, vbc_old) = bjt_vj[component_id];
                    let s = params.polarity_sign();
                    let vbe_raw = s * (node_v(*b_int) - node_v(*e_int));
                    let vbc_raw = s * (node_v(*b_int) - node_v(*c_int));
                    let (vbe_next, vbc_next) =
                        limit_bjt_voltages(vbe_raw, vbe_old, vbc_raw, vbc_old, params);

                    max_clamp_diff = max_clamp_diff
                        .max((vbe_next - vbe_raw).abs())
                        .max((vbc_next - vbc_raw).abs());
                    let d_be = (vbe_next - vbe_old).abs();
                    let tol_be = config.abs_tol + config.rel_tol * vbe_next.abs().max(vbe_old.abs());
                    if d_be > tol_be && d_be > max_step {
                        max_step = d_be;
                    }
                    let d_bc = (vbc_next - vbc_old).abs();
                    let tol_bc = config.abs_tol + config.rel_tol * vbc_next.abs().max(vbc_old.abs());
                    if d_bc > tol_bc && d_bc > max_step {
                        max_step = d_bc;
                    }

                    let eval_raw = evaluate_bjt(params, vbe_raw, vbc_raw);
                    let eval_old = evaluate_bjt(params, vbe_old, vbc_old);
                    if params.rc_ohms > 0.0 {
                        let ic_ext = (node_v(*c) - node_v(*c_int)) / params.rc_ohms;
                        max_nl_kcl_err = max_nl_kcl_err.max((ic_ext - eval_raw.currents[0]).abs());
                    } else {
                        max_nl_kcl_err =
                            max_nl_kcl_err.max((eval_raw.currents[0] - eval_old.currents[0]).abs());
                    }
                    if params.rb_ohms > 0.0 {
                        let ib_ext = (node_v(*nb) - node_v(*b_int)) / params.rb_ohms;
                        max_nl_kcl_err = max_nl_kcl_err.max((ib_ext - eval_raw.currents[1]).abs());
                    } else {
                        max_nl_kcl_err =
                            max_nl_kcl_err.max((eval_raw.currents[1] - eval_old.currents[1]).abs());
                    }
                    if params.re_ohms > 0.0 {
                        let ie_ext = (node_v(*e) - node_v(*e_int)) / params.re_ohms;
                        max_nl_kcl_err = max_nl_kcl_err.max((ie_ext - eval_raw.currents[2]).abs());
                    } else {
                        max_nl_kcl_err =
                            max_nl_kcl_err.max((eval_raw.currents[2] - eval_old.currents[2]).abs());
                    }

                    bjt_vj.insert(component_id.clone(), (vbe_next, vbc_next));
                }
                CompiledElement::Mosfet {
                    component_id,
                    g,
                    d_int,
                    s_int,
                    body,
                    bd_int,
                    params,
                    ..
                } => {
                    let st_old = mosfet_st[component_id];
                    let vg_raw = node_v(*g);
                    let vd_raw = node_v(*d_int);
                    let vs_raw = node_v(*s_int);
                    let vb_raw = node_v(*body);
                    let s = params.polarity_sign();

                    // Normalized gate-source drive (taking inverted D/S swap into account)
                    let inv_raw = s * (vd_raw - vs_raw) < 0.0;
                    let vsrc_raw = if inv_raw { vd_raw } else { vs_raw };
                    let vgs_norm_raw = s * (vg_raw - vsrc_raw);

                    let inv_old = s * (st_old[1] - st_old[2]) < 0.0;
                    let vsrc_old = if inv_old { st_old[1] } else { st_old[2] };
                    let vgs_norm_old = s * (st_old[0] - vsrc_old);

                    let vgs_norm_next = limit_mosfet_vgs(vgs_norm_raw, vgs_norm_old, params.vth_v);
                    let vg_next = vsrc_raw + s * vgs_norm_next;
                    max_clamp_diff = max_clamp_diff.max((vgs_norm_next - vgs_norm_raw).abs());

                    // Body diode voltage limit
                    let (bd_anode_ext, bd_cathode) = match params.polarity {
                        MosfetPolarity::Nmos => (*body, *d_int),
                        MosfetPolarity::Pmos => (*d_int, *body),
                    };
                    let bd_j_pos = if params.body_diode.rs_ohms > 0.0 {
                        *bd_int
                    } else {
                        bd_anode_ext
                    };
                    let vbd_raw = node_v(bd_j_pos) - node_v(bd_cathode);
                    let vbd_next = limit_junction_voltage(vbd_raw, st_old[4], &params.body_diode);
                    max_clamp_diff = max_clamp_diff.max((vbd_next - vbd_raw).abs());

                    let next_arr = [vg_next, vd_raw, vs_raw, vb_raw, vbd_next];
                    for k in 0..5 {
                        let d = (next_arr[k] - st_old[k]).abs();
                        let tol =
                            config.abs_tol + config.rel_tol * next_arr[k].abs().max(st_old[k].abs());
                        if d > tol && d > max_step {
                            max_step = d;
                        }
                    }

                    let ch_raw = evaluate_mosfet_channel(params, vg_raw, vd_raw, vs_raw, vb_raw);
                    let ch_old =
                        evaluate_mosfet_channel(params, st_old[0], st_old[1], st_old[2], st_old[3]);
                    max_nl_kcl_err = max_nl_kcl_err.max((ch_raw.i_ds_a - ch_old.i_ds_a).abs());

                    let bd_eval_raw = evaluate_junction(&params.body_diode, vbd_raw);
                    if params.body_diode.rs_ohms > 0.0 {
                        let i_bd_rs =
                            (node_v(bd_anode_ext) - node_v(*bd_int)) / params.body_diode.rs_ohms;
                        max_nl_kcl_err = max_nl_kcl_err.max((i_bd_rs - bd_eval_raw.current_a).abs());
                    } else {
                        let bd_eval_old = evaluate_junction(&params.body_diode, st_old[4]);
                        max_nl_kcl_err =
                            max_nl_kcl_err.max((bd_eval_raw.current_a - bd_eval_old.current_a).abs());
                    }

                    mosfet_st.insert(component_id.clone(), next_arr);
                }
                _ => {}
            }
        }

        final_res = linear_res.max(max_nl_kcl_err);
        prev_x = x;

        if iter > 1
            && max_step == 0.0
            && max_clamp_diff <= config.abs_tol
            && final_res <= config.residual_tol
        {
            converged = true;
            break;
        }
    }

    if !converged {
        diagnostics.push(Diagnostic {
            code: DiagnosticCode::NonConvergence,
            severity: DiagnosticSeverity::Error,
            message: format!(
                "Newton-Raphson failed to converge within {iterations_run} iteration(s) (residual={final_res:.3e})."
            ),
            component_id: None,
            node_id: None,
        });
    }

    let mut node_voltages = BTreeMap::new();
    node_voltages.insert(0, 0.0);
    for n in 1..compiled.num_nodes {
        node_voltages.insert(n, final_x[n - 1]);
    }
    let vsrc_currents = final_x[num_non_gnd..].to_vec();

    MnaStepOutput {
        converged,
        newton_iterations: iterations_run,
        max_residual: final_res,
        node_voltages,
        vsrc_currents,
        diode_junction_voltages: diode_vj,
        bjt_junction_voltages: bjt_vj,
        mosfet_states: mosfet_st,
        diagnostics,
    }
}

pub(crate) struct ExtractedResults {
    pub terminal_voltages: BTreeMap<String, f64>,
    pub branch_currents: BTreeMap<String, f64>,
    pub wire_currents: BTreeMap<String, f64>,
    pub component_states: BTreeMap<String, ComponentOperatingState>,
}

pub(crate) fn extract_results(
    compiled: &CompiledCircuit,
    step: &MnaStepOutput,
    cap_companions: &BTreeMap<String, CapacitorCompanion>,
) -> ExtractedResults {
    let mut terminal_voltages = BTreeMap::new();
    let mut branch_currents = BTreeMap::new();
    let mut wire_currents = BTreeMap::new();
    let mut component_states = BTreeMap::new();

    if !step.converged {
        return ExtractedResults {
            terminal_voltages,
            branch_currents,
            wire_currents,
            component_states,
        };
    }

    let v = |n: usize| -> f64 { step.node_voltages.get(&n).copied().unwrap_or(0.0) };

    for (term_key, &node) in &compiled.terminal_nodes {
        terminal_voltages.insert(term_key.clone(), v(node));
    }

    for el in &compiled.elements {
        match el {
            CompiledElement::Resistor {
                component_id,
                a,
                b,
                resistance_ohms,
            } => {
                let dv = v(*a) - v(*b);
                let i = dv / resistance_ohms;
                branch_currents.insert(component_id.clone(), i);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Resistor {
                        voltage_drop_v: dv,
                        current_a: i,
                        power_w: dv * i,
                    },
                );
            }
            CompiledElement::Potentiometer {
                component_id,
                a,
                wiper,
                b,
                r_aw,
                r_wb,
            } => {
                let dv_aw = v(*a) - v(*wiper);
                let dv_wb = v(*wiper) - v(*b);
                let i_a = dv_aw / r_aw;
                let i_b = dv_wb / r_wb;
                branch_currents.insert(format!("{component_id}:a_w"), i_a);
                branch_currents.insert(format!("{component_id}:w_b"), i_b);
                branch_currents.insert(component_id.clone(), i_a);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Potentiometer {
                        current_aw_a: i_a,
                        current_wb_a: i_b,
                        power_w: dv_aw * i_a + dv_wb * i_b,
                    },
                );
            }
            CompiledElement::IdealVoltageSource {
                component_id,
                pos,
                neg,
                vsrc_idx,
                ..
            } => {
                let delivered = -step.vsrc_currents[*vsrc_idx];
                let dv = v(*pos) - v(*neg);
                branch_currents.insert(component_id.clone(), delivered);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::VoltageSource {
                        voltage_v: dv,
                        delivered_current_a: delivered,
                        power_w: dv * delivered,
                    },
                );
            }
            CompiledElement::PracticalVoltageSource {
                component_id,
                pos,
                neg,
                vsrc_idx,
                ..
            } => {
                let delivered = -step.vsrc_currents[*vsrc_idx];
                let dv = v(*pos) - v(*neg);
                branch_currents.insert(component_id.clone(), delivered);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::VoltageSource {
                        voltage_v: dv,
                        delivered_current_a: delivered,
                        power_w: dv * delivered,
                    },
                );
            }
            CompiledElement::CurrentSource {
                component_id,
                pos,
                neg,
                current_a,
            } => {
                let dv = v(*pos) - v(*neg);
                branch_currents.insert(component_id.clone(), *current_a);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::CurrentSource {
                        current_a: *current_a,
                        voltage_drop_v: dv,
                    },
                );
            }
            CompiledElement::Capacitor {
                component_id,
                pos,
                neg,
                capacitance_f,
                ..
            } => {
                let v_c = v(*pos) - v(*neg);
                let i_c = if let Some(comp) = cap_companions.get(component_id) {
                    comp.g_eq * v_c - comp.i_eq
                } else {
                    0.0
                };
                branch_currents.insert(component_id.clone(), i_c);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Capacitor {
                        voltage_v: v_c,
                        current_a: i_c,
                        energy_j: 0.5 * capacitance_f * v_c * v_c,
                    },
                );
            }
            CompiledElement::Switch {
                component_id,
                a,
                b,
                closed,
                r_on_ohms,
                is_push_button,
            } => {
                let i = if *closed {
                    (v(*a) - v(*b)) / r_on_ohms
                } else {
                    0.0
                };
                branch_currents.insert(component_id.clone(), i);
                let state = if *is_push_button {
                    ComponentOperatingState::PushButton {
                        pressed: *closed,
                        current_a: i,
                    }
                } else {
                    ComponentOperatingState::Switch {
                        closed: *closed,
                        current_a: i,
                    }
                };
                component_states.insert(component_id.clone(), state);
            }
            CompiledElement::Diode {
                component_id,
                anode,
                cathode,
                internal_node,
                params,
                device_kind,
            } => {
                let dv = v(*anode) - v(*cathode);
                let j_pos = if params.rs_ohms > 0.0 {
                    *internal_node
                } else {
                    *anode
                };
                let vj = v(j_pos) - v(*cathode);
                let i = if params.rs_ohms > 0.0 {
                    (v(*anode) - v(*internal_node)) / params.rs_ohms
                } else {
                    evaluate_junction(params, vj).current_a
                };
                let region = classify_diode_region(params, vj, i);
                let clamping = matches!(
                    region,
                    DiodeOperatingRegion::ReverseBreakdown
                        | DiodeOperatingRegion::ClampingPositive
                        | DiodeOperatingRegion::ClampingNegative
                );
                let conducting = match device_kind {
                    DiodeDeviceKind::Zener | DiodeDeviceKind::Tvs => i.abs() > 1e-6,
                    DiodeDeviceKind::Standard => i > 1e-6 || clamping,
                    DiodeDeviceKind::Led => i > 1e-6,
                };
                let power_w = dv * i;
                branch_currents.insert(component_id.clone(), i);
                let state = match device_kind {
                    DiodeDeviceKind::Led => ComponentOperatingState::Led {
                        voltage_v: dv,
                        junction_voltage_v: vj,
                        current_a: i,
                        conducting,
                        region,
                        power_w,
                    },
                    DiodeDeviceKind::Zener => ComponentOperatingState::ZenerDiode {
                        voltage_v: dv,
                        junction_voltage_v: vj,
                        current_a: i,
                        conducting,
                        region,
                        power_w,
                    },
                    DiodeDeviceKind::Tvs => ComponentOperatingState::TvsDiode {
                        voltage_v: dv,
                        junction_voltage_v: vj,
                        current_a: i,
                        conducting,
                        clamping,
                        region,
                        power_w,
                    },
                    DiodeDeviceKind::Standard => ComponentOperatingState::Diode {
                        voltage_v: dv,
                        junction_voltage_v: vj,
                        current_a: i,
                        conducting,
                        region,
                        power_w,
                    },
                };
                component_states.insert(component_id.clone(), state);
            }
            CompiledElement::Bjt {
                component_id,
                c,
                b,
                e,
                c_int,
                b_int,
                e_int,
                params,
            } => {
                let s = params.polarity_sign();
                let vbe_int = s * (v(*b_int) - v(*e_int));
                let vbc_int = s * (v(*b_int) - v(*c_int));
                let eval = evaluate_bjt(params, vbe_int, vbc_int);
                let [ic_a, ib_a, ie_a] = eval.currents;
                let region = classify_bjt_region(&eval, vbe_int, vbc_int);

                let vbe_ext = v(*b) - v(*e);
                let vbc_ext = v(*b) - v(*c);
                let vce_ext = v(*c) - v(*e);
                let power_w = v(*c) * ic_a + v(*b) * ib_a + v(*e) * ie_a;

                branch_currents.insert(component_id.clone(), ic_a);
                branch_currents.insert(format!("{component_id}:c"), ic_a);
                branch_currents.insert(format!("{component_id}:b"), ib_a);
                branch_currents.insert(format!("{component_id}:e"), ie_a);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Bjt {
                        polarity: params.polarity,
                        vbe_v: vbe_ext,
                        vbc_v: vbc_ext,
                        vce_v: vce_ext,
                        ic_a,
                        ib_a,
                        ie_a,
                        region,
                        power_w,
                    },
                );
            }
            CompiledElement::Mosfet {
                component_id,
                g,
                d,
                s,
                body,
                d_int,
                s_int,
                bd_int,
                params,
            } => {
                let vg = v(*g);
                let vd_i = v(*d_int);
                let vs_i = v(*s_int);
                let vb = v(*body);
                let ch = evaluate_mosfet_channel(params, vg, vd_i, vs_i, vb);

                let g_gate = params.g_gate_leak_s + params.g_min;
                let i_gate = g_gate * (vg - vb);

                let (bd_anode_ext, bd_cathode) = match params.polarity {
                    MosfetPolarity::Nmos => (*body, *d_int),
                    MosfetPolarity::Pmos => (*d_int, *body),
                };
                let bd_j_pos = if params.body_diode.rs_ohms > 0.0 {
                    *bd_int
                } else {
                    bd_anode_ext
                };
                let v_bd = v(bd_j_pos) - v(bd_cathode);
                let i_bd = evaluate_junction(&params.body_diode, v_bd).current_a;

                let (id_a, is_net, ib_net) = match params.polarity {
                    MosfetPolarity::Nmos => (ch.i_ds_a - i_bd, -ch.i_ds_a, -i_gate + i_bd),
                    MosfetPolarity::Pmos => (ch.i_ds_a + i_bd, -ch.i_ds_a, -i_gate - i_bd),
                };
                let (is_a, ib_a) = if params.body_tied_to_source {
                    (is_net + ib_net, 0.0)
                } else {
                    (is_net, ib_net)
                };

                let vgs_ext = v(*g) - v(*s);
                let vds_ext = v(*d) - v(*s);
                let vbs_ext = v(*body) - v(*s);
                let power_w = if params.body_tied_to_source {
                    v(*g) * i_gate + v(*d) * id_a + v(*s) * is_a
                } else {
                    v(*g) * i_gate + v(*d) * id_a + v(*s) * is_a + v(*body) * ib_a
                };

                branch_currents.insert(component_id.clone(), id_a);
                branch_currents.insert(format!("{component_id}:d"), id_a);
                branch_currents.insert(format!("{component_id}:g"), i_gate);
                branch_currents.insert(format!("{component_id}:s"), is_a);
                branch_currents.insert(format!("{component_id}:b"), ib_a);

                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Mosfet {
                        polarity: params.polarity,
                        vgs_v: vgs_ext,
                        vds_v: vds_ext,
                        vbs_v: vbs_ext,
                        id_a,
                        ig_a: i_gate,
                        is_a,
                        ib_a,
                        body_diode_current_a: i_bd,
                        gm_s: ch.gm_s,
                        gds_s: ch.gds_s,
                        region: ch.region,
                        power_w,
                    },
                );
            }
            CompiledElement::ResistiveWire {
                wire_id,
                from,
                to,
                resistance_ohms,
            } => {
                wire_currents.insert(wire_id.clone(), (v(*from) - v(*to)) / resistance_ohms);
            }
            CompiledElement::CurrentProbeWire {
                wire_id, vsrc_idx, ..
            } => {
                wire_currents.insert(wire_id.clone(), step.vsrc_currents[*vsrc_idx]);
            }
        }
    }

    ExtractedResults {
        terminal_voltages,
        branch_currents,
        wire_currents,
        component_states,
    }
}

/// Solves DC operating point for the authoritative `CircuitGraph`.
/// Never silently returns unconverged iterations as valid.
pub fn solve_dc(graph: &CircuitGraph, config: &SolverConfig) -> DcSolution {
    let compiled = compile_graph(graph, CompilationMode::Dc);
    let empty_caps = BTreeMap::new();
    let step = solve_compiled(&compiled, &empty_caps, None, config);
    let extracted = extract_results(&compiled, &step, &empty_caps);

    DcSolution {
        converged: step.converged,
        newton_iterations: step.newton_iterations,
        max_residual: step.max_residual,
        node_voltages: step.node_voltages,
        terminal_voltages: extracted.terminal_voltages,
        branch_currents: extracted.branch_currents,
        wire_currents: extracted.wire_currents,
        component_states: extracted.component_states,
        diode_junction_voltages: step.diode_junction_voltages,
        diagnostics: step.diagnostics,
    }
}

/// Independently verifies Kirchhoff's Current Law (at every non-ground node) and
/// Kirchhoff's Voltage Law / branch constitutive equations on a converged DC solution.
pub fn verify_kcl_kvl(graph: &CircuitGraph, sol: &DcSolution) -> KclKvlReport {
    if !sol.converged {
        return KclKvlReport {
            max_kcl_error_a: f64::INFINITY,
            max_kvl_error_v: f64::INFINITY,
        };
    }

    let compiled = compile_graph(graph, CompilationMode::Dc);
    let v = |n: usize| -> f64 { sol.node_voltages.get(&n).copied().unwrap_or(0.0) };

    // Sum currents leaving each non-ground node
    let mut kcl_sum = vec![0.0_f64; compiled.num_nodes];
    let mut max_kvl_error_v = 0.0_f64;

    let mut add_kcl = |from: usize, to: usize, current_from_to: f64| {
        if from > 0 {
            kcl_sum[from] += current_from_to;
        }
        if to > 0 {
            kcl_sum[to] -= current_from_to;
        }
    };

    for el in &compiled.elements {
        match el {
            CompiledElement::Resistor {
                component_id,
                a,
                b,
                resistance_ohms,
            } => {
                let i = sol.branch_currents[component_id];
                add_kcl(*a, *b, i);
                let err_v = ((v(*a) - v(*b)) - i * resistance_ohms).abs();
                max_kvl_error_v = max_kvl_error_v.max(err_v);
            }
            CompiledElement::Potentiometer {
                component_id,
                a,
                wiper,
                b,
                r_aw,
                r_wb,
            } => {
                let i_aw = sol.branch_currents[&format!("{component_id}:a_w")];
                let i_wb = sol.branch_currents[&format!("{component_id}:w_b")];
                add_kcl(*a, *wiper, i_aw);
                add_kcl(*wiper, *b, i_wb);
                max_kvl_error_v = max_kvl_error_v.max(((v(*a) - v(*wiper)) - i_aw * r_aw).abs());
                max_kvl_error_v = max_kvl_error_v.max(((v(*wiper) - v(*b)) - i_wb * r_wb).abs());
            }
            CompiledElement::IdealVoltageSource {
                component_id,
                pos,
                neg,
                voltage_v,
                ..
            } => {
                let i_delivered = sol.branch_currents[component_id];
                // Delivered out of pos => entering pos from external is -i_delivered
                add_kcl(*neg, *pos, i_delivered);
                max_kvl_error_v = max_kvl_error_v.max(((v(*pos) - v(*neg)) - voltage_v).abs());
            }
            CompiledElement::PracticalVoltageSource {
                component_id,
                pos,
                neg,
                internal_node,
                voltage_v,
                internal_resistance_ohms,
                ..
            } => {
                let i_delivered = sol.branch_currents[component_id];
                add_kcl(*neg, *internal_node, i_delivered);
                let i_r = (v(*internal_node) - v(*pos)) / internal_resistance_ohms;
                add_kcl(*internal_node, *pos, i_r);
                max_kvl_error_v =
                    max_kvl_error_v.max(((v(*internal_node) - v(*neg)) - voltage_v).abs());
                let terminal_dv = v(*pos) - v(*neg);
                let expected_dv = voltage_v - i_delivered * internal_resistance_ohms;
                max_kvl_error_v = max_kvl_error_v.max((terminal_dv - expected_dv).abs());
            }
            CompiledElement::CurrentSource {
                pos,
                neg,
                current_a,
                ..
            } => {
                add_kcl(*neg, *pos, *current_a);
            }
            CompiledElement::Capacitor { .. } => {}
            CompiledElement::Switch {
                component_id,
                a,
                b,
                closed,
                r_on_ohms,
                ..
            } => {
                let i = sol.branch_currents[component_id];
                add_kcl(*a, *b, i);
                if *closed {
                    max_kvl_error_v = max_kvl_error_v.max(((v(*a) - v(*b)) - i * r_on_ohms).abs());
                }
            }
            CompiledElement::Diode {
                component_id,
                anode,
                cathode,
                internal_node,
                params,
                ..
            } => {
                let i_d = sol.branch_currents[component_id];
                if params.rs_ohms > 0.0 {
                    add_kcl(*anode, *internal_node, i_d);
                    let vj = v(*internal_node) - v(*cathode);
                    let eval = evaluate_junction(params, vj);
                    add_kcl(*internal_node, *cathode, eval.current_a);
                    let v_expected = vj + i_d * params.rs_ohms;
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*anode) - v(*cathode)) - v_expected).abs());
                } else {
                    let vj = v(*anode) - v(*cathode);
                    let eval = evaluate_junction(params, vj);
                    add_kcl(*anode, *cathode, eval.current_a);
                }
            }
            CompiledElement::Bjt {
                component_id,
                c,
                b,
                e,
                c_int,
                b_int,
                e_int,
                params,
            } => {
                let ic = sol.branch_currents[&format!("{component_id}:c")];
                let ib = sol.branch_currents[&format!("{component_id}:b")];
                let ie = sol.branch_currents[&format!("{component_id}:e")];
                if params.rc_ohms > 0.0 {
                    add_kcl(*c, *c_int, ic);
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*c) - v(*c_int)) - ic * params.rc_ohms).abs());
                }
                if params.rb_ohms > 0.0 {
                    add_kcl(*b, *b_int, ib);
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*b) - v(*b_int)) - ib * params.rb_ohms).abs());
                }
                if params.re_ohms > 0.0 {
                    add_kcl(*e, *e_int, ie);
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*e) - v(*e_int)) - ie * params.re_ohms).abs());
                }
                add_kcl(*c_int, 0, ic);
                add_kcl(*b_int, 0, ib);
                add_kcl(*e_int, 0, ie);
            }
            CompiledElement::Mosfet {
                component_id,
                g,
                d,
                s,
                body,
                d_int,
                s_int,
                bd_int,
                params,
            } => {
                let vg = v(*g);
                let vd_i = v(*d_int);
                let vs_i = v(*s_int);
                let vb = v(*body);
                let ch = evaluate_mosfet_channel(params, vg, vd_i, vs_i, vb);
                let ig = (params.g_gate_leak_s + params.g_min) * (vg - vb);
                add_kcl(*g, *body, ig);

                let id_ext = sol.branch_currents[&format!("{component_id}:d")];
                let is_pin = sol.branch_currents[&format!("{component_id}:s")];
                let ib_pin = sol.branch_currents[&format!("{component_id}:b")];

                if params.rd_ohms > 0.0 {
                    add_kcl(*d, *d_int, id_ext);
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*d) - v(*d_int)) - id_ext * params.rd_ohms).abs());
                }
                if params.rs_ohms > 0.0 {
                    let i_rs_drop = if params.body_tied_to_source {
                        is_pin - (-ig + match params.polarity {
                            MosfetPolarity::Nmos => {
                                let bd_j_pos = if params.body_diode.rs_ohms > 0.0 { *bd_int } else { *body };
                                evaluate_junction(&params.body_diode, v(bd_j_pos) - vd_i).current_a
                            }
                            MosfetPolarity::Pmos => {
                                let bd_j_pos = if params.body_diode.rs_ohms > 0.0 { *bd_int } else { *d_int };
                                -evaluate_junction(&params.body_diode, v(bd_j_pos) - vb).current_a
                            }
                        })
                    } else {
                        is_pin
                    };
                    add_kcl(*s, *s_int, i_rs_drop);
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*s) - v(*s_int)) - i_rs_drop * params.rs_ohms).abs());
                }

                // Channel current d_int -> s_int
                add_kcl(*d_int, *s_int, ch.i_ds_a);

                // Body diode KCL
                let (bd_anode_ext, bd_cathode) = match params.polarity {
                    MosfetPolarity::Nmos => (*body, *d_int),
                    MosfetPolarity::Pmos => (*d_int, *body),
                };
                if params.body_diode.rs_ohms > 0.0 {
                    let vj = v(*bd_int) - v(bd_cathode);
                    let eval_bd = evaluate_junction(&params.body_diode, vj);
                    let i_rs_bd = (v(bd_anode_ext) - v(*bd_int)) / params.body_diode.rs_ohms;
                    add_kcl(bd_anode_ext, *bd_int, i_rs_bd);
                    add_kcl(*bd_int, bd_cathode, eval_bd.current_a);
                } else {
                    let vj = v(bd_anode_ext) - v(bd_cathode);
                    let eval_bd = evaluate_junction(&params.body_diode, vj);
                    add_kcl(bd_anode_ext, bd_cathode, eval_bd.current_a);
                }

                // Note unused ib_pin consistency check when 3-terminal
                let _ = ib_pin;
            }
            CompiledElement::ResistiveWire {
                wire_id,
                from,
                to,
                resistance_ohms,
            } => {
                let i = sol.wire_currents[wire_id];
                add_kcl(*from, *to, i);
                max_kvl_error_v =
                    max_kvl_error_v.max(((v(*from) - v(*to)) - i * resistance_ohms).abs());
            }
            CompiledElement::CurrentProbeWire {
                wire_id, from, to, ..
            } => {
                let i = sol.wire_currents[wire_id];
                add_kcl(*from, *to, i);
                max_kvl_error_v = max_kvl_error_v.max((v(*from) - v(*to)).abs());
            }
        }
    }

    let max_kcl_error_a = kcl_sum
        .iter()
        .skip(1)
        .map(|s| s.abs())
        .fold(0.0_f64, f64::max);

    KclKvlReport {
        max_kcl_error_a,
        max_kvl_error_v,
    }
}
