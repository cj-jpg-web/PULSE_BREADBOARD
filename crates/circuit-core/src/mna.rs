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
use crate::inductor::InductorCompanion;
use crate::mosfet::{
    evaluate_mosfet_channel, limit_mosfet_vgs, MosfetOperatingRegion, MosfetPolarity,
};
use crate::linalg::{max_residual, solve_linear_system};
use crate::types::{Diagnostic, DiagnosticCode, DiagnosticSeverity};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::f64::consts::{PI, SQRT_2};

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
            max_newton_iterations: 200,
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
        #[serde(default)]
        failed_open: bool,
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
    DpstSwitch {
        closed: bool,
        pole1_current_a: f64,
        pole2_current_a: f64,
    },
    Fuse {
        current_a: f64,
        i2t_accumulated_a2s: f64,
        i2t_melt_a2s: f64,
        blown: bool,
    },
    Inductor {
        voltage_v: f64,
        current_a: f64,
        energy_j: f64,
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
    AcSource {
        instant_voltage_v: f64,
        v_rms: f64,
        freq_hz: f64,
        delivered_current_a: f64,
        power_w: f64,
    },
    CurrentSource {
        current_a: f64,
        voltage_drop_v: f64,
    },
    Transformer {
        v_pri_v: f64,
        v_sec_v: f64,
        i_pri_a: f64,
        i_sec_a: f64,
        turns_ratio: f64,
    },
    CurrentTransformer {
        i_pri_a: f64,
        i_sec_a: f64,
        v_sec_v: f64,
        turns_ratio: f64,
        cancelled: bool,
        open_secondary_hazard: bool,
    },
    BuckRegulator {
        v_in_v: f64,
        v_out_v: f64,
        i_in_a: f64,
        i_out_a: f64,
        regulating: bool,
        uvlo: bool,
        destroyed: bool,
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
pub(crate) struct RuntimeFaultState {
    pub fuse_blown: BTreeMap<String, bool>,
    pub fuse_i2t: BTreeMap<String, f64>,
    pub diode_failed: BTreeMap<String, bool>,
    pub buck_destroyed: BTreeMap<String, bool>,
}

#[derive(Debug, Clone, Default)]
pub(crate) struct NonlinearSeedState {
    pub diodes: BTreeMap<String, f64>,
    pub bjts: BTreeMap<String, (f64, f64)>,
    pub mosfets: BTreeMap<String, [f64; 5]>,
    pub bucks: BTreeMap<String, (f64, f64, f64)>,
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
    pub buck_states: BTreeMap<String, (f64, f64, f64)>,
    pub diagnostics: Vec<Diagnostic>,
}

#[inline]
pub(crate) fn ac_source_instant_voltage(
    v_rms: f64,
    freq_hz: f64,
    phase_deg: f64,
    dc_offset_v: f64,
    sim_time_s: f64,
) -> f64 {
    let angle = 2.0 * PI * freq_hz * sim_time_s + phase_deg.to_radians();
    dc_offset_v + v_rms * SQRT_2 * angle.sin()
}

fn eval_buck_branch_i_in(
    v_in: f64,
    v_out: f64,
    i_out_deliv: f64,
    v_out_v: f64,
    v_in_min_v: f64,
    efficiency: f64,
    r_out_ohms: f64,
    quiescent_a: f64,
    destroyed: bool,
) -> (f64, f64, f64, bool, bool) {
    if destroyed {
        return (1e-8 * v_in, 1.0e4, 0.0, false, false);
    }
    let k = ((v_in - v_in_min_v) / 0.25).clamp(-40.0, 40.0);
    let s = 1.0 / (1.0 + (-k).exp());
    let ds = s * (1.0 - s) / 0.25;
    let r_eff = s * r_out_ohms + (1.0 - s) * 1.0e4;
    let v_target = s * v_out_v;
    let p_cap = (v_out_v.abs() * 3.5).max(10.0);
    let p_raw = (v_out.max(0.0) * i_out_deliv.max(0.0)).max(0.0);
    let p_out = p_cap * (p_raw / p_cap).tanh();
    let v_in_denom = v_in.max(v_in_min_v.max(0.5));
    let i_in = 1e-8 * v_in + s * (quiescent_a + p_out / (efficiency * v_in_denom));
    let df_out_dvin = ds * ((r_out_ohms - 1.0e4) * i_out_deliv - v_out_v);
    (i_in, r_eff, v_target, s > 0.5, v_in < v_in_min_v && df_out_dvin.is_finite())
}

fn stamp_buck_regulator(
    a: &mut [Vec<f64>],
    b: &mut [f64],
    num_non_gnd: usize,
    vin: usize,
    vout: usize,
    gnd: usize,
    vsrc_idx: usize,
    state: (f64, f64, f64),
    v_out_v: f64,
    v_in_min_v: f64,
    efficiency: f64,
    r_out_ohms: f64,
    quiescent_a: f64,
    destroyed: bool,
) {
    let (v_in, v_out, i_out_deliv) = state;
    let (i_in, r_eff, v_target, _, _) = eval_buck_branch_i_in(
        v_in,
        v_out,
        i_out_deliv,
        v_out_v,
        v_in_min_v,
        efficiency,
        r_out_ohms,
        quiescent_a,
        destroyed,
    );

    let eps = 1e-5;
    let (i_in_p, _, _, _, _) = eval_buck_branch_i_in(
        v_in + eps,
        v_out,
        i_out_deliv,
        v_out_v,
        v_in_min_v,
        efficiency,
        r_out_ohms,
        quiescent_a,
        destroyed,
    );
    let (i_in_m, _, _, _, _) = eval_buck_branch_i_in(
        v_in - eps,
        v_out,
        i_out_deliv,
        v_out_v,
        v_in_min_v,
        efficiency,
        r_out_ohms,
        quiescent_a,
        destroyed,
    );
    let g_chord = if v_in > 0.5 && i_in > 0.0 {
        i_in / v_in
    } else {
        1e-8
    };
    let g_in = ((i_in_p - i_in_m) / (2.0 * eps)).max(g_chord).clamp(1e-8, 25.0);
    let i_in_eq = i_in - g_in * v_in;

    // Input port conductance + equivalent current source between vin and gnd
    stamp_conductance(a, vin, gnd, g_in);
    stamp_current_source(b, vin, gnd, i_in_eq);

    // Output port branch variable x_k = i_out_deliv (delivered out of vout into circuit)
    let k = num_non_gnd + vsrc_idx;
    if vout > 0 {
        a[vout - 1][k] -= 1.0;
        a[k][vout - 1] += 1.0;
    }
    if gnd > 0 {
        a[gnd - 1][k] += 1.0;
        a[k][gnd - 1] -= 1.0;
    }
    a[k][k] += r_eff;

    // Linearize v_target - r_eff * i_out with respect to v_in for synchronized UVLO
    let df_dvin = if destroyed {
        0.0
    } else {
        let s = 1.0 / (1.0 + (-((v_in - v_in_min_v) / 0.25).clamp(-40.0, 40.0)).exp());
        let ds = s * (1.0 - s) / 0.25;
        ds * ((r_out_ohms - 1.0e4) * i_out_deliv - v_out_v)
    };
    if vin > 0 {
        a[k][vin - 1] += df_dvin;
    }
    if gnd > 0 {
        a[k][gnd - 1] -= df_dvin;
    }
    b[k] = v_target + df_dvin * v_in;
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
    sim_time_s: f64,
    cap_companions: &BTreeMap<String, CapacitorCompanion>,
    ind_companions: &BTreeMap<String, InductorCompanion>,
    fault_state: &RuntimeFaultState,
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
            buck_states: BTreeMap::new(),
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
            buck_states: BTreeMap::new(),
            diagnostics,
        };
    }

    let mut diode_vj: BTreeMap<String, f64> = BTreeMap::new();
    let mut bjt_vj: BTreeMap<String, (f64, f64)> = BTreeMap::new();
    let mut mosfet_st: BTreeMap<String, [f64; 5]> = BTreeMap::new();
    let mut buck_st: BTreeMap<String, (f64, f64, f64)> = BTreeMap::new();
    let mut buck_prev_dv: BTreeMap<String, f64> = BTreeMap::new();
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
            CompiledElement::BuckRegulator { component_id, .. } => {
                has_nonlinear = true;
                let init_tri = seeds
                    .and_then(|s| s.bucks.get(component_id).copied())
                    .unwrap_or((0.0, 0.0, 0.0));
                buck_st.insert(component_id.clone(), init_tri);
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
                CompiledElement::AcVoltageSource {
                    pos,
                    neg,
                    internal_node,
                    v_rms,
                    freq_hz,
                    phase_deg,
                    dc_offset_v,
                    internal_resistance_ohms,
                    vsrc_idx,
                    ..
                } => {
                    let v_inst = ac_source_instant_voltage(
                        *v_rms,
                        *freq_hz,
                        *phase_deg,
                        *dc_offset_v,
                        sim_time_s,
                    );
                    if let (Some(int_node), Some(r_int)) = (internal_node, internal_resistance_ohms)
                    {
                        stamp_voltage_source(
                            &mut a,
                            &mut b,
                            num_non_gnd,
                            *int_node,
                            *neg,
                            v_inst,
                            *vsrc_idx,
                        );
                        stamp_conductance(&mut a, *int_node, *pos, 1.0 / r_int);
                    } else {
                        stamp_voltage_source(
                            &mut a,
                            &mut b,
                            num_non_gnd,
                            *pos,
                            *neg,
                            v_inst,
                            *vsrc_idx,
                        );
                    }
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
                CompiledElement::Inductor {
                    component_id,
                    a: na,
                    b: nb,
                    int_node,
                    series_resistance_ohms,
                    ..
                } => {
                    if *series_resistance_ohms > 0.0 {
                        stamp_conductance(&mut a, *na, *int_node, 1.0 / *series_resistance_ohms);
                    }
                    if let Some(comp) = ind_companions.get(component_id) {
                        stamp_conductance(&mut a, *int_node, *nb, comp.g_eq);
                        stamp_current_source(&mut b, *int_node, *nb, comp.i_eq);
                    }
                }
                CompiledElement::Fuse {
                    component_id,
                    a: na,
                    b: nb,
                    r_cold_ohms,
                    blown,
                    ..
                } => {
                    let is_blown = fault_state
                        .fuse_blown
                        .get(component_id)
                        .copied()
                        .unwrap_or(*blown);
                    let g = if is_blown {
                        1e-9
                    } else {
                        1.0 / r_cold_ohms.max(1e-3)
                    };
                    stamp_conductance(&mut a, *na, *nb, g);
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
                CompiledElement::DpstSwitch {
                    a1,
                    b1,
                    a2,
                    b2,
                    closed,
                    r_on_ohms,
                    ..
                } => {
                    let g = if *closed { 1.0 / r_on_ohms } else { 1e-11 };
                    stamp_conductance(&mut a, *a1, *b1, g);
                    stamp_conductance(&mut a, *a2, *b2, g);
                }
                CompiledElement::Transformer {
                    p1,
                    p2,
                    s1,
                    s2,
                    turns_ratio,
                    r_pri_ohms,
                    r_sec_ohms,
                    r_mag_ohms,
                    isolation_bleed_ohms,
                    vsrc_idx,
                    ..
                } => {
                    let k = num_non_gnd + *vsrc_idx;
                    let n = *turns_ratio;
                    stamp_conductance(&mut a, *p1, *p2, 1.0 / r_mag_ohms.max(1.0));
                    stamp_conductance(&mut a, *s2, 0, 1.0 / isolation_bleed_ohms.max(1.0));
                    stamp_conductance(&mut a, *p2, 0, 1.0 / isolation_bleed_ohms.max(1.0));
                    if *s1 > 0 {
                        a[*s1 - 1][k] -= 1.0;
                        a[k][*s1 - 1] += 1.0;
                    }
                    if *s2 > 0 {
                        a[*s2 - 1][k] += 1.0;
                        a[k][*s2 - 1] -= 1.0;
                    }
                    if *p1 > 0 {
                        a[*p1 - 1][k] += n;
                        a[k][*p1 - 1] -= n;
                    }
                    if *p2 > 0 {
                        a[*p2 - 1][k] -= n;
                        a[k][*p2 - 1] += n;
                    }
                    a[k][k] += r_sec_ohms + n * n * r_pri_ohms;
                }
                CompiledElement::CurrentTransformer {
                    p1,
                    p2,
                    s1,
                    s2,
                    sec_int,
                    turns_ratio,
                    r_pri_ohms,
                    r_sec_ohms,
                    r_clamp_open_ohms,
                    polarity_sign,
                    cancelled,
                    isolation_bleed_ohms,
                    ..
                } => {
                    stamp_conductance(&mut a, *p1, *p2, 1.0 / r_pri_ohms);
                    stamp_conductance(&mut a, *sec_int, *s1, 1.0 / r_sec_ohms);
                    stamp_conductance(&mut a, *sec_int, *s2, 1.0 / r_clamp_open_ohms);
                    stamp_conductance(&mut a, *s2, 0, 1.0 / isolation_bleed_ohms.max(1.0));
                    if !*cancelled {
                        let gm = (*polarity_sign) / (turns_ratio * r_pri_ohms);
                        if *s2 > 0 && *p1 > 0 {
                            a[*s2 - 1][*p1 - 1] += gm;
                        }
                        if *s2 > 0 && *p2 > 0 {
                            a[*s2 - 1][*p2 - 1] -= gm;
                        }
                        if *sec_int > 0 && *p1 > 0 {
                            a[*sec_int - 1][*p1 - 1] -= gm;
                        }
                        if *sec_int > 0 && *p2 > 0 {
                            a[*sec_int - 1][*p2 - 1] += gm;
                        }
                    }
                }
                CompiledElement::BuckRegulator {
                    component_id,
                    vin,
                    gnd,
                    vout,
                    v_out_v,
                    v_in_min_v,
                    efficiency,
                    r_out_ohms,
                    quiescent_a,
                    destroyed,
                    vsrc_idx,
                    ..
                } => {
                    let is_destroyed = fault_state
                        .buck_destroyed
                        .get(component_id)
                        .copied()
                        .unwrap_or(*destroyed);
                    let st = buck_st[component_id];
                    stamp_buck_regulator(
                        &mut a,
                        &mut b,
                        num_non_gnd,
                        *vin,
                        *vout,
                        *gnd,
                        *vsrc_idx,
                        st,
                        *v_out_v,
                        *v_in_min_v,
                        *efficiency,
                        *r_out_ohms,
                        *quiescent_a,
                        is_destroyed,
                    );
                }
                CompiledElement::Diode {
                    component_id,
                    anode,
                    cathode,
                    internal_node,
                    params,
                    ..
                } => {
                    let mut eff_params = *params;
                    if fault_state
                        .diode_failed
                        .get(component_id)
                        .copied()
                        .unwrap_or(false)
                    {
                        eff_params.failed_open = true;
                    }
                    let vj = diode_vj[component_id];
                    let eval = evaluate_junction(&eff_params, vj);
                    let j_pos = if eff_params.rs_ohms > 0.0 {
                        stamp_conductance(&mut a, *anode, *internal_node, 1.0 / eff_params.rs_ohms);
                        *internal_node
                    } else {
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
                    buck_states: buck_st,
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
                    let mut eff_params = *params;
                    if fault_state
                        .diode_failed
                        .get(component_id)
                        .copied()
                        .unwrap_or(false)
                    {
                        eff_params.failed_open = true;
                    }
                    let v_old = diode_vj[component_id];
                    let j_pos = if eff_params.rs_ohms > 0.0 {
                        *internal_node
                    } else {
                        *anode
                    };
                    let v_raw = node_v(j_pos) - node_v(*cathode);
                    let v_next = limit_junction_voltage(v_raw, v_old, &eff_params);
                    let clamp_diff = (v_next - v_raw).abs();
                    if clamp_diff > max_clamp_diff {
                        max_clamp_diff = clamp_diff;
                    }
                    let dv = (v_next - v_old).abs();
                    let tol = config.abs_tol + config.rel_tol * v_next.abs().max(v_old.abs());
                    if dv > tol && dv > max_step {
                        max_step = dv;
                    }

                    let eval_raw = evaluate_junction(&eff_params, v_raw);
                    if eff_params.rs_ohms > 0.0 {
                        let i_rs = (node_v(*anode) - node_v(*internal_node)) / eff_params.rs_ohms;
                        let kcl_err = (i_rs - eval_raw.current_a).abs();
                        if kcl_err > max_nl_kcl_err {
                            max_nl_kcl_err = kcl_err;
                        }
                    } else {
                        let eval_old = evaluate_junction(&eff_params, v_old);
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
                CompiledElement::BuckRegulator {
                    component_id,
                    vin,
                    gnd,
                    vout,
                    v_out_v,
                    v_in_min_v,
                    efficiency,
                    r_out_ohms,
                    quiescent_a,
                    destroyed,
                    vsrc_idx,
                    ..
                } => {
                    let is_destroyed = fault_state
                        .buck_destroyed
                        .get(component_id)
                        .copied()
                        .unwrap_or(*destroyed);
                    let (vin_old, vout_old, iout_old) = buck_st[component_id];
                    let vin_raw = node_v(*vin) - node_v(*gnd);
                    let vout_raw = node_v(*vout) - node_v(*gnd);
                    let iout_raw = x[num_non_gnd + *vsrc_idx];
                    let dv_lim = 2.5;
                    let dvin = vin_raw - vin_old;
                    let prev_dvin = buck_prev_dv.get(component_id).copied().unwrap_or(0.0);
                    let vin_next = if dvin.abs() > dv_lim {
                        vin_old + dvin.signum() * dv_lim
                    } else if dvin * prev_dvin < 0.0 && dvin.abs() > 0.01 {
                        vin_old + 0.55 * dvin
                    } else {
                        vin_raw
                    };
                    buck_prev_dv.insert(component_id.clone(), dvin);
                    max_clamp_diff = max_clamp_diff.max((vin_next - vin_raw).abs());
                    let dv_in = (vin_next - vin_old).abs();
                    let dv_out = (vout_raw - vout_old).abs();
                    let di_out = (iout_raw - iout_old).abs();
                    let tol_in = config.abs_tol + config.rel_tol * vin_next.abs().max(vin_old.abs());
                    let tol_out = config.abs_tol + config.rel_tol * vout_raw.abs().max(vout_old.abs());
                    if dv_in > tol_in && dv_in > max_step {
                        max_step = dv_in;
                    }
                    if dv_out > tol_out && dv_out > max_step {
                        max_step = dv_out;
                    }
                    if di_out > config.abs_tol && di_out > max_step {
                        max_step = di_out;
                    }

                    let (i_in_raw, r_eff_raw, v_targ_raw, _, _) = eval_buck_branch_i_in(
                        vin_raw,
                        vout_raw,
                        iout_raw,
                        *v_out_v,
                        *v_in_min_v,
                        *efficiency,
                        *r_out_ohms,
                        *quiescent_a,
                        is_destroyed,
                    );
                    let (i_in_old, _, _, _, _) = eval_buck_branch_i_in(
                        vin_old,
                        vout_old,
                        iout_old,
                        *v_out_v,
                        *v_in_min_v,
                        *efficiency,
                        *r_out_ohms,
                        *quiescent_a,
                        is_destroyed,
                    );
                    let kvl_err = (vout_raw + r_eff_raw * iout_raw - v_targ_raw).abs();
                    max_nl_kcl_err = max_nl_kcl_err
                        .max((i_in_raw - i_in_old).abs())
                        .max(kvl_err);
                    buck_st.insert(component_id.clone(), (vin_next, vout_raw, iout_raw));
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
        buck_states: buck_st,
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
    sim_time_s: f64,
    cap_companions: &BTreeMap<String, CapacitorCompanion>,
    ind_companions: &BTreeMap<String, InductorCompanion>,
    fault_state: &RuntimeFaultState,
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
            CompiledElement::AcVoltageSource {
                component_id,
                pos,
                neg,
                v_rms,
                freq_hz,
                phase_deg,
                dc_offset_v,
                vsrc_idx,
                ..
            } => {
                let delivered = -step.vsrc_currents[*vsrc_idx];
                let dv = v(*pos) - v(*neg);
                let v_inst = ac_source_instant_voltage(
                    *v_rms,
                    *freq_hz,
                    *phase_deg,
                    *dc_offset_v,
                    sim_time_s,
                );
                branch_currents.insert(component_id.clone(), delivered);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::AcSource {
                        instant_voltage_v: v_inst,
                        v_rms: *v_rms,
                        freq_hz: *freq_hz,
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
            CompiledElement::Inductor {
                component_id,
                a,
                b,
                int_node,
                inductance_h,
                ..
            } => {
                let v_ind = v(*int_node) - v(*b);
                let i_l = if let Some(comp) = ind_companions.get(component_id) {
                    comp.g_eq * v_ind + comp.i_eq
                } else {
                    0.0
                };
                branch_currents.insert(component_id.clone(), i_l);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Inductor {
                        voltage_v: v(*a) - v(*b),
                        current_a: i_l,
                        energy_j: 0.5 * inductance_h * i_l * i_l,
                    },
                );
            }
            CompiledElement::Fuse {
                component_id,
                a,
                b,
                i2t_melt_a2s,
                r_cold_ohms,
                blown,
                ..
            } => {
                let is_blown = fault_state
                    .fuse_blown
                    .get(component_id)
                    .copied()
                    .unwrap_or(*blown);
                let i = if is_blown {
                    (v(*a) - v(*b)) * 1e-9
                } else {
                    (v(*a) - v(*b)) / r_cold_ohms.max(1e-3)
                };
                let i2t_acc = fault_state
                    .fuse_i2t
                    .get(component_id)
                    .copied()
                    .unwrap_or(0.0);
                branch_currents.insert(component_id.clone(), i);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Fuse {
                        current_a: i,
                        i2t_accumulated_a2s: i2t_acc,
                        i2t_melt_a2s: *i2t_melt_a2s,
                        blown: is_blown,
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
            CompiledElement::DpstSwitch {
                component_id,
                a1,
                b1,
                a2,
                b2,
                closed,
                r_on_ohms,
            } => {
                let g = if *closed { 1.0 / r_on_ohms } else { 1e-11 };
                let i1 = (v(*a1) - v(*b1)) * g;
                let i2 = (v(*a2) - v(*b2)) * g;
                branch_currents.insert(component_id.clone(), i1);
                branch_currents.insert(format!("{component_id}:pole1"), i1);
                branch_currents.insert(format!("{component_id}:pole2"), i2);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::DpstSwitch {
                        closed: *closed,
                        pole1_current_a: i1,
                        pole2_current_a: i2,
                    },
                );
            }
            CompiledElement::Transformer {
                component_id,
                p1,
                p2,
                s1,
                s2,
                turns_ratio,
                r_mag_ohms,
                vsrc_idx,
                ..
            } => {
                let i_sec = step.vsrc_currents[*vsrc_idx];
                let v_pri = v(*p1) - v(*p2);
                let v_sec = v(*s1) - v(*s2);
                let i_pri = *turns_ratio * i_sec + v_pri / r_mag_ohms.max(1.0);
                branch_currents.insert(component_id.clone(), i_sec);
                branch_currents.insert(format!("{component_id}:pri"), i_pri);
                branch_currents.insert(format!("{component_id}:sec"), i_sec);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::Transformer {
                        v_pri_v: v_pri,
                        v_sec_v: v_sec,
                        i_pri_a: i_pri,
                        i_sec_a: i_sec,
                        turns_ratio: *turns_ratio,
                    },
                );
            }
            CompiledElement::CurrentTransformer {
                component_id,
                p1,
                p2,
                s1,
                s2,
                sec_int,
                turns_ratio,
                r_pri_ohms,
                r_sec_ohms,
                cancelled,
                ..
            } => {
                let i_pri = (v(*p1) - v(*p2)) / r_pri_ohms;
                let i_sec = (v(*sec_int) - v(*s1)) / r_sec_ohms;
                let v_sec = v(*s1) - v(*s2);
                branch_currents.insert(component_id.clone(), i_sec);
                branch_currents.insert(format!("{component_id}:pri"), i_pri);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::CurrentTransformer {
                        i_pri_a: i_pri,
                        i_sec_a: i_sec,
                        v_sec_v: v_sec,
                        turns_ratio: *turns_ratio,
                        cancelled: *cancelled,
                        open_secondary_hazard: v_sec.abs() > 12.0 && !*cancelled,
                    },
                );
            }
            CompiledElement::BuckRegulator {
                component_id,
                vin,
                gnd,
                vout,
                v_out_v,
                v_in_min_v,
                efficiency,
                r_out_ohms,
                quiescent_a,
                destroyed,
                vsrc_idx,
                ..
            } => {
                let is_destroyed = fault_state
                    .buck_destroyed
                    .get(component_id)
                    .copied()
                    .unwrap_or(*destroyed);
                let v_in = v(*vin) - v(*gnd);
                let v_out = v(*vout) - v(*gnd);
                let i_out_deliv = step.vsrc_currents[*vsrc_idx];
                let (i_in, _, _, _, _) = eval_buck_branch_i_in(
                    v_in,
                    v_out,
                    i_out_deliv,
                    *v_out_v,
                    *v_in_min_v,
                    *efficiency,
                    *r_out_ohms,
                    *quiescent_a,
                    is_destroyed,
                );
                let regulating = !is_destroyed && v_in >= *v_in_min_v;
                let uvlo = !is_destroyed && v_in < *v_in_min_v;
                branch_currents.insert(component_id.clone(), i_in);
                branch_currents.insert(format!("{component_id}:in"), i_in);
                branch_currents.insert(format!("{component_id}:out"), i_out_deliv);
                component_states.insert(
                    component_id.clone(),
                    ComponentOperatingState::BuckRegulator {
                        v_in_v: v_in,
                        v_out_v: v_out,
                        i_in_a: i_in,
                        i_out_a: i_out_deliv,
                        regulating,
                        uvlo,
                        destroyed: is_destroyed,
                    },
                );
            }
            CompiledElement::Diode {
                component_id,
                anode,
                cathode,
                internal_node,
                params,
                device_kind,
            } => {
                let is_failed = fault_state
                    .diode_failed
                    .get(component_id)
                    .copied()
                    .unwrap_or(params.failed_open);
                let mut eff_params = *params;
                eff_params.failed_open = is_failed;
                let dv = v(*anode) - v(*cathode);
                let j_pos = if eff_params.rs_ohms > 0.0 {
                    *internal_node
                } else {
                    *anode
                };
                let vj = v(j_pos) - v(*cathode);
                let i = if eff_params.rs_ohms > 0.0 {
                    (v(*anode) - v(*internal_node)) / eff_params.rs_ohms
                } else {
                    evaluate_junction(&eff_params, vj).current_a
                };
                let region = classify_diode_region(&eff_params, vj, i);
                let clamping = matches!(
                    region,
                    DiodeOperatingRegion::ReverseBreakdown
                        | DiodeOperatingRegion::ClampingPositive
                        | DiodeOperatingRegion::ClampingNegative
                );
                let conducting = !is_failed
                    && match device_kind {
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
                        failed_open: is_failed,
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
    let empty_inds = BTreeMap::new();
    let empty_faults = RuntimeFaultState::default();
    let step = solve_compiled(
        &compiled,
        0.0,
        &empty_caps,
        &empty_inds,
        &empty_faults,
        None,
        config,
    );
    let extracted = extract_results(
        &compiled,
        &step,
        0.0,
        &empty_caps,
        &empty_inds,
        &empty_faults,
    );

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
            CompiledElement::AcVoltageSource {
                component_id,
                pos,
                neg,
                internal_node,
                v_rms,
                freq_hz,
                phase_deg,
                dc_offset_v,
                internal_resistance_ohms,
                ..
            } => {
                let v_inst =
                    ac_source_instant_voltage(*v_rms, *freq_hz, *phase_deg, *dc_offset_v, 0.0);
                let i_delivered = sol.branch_currents[component_id];
                if let (Some(int_node), Some(r_int)) = (internal_node, internal_resistance_ohms) {
                    add_kcl(*neg, *int_node, i_delivered);
                    let i_r = (v(*int_node) - v(*pos)) / r_int;
                    add_kcl(*int_node, *pos, i_r);
                    max_kvl_error_v =
                        max_kvl_error_v.max(((v(*int_node) - v(*neg)) - v_inst).abs());
                } else {
                    add_kcl(*neg, *pos, i_delivered);
                    max_kvl_error_v = max_kvl_error_v.max(((v(*pos) - v(*neg)) - v_inst).abs());
                }
            }
            CompiledElement::CurrentSource {
                pos,
                neg,
                current_a,
                ..
            } => {
                add_kcl(*neg, *pos, *current_a);
            }
            CompiledElement::Capacitor { .. } | CompiledElement::Inductor { .. } => {}
            CompiledElement::Fuse {
                component_id,
                a,
                b,
                ..
            } => {
                let i = sol.branch_currents[component_id];
                add_kcl(*a, *b, i);
            }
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
            CompiledElement::DpstSwitch {
                component_id,
                a1,
                b1,
                a2,
                b2,
                ..
            } => {
                let i1 = sol.branch_currents[&format!("{component_id}:pole1")];
                let i2 = sol.branch_currents[&format!("{component_id}:pole2")];
                add_kcl(*a1, *b1, i1);
                add_kcl(*a2, *b2, i2);
            }
            CompiledElement::Transformer {
                component_id,
                p1,
                p2,
                s1,
                s2,
                isolation_bleed_ohms,
                ..
            } => {
                let i_pri = sol.branch_currents[&format!("{component_id}:pri")];
                let i_sec = sol.branch_currents[&format!("{component_id}:sec")];
                add_kcl(*p1, *p2, i_pri);
                add_kcl(*s2, *s1, i_sec);
                add_kcl(*s2, 0, v(*s2) / isolation_bleed_ohms.max(1.0));
                add_kcl(*p2, 0, v(*p2) / isolation_bleed_ohms.max(1.0));
            }
            CompiledElement::CurrentTransformer {
                component_id,
                p1,
                p2,
                s1,
                s2,
                sec_int,
                r_sec_ohms,
                r_clamp_open_ohms,
                polarity_sign,
                cancelled,
                turns_ratio,
                isolation_bleed_ohms,
                ..
            } => {
                let i_pri = sol.branch_currents[&format!("{component_id}:pri")];
                let i_sec = (v(*sec_int) - v(*s1)) / r_sec_ohms;
                let i_clamp = (v(*sec_int) - v(*s2)) / r_clamp_open_ohms;
                let i_vccs = if *cancelled {
                    0.0
                } else {
                    (*polarity_sign) * i_pri / turns_ratio
                };
                add_kcl(*p1, *p2, i_pri);
                add_kcl(*sec_int, *s1, i_sec);
                add_kcl(*sec_int, *s2, i_clamp);
                add_kcl(*s2, *sec_int, i_vccs);
                add_kcl(*s2, 0, v(*s2) / isolation_bleed_ohms.max(1.0));
            }
            CompiledElement::BuckRegulator {
                component_id,
                vin,
                gnd,
                vout,
                ..
            } => {
                let i_in = sol.branch_currents[&format!("{component_id}:in")];
                let i_out_deliv = sol.branch_currents[&format!("{component_id}:out")];
                add_kcl(*vin, *gnd, i_in);
                add_kcl(*gnd, *vout, i_out_deliv);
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
