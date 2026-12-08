use crate::diode::DiodeModelParams;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MosfetPolarity {
    Nmos,
    Pmos,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MosfetOperatingRegion {
    Cutoff,
    Triode,
    Saturation,
}

fn default_phi() -> f64 {
    0.6
}

fn default_gmin() -> f64 {
    1e-12
}

fn default_true() -> bool {
    true
}

fn default_body_diode() -> DiodeModelParams {
    DiodeModelParams {
        is_a: 1.0e-12,
        n: 1.5,
        vt_v: 0.02585,
        rs_ohms: 0.2,
        g_min: 1e-12,
        g_leak_s: 1e-9,
        bv_v: Some(60.0),
        ibv_a: 1e-3,
        nbv: 1.0,
        bidirectional: false,
        max_surge_current_a: None,
        failed_open: false,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MosfetModelParams {
    pub polarity: MosfetPolarity,
    /// Positive threshold voltage magnitude |V_th0| (V)
    pub vth_v: f64,
    /// Device transconductance gain parameter K = mu * C_ox * (W/L) (A/V^2)
    pub kp_a_per_v2: f64,
    /// Channel-length modulation lambda (1/V)
    #[serde(default)]
    pub lambda_per_v: f64,
    /// Body-effect coefficient gamma (V^0.5)
    #[serde(default)]
    pub gamma_v_sqrt: f64,
    /// Surface inversion potential 2*phi_F (V)
    #[serde(default = "default_phi")]
    pub phi_v: f64,
    /// Drain series resistance R_d (Ohms)
    #[serde(default)]
    pub rd_ohms: f64,
    /// Source series resistance R_s (Ohms)
    #[serde(default)]
    pub rs_ohms: f64,
    /// Gate-to-body high-impedance leakage conductance G_gate_leak (S)
    #[serde(default = "default_gmin")]
    pub g_gate_leak_s: f64,
    /// Channel conditioning conductance G_min (S)
    #[serde(default = "default_gmin")]
    pub g_min: f64,
    /// When true, discrete 3-terminal MOSFET ties Body internally to Source terminal
    #[serde(default = "default_true")]
    pub body_tied_to_source: bool,
    /// Intrinsic Drain-Body / Body-Drain PN junction parameters
    #[serde(default = "default_body_diode")]
    pub body_diode: DiodeModelParams,
}

impl MosfetModelParams {
    /// Generic power/logic-level N-channel MOSFET preset (Vth = 2.0 V, K = 0.5 A/V^2).
    pub fn nmos_generic() -> Self {
        Self {
            polarity: MosfetPolarity::Nmos,
            vth_v: 2.0,
            kp_a_per_v2: 0.5,
            lambda_per_v: 0.02,
            gamma_v_sqrt: 0.0,
            phi_v: 0.6,
            rd_ohms: 0.05,
            rs_ohms: 0.05,
            g_gate_leak_s: 1e-12,
            g_min: 1e-12,
            body_tied_to_source: true,
            body_diode: default_body_diode(),
        }
    }

    /// Complementary generic P-channel MOSFET preset (|Vth| = 2.0 V, K = 0.5 A/V^2).
    pub fn pmos_generic() -> Self {
        Self {
            polarity: MosfetPolarity::Pmos,
            ..Self::nmos_generic()
        }
    }

    #[inline]
    pub fn polarity_sign(&self) -> f64 {
        match self.polarity {
            MosfetPolarity::Nmos => 1.0,
            MosfetPolarity::Pmos => -1.0,
        }
    }

    pub fn validate(&self) -> Result<(), String> {
        if !self.vth_v.is_finite() || self.vth_v <= 0.0 {
            return Err(format!("MOSFET |Vth| must be > 0 (got {}).", self.vth_v));
        }
        if !self.kp_a_per_v2.is_finite() || self.kp_a_per_v2 <= 0.0 {
            return Err(format!("MOSFET K must be > 0 (got {}).", self.kp_a_per_v2));
        }
        if !self.lambda_per_v.is_finite() || self.lambda_per_v < 0.0 {
            return Err(format!(
                "MOSFET lambda must be >= 0 (got {}).",
                self.lambda_per_v
            ));
        }
        if !self.gamma_v_sqrt.is_finite() || self.gamma_v_sqrt < 0.0 {
            return Err(format!(
                "MOSFET gamma must be >= 0 (got {}).",
                self.gamma_v_sqrt
            ));
        }
        if !self.phi_v.is_finite() || self.phi_v <= 0.0 {
            return Err(format!("MOSFET phi must be > 0 (got {}).", self.phi_v));
        }
        if !self.rd_ohms.is_finite() || self.rd_ohms < 0.0 {
            return Err(format!("MOSFET Rd must be >= 0 (got {}).", self.rd_ohms));
        }
        if !self.rs_ohms.is_finite() || self.rs_ohms < 0.0 {
            return Err(format!("MOSFET Rs must be >= 0 (got {}).", self.rs_ohms));
        }
        if !self.g_gate_leak_s.is_finite() || self.g_gate_leak_s < 0.0 {
            return Err(format!(
                "MOSFET gate leakage must be >= 0 (got {}).",
                self.g_gate_leak_s
            ));
        }
        if !self.g_min.is_finite() || self.g_min < 0.0 {
            return Err(format!("MOSFET G_min must be >= 0 (got {}).", self.g_min));
        }
        self.body_diode.validate()
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MosfetChannelEval {
    /// Channel current entering intrinsic Drain (`d_int`) and leaving intrinsic Source (`s_int`)
    pub i_ds_a: f64,
    /// Magnitude of transconductance g_m (S)
    pub gm_s: f64,
    /// Small-signal output conductance g_ds (S)
    pub gds_s: f64,
    /// Magnitude of bulk transconductance g_mb (S)
    pub gmb_s: f64,
    /// Exact partial derivatives `[d(i_ds)/d(Vg), d(i_ds)/d(Vd), d(i_ds)/d(Vs), d(i_ds)/d(Vb)]` (sum == 0)
    pub grads: [f64; 4],
    /// Norton companion source `I_eq = i_ds - grads . [Vg, Vd, Vs, Vb]`
    pub ieq_a: f64,
    pub region: MosfetOperatingRegion,
    pub effective_vth_v: f64,
    /// Signed physical V_GS = V_G - V_S (positive for normal NMOS conduction, negative for PMOS)
    pub vgs_v: f64,
    /// Signed physical V_DS = V_D - V_S
    pub vds_v: f64,
    pub inverted_mode: bool,
}

/// Evaluates the Shichman-Hodges Level-1 MOSFET channel between intrinsic `(d_int, s_int)`
/// with smooth inverted-mode symmetry across V_DS = 0 and C1 continuity across V_DS = V_ov.
pub fn evaluate_mosfet_channel(
    params: &MosfetModelParams,
    v_g: f64,
    v_d: f64,
    v_s: f64,
    v_b: f64,
) -> MosfetChannelEval {
    let s = params.polarity_sign();
    let vds_signed = s * (v_d - v_s);
    let inverted = vds_signed < 0.0;

    // Select logical drain & source potentials according to current flow direction
    let (v_drn, v_src) = if inverted { (v_s, v_d) } else { (v_d, v_s) };
    let vgs_norm = s * (v_g - v_src);
    let vds_norm = s * (v_drn - v_src); // >= 0.0
    let vbs_norm = s * (v_b - v_src);

    let (vth_eff, dvth_dvbs) = if params.gamma_v_sqrt > 0.0 {
        let arg = params.phi_v - vbs_norm;
        if arg > 1e-4 {
            let sq = arg.sqrt();
            let vth = (params.vth_v + params.gamma_v_sqrt * (sq - params.phi_v.sqrt())).max(0.05);
            let deriv = if vth > 0.05 {
                -0.5 * params.gamma_v_sqrt / sq
            } else {
                0.0
            };
            (vth, deriv)
        } else {
            let vth = (params.vth_v + params.gamma_v_sqrt * (1e-2 - params.phi_v.sqrt())).max(0.05);
            (vth, 0.0)
        }
    } else {
        (params.vth_v, 0.0)
    };

    let vov = vgs_norm - vth_eff;
    let k = params.kp_a_per_v2;
    let lam = params.lambda_per_v;
    let gmin = params.g_min.max(0.0);

    let (i_ch, gm, gds, region) = if vov <= 0.0 {
        (gmin * vds_norm, 0.0, gmin, MosfetOperatingRegion::Cutoff)
    } else if vds_norm < vov {
        let mod_fac = 1.0 + lam * vds_norm;
        let core = k * (vov * vds_norm - 0.5 * vds_norm * vds_norm);
        let i_ch = core * mod_fac + gmin * vds_norm;
        let gm = k * vds_norm * mod_fac;
        let gds = k * (vov - vds_norm) * mod_fac + core * lam + gmin;
        (i_ch, gm, gds, MosfetOperatingRegion::Triode)
    } else {
        let mod_fac = 1.0 + lam * vds_norm;
        let half_k_vov2 = 0.5 * k * vov * vov;
        let i_ch = half_k_vov2 * mod_fac + gmin * vds_norm;
        let gm = k * vov * mod_fac;
        let gds = half_k_vov2 * lam + gmin;
        (i_ch, gm, gds, MosfetOperatingRegion::Saturation)
    };

    let gmb = -gm * dvth_dvbs;
    let dir = if inverted { -1.0 } else { 1.0 };

    // i_ds enters physical `d_int`: i_ds = s * dir * i_ch.
    // Partial w.r.t. logical (Vg, V_drn, V_src, Vb):
    // di_ch/dVg = s*gm, di_ch/dV_drn = s*gds, di_ch/dV_b = s*gmb, di_ch/dV_src = -s*(gm+gds+gmb)
    let df_dg = dir * gm;
    let df_ddrn = dir * gds;
    let df_db = dir * gmb;
    let df_dsrc = -dir * (gm + gds + gmb);

    let (df_dd, df_ds) = if inverted {
        (df_dsrc, df_ddrn)
    } else {
        (df_ddrn, df_dsrc)
    };

    let i_ds = s * dir * i_ch;
    let grads = [df_dg, df_dd, df_ds, df_db];
    let ieq_a = i_ds - (df_dg * v_g + df_dd * v_d + df_ds * v_s + df_db * v_b);

    MosfetChannelEval {
        i_ds_a: i_ds,
        gm_s: gm,
        gds_s: gds,
        gmb_s: gmb,
        grads,
        ieq_a,
        region,
        effective_vth_v: s * vth_eff,
        vgs_v: v_g - v_s,
        vds_v: v_d - v_s,
        inverted_mode: inverted,
    }
}

/// SPICE3 `DEVfetlim`-style damping for normalized V_GS (positive on-direction) across V_th.
pub fn limit_mosfet_vgs(vgs_new: f64, vgs_old: f64, vth_v: f64) -> f64 {
    let v_tst = (vgs_new - vgs_old).abs();
    if vgs_old >= vth_v {
        let v_to_vth = vgs_old - vth_v;
        if vgs_new >= vth_v {
            if v_tst > (2.0 * v_to_vth + 2.0) {
                if vgs_new > vgs_old {
                    vgs_old + 2.0 * v_to_vth + 2.0
                } else {
                    vgs_old - (v_to_vth * 0.5 + 0.5)
                }
            } else {
                vgs_new
            }
        } else {
            (vth_v - 0.1).max(vgs_new).min(vgs_old)
        }
    } else if vgs_new > vth_v {
        vgs_new.min(vth_v + 0.5)
    } else {
        vgs_new
    }
}
