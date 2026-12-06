use crate::diode::DIODE_EXP_CLAMP_X;
use serde::{Deserialize, Serialize};
use std::f64::consts::SQRT_2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BjtPolarity {
    Npn,
    Pnp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BjtOperatingRegion {
    Cutoff,
    ForwardActive,
    ReverseActive,
    Saturation,
}

fn default_one() -> f64 {
    1.0
}

fn default_vt() -> f64 {
    0.02585
}

fn default_gmin() -> f64 {
    1e-12
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BjtModelParams {
    pub polarity: BjtPolarity,
    /// Transport saturation current I_S (A)
    pub is_a: f64,
    /// Forward common-emitter current gain beta_F
    pub beta_f: f64,
    /// Reverse common-emitter current gain beta_R
    pub beta_r: f64,
    /// Forward emission coefficient n_f
    #[serde(default = "default_one")]
    pub nf: f64,
    /// Reverse emission coefficient n_r
    #[serde(default = "default_one")]
    pub nr: f64,
    /// Thermal voltage V_t = kT/q (V)
    #[serde(default = "default_vt")]
    pub vt_v: f64,
    /// Collector ohmic series resistance R_c (Ohms)
    #[serde(default)]
    pub rc_ohms: f64,
    /// Base ohmic series resistance R_b (Ohms)
    #[serde(default)]
    pub rb_ohms: f64,
    /// Emitter ohmic series resistance R_e (Ohms)
    #[serde(default)]
    pub re_ohms: f64,
    /// Parallel base-emitter / base-collector junction leakage conductance G_leak (S)
    #[serde(default)]
    pub g_leak_s: f64,
    /// Minimum conditioning conductance G_min (S)
    #[serde(default = "default_gmin")]
    pub g_min: f64,
}

impl BjtModelParams {
    /// Generic 2N2222-class small-signal NPN switching/amplifying preset.
    pub fn npn_2n2222() -> Self {
        Self {
            polarity: BjtPolarity::Npn,
            is_a: 1.0e-14,
            beta_f: 100.0,
            beta_r: 1.0,
            nf: 1.0,
            nr: 1.0,
            vt_v: 0.02585,
            rc_ohms: 1.0,
            rb_ohms: 10.0,
            re_ohms: 0.5,
            g_leak_s: 0.0,
            g_min: 1e-12,
        }
    }

    /// Generic 2N2907-class complementary PNP preset.
    pub fn pnp_2n2907() -> Self {
        Self {
            polarity: BjtPolarity::Pnp,
            ..Self::npn_2n2222()
        }
    }

    /// Zero-parasitic-resistance ideal Ebers-Moll NPN preset for analytical closed-form checks.
    pub fn npn_ideal_ebers_moll() -> Self {
        Self {
            rc_ohms: 0.0,
            rb_ohms: 0.0,
            re_ohms: 0.0,
            ..Self::npn_2n2222()
        }
    }

    /// Zero-parasitic-resistance ideal Ebers-Moll PNP preset for analytical closed-form checks.
    pub fn pnp_ideal_ebers_moll() -> Self {
        Self {
            polarity: BjtPolarity::Pnp,
            ..Self::npn_ideal_ebers_moll()
        }
    }

    #[inline]
    pub fn polarity_sign(&self) -> f64 {
        match self.polarity {
            BjtPolarity::Npn => 1.0,
            BjtPolarity::Pnp => -1.0,
        }
    }

    #[inline]
    pub fn nf_vt(&self) -> f64 {
        (self.nf * self.vt_v).max(1e-6)
    }

    #[inline]
    pub fn nr_vt(&self) -> f64 {
        (self.nr * self.vt_v).max(1e-6)
    }

    #[inline]
    pub fn v_crit_f(&self) -> f64 {
        let vt = self.nf_vt();
        let denom = SQRT_2 * self.is_a.max(1e-30);
        vt * (vt / denom).max(1.0).ln()
    }

    #[inline]
    pub fn v_crit_r(&self) -> f64 {
        let vt = self.nr_vt();
        let denom = SQRT_2 * self.is_a.max(1e-30);
        vt * (vt / denom).max(1.0).ln()
    }

    pub fn validate(&self) -> Result<(), String> {
        if !self.is_a.is_finite() || self.is_a <= 0.0 {
            return Err(format!("BJT Is must be > 0 (got {}).", self.is_a));
        }
        if !self.beta_f.is_finite() || self.beta_f <= 0.0 {
            return Err(format!("BJT betaF must be > 0 (got {}).", self.beta_f));
        }
        if !self.beta_r.is_finite() || self.beta_r <= 0.0 {
            return Err(format!("BJT betaR must be > 0 (got {}).", self.beta_r));
        }
        if !self.nf.is_finite() || self.nf <= 0.0 {
            return Err(format!("BJT nf must be > 0 (got {}).", self.nf));
        }
        if !self.nr.is_finite() || self.nr <= 0.0 {
            return Err(format!("BJT nr must be > 0 (got {}).", self.nr));
        }
        if !self.vt_v.is_finite() || self.vt_v <= 0.0 {
            return Err(format!("BJT Vt must be > 0 (got {}).", self.vt_v));
        }
        if !self.rc_ohms.is_finite() || self.rc_ohms < 0.0 {
            return Err(format!("BJT Rc must be >= 0 (got {}).", self.rc_ohms));
        }
        if !self.rb_ohms.is_finite() || self.rb_ohms < 0.0 {
            return Err(format!("BJT Rb must be >= 0 (got {}).", self.rb_ohms));
        }
        if !self.re_ohms.is_finite() || self.re_ohms < 0.0 {
            return Err(format!("BJT Re must be >= 0 (got {}).", self.re_ohms));
        }
        if !self.g_leak_s.is_finite() || self.g_leak_s < 0.0 {
            return Err(format!("BJT G_leak must be >= 0 (got {}).", self.g_leak_s));
        }
        if !self.g_min.is_finite() || self.g_min < 0.0 {
            return Err(format!("BJT G_min must be >= 0 (got {}).", self.g_min));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BjtEvaluation {
    /// Forward transport current I_f (A)
    pub i_f_a: f64,
    /// Reverse transport current I_r (A)
    pub i_r_a: f64,
    /// Net currents entering physical/intrinsic terminals `[i_c, i_b, i_e]` (sum == 0 identically)
    pub currents: [f64; 3],
    /// Exact 3x3 Jacobian matrix `d(i_k)/d(V_l)` over `[C, B, E]`
    pub jacobian: [[f64; 3]; 3],
    /// Norton companion currents `[Ieq_c, Ieq_b, Ieq_e]` satisfying `i = J*V + Ieq` (sum == 0)
    pub ieq: [f64; 3],
}

#[inline]
fn eval_ebers_moll_diode(is_a: f64, n_vt: f64, v_j: f64) -> (f64, f64) {
    let x = v_j / n_vt;
    if x > DIODE_EXP_CLAMP_X {
        let exp_max = DIODE_EXP_CLAMP_X.exp();
        let g_max = (is_a / n_vt) * exp_max;
        let i_at_max = is_a * (exp_max - 1.0);
        let dv = v_j - DIODE_EXP_CLAMP_X * n_vt;
        (i_at_max + g_max * dv, g_max)
    } else if x < -50.0 {
        (-is_a, 0.0)
    } else {
        let exp_x = x.exp();
        (is_a * (exp_x - 1.0), (is_a / n_vt) * exp_x)
    }
}

/// Evaluates intrinsic Ebers-Moll BJT constitutive equations and exact 3x3 Jacobian.
/// `v_be` and `v_bc` are polarity-normalized forward junction potentials (`s*(Vb-Ve)`, `s*(Vb-Vc)`).
pub fn evaluate_bjt(params: &BjtModelParams, v_be: f64, v_bc: f64) -> BjtEvaluation {
    let s = params.polarity_sign();
    let (i_f, g_f) = eval_ebers_moll_diode(params.is_a, params.nf_vt(), v_be);
    let (i_r, g_r) = eval_ebers_moll_diode(params.is_a, params.nr_vt(), v_bc);

    let inv_bf = 1.0 / params.beta_f;
    let inv_br = 1.0 / params.beta_r;
    let g_parallel = params.g_leak_s.max(0.0) + params.g_min.max(0.0);
    let g_ce_min = params.g_min.max(0.0);

    // Physical terminal voltage differences expressed via (v_be, v_bc):
    // s*(Vb - Ve) = v_be, s*(Vb - Vc) = v_bc, s*(Vc - Ve) = v_be - v_bc
    let i_c_nl = s * (i_f - i_r * (1.0 + inv_br));
    let i_b_nl = s * (i_f * inv_bf + i_r * inv_br);
    let i_e_nl = s * (-i_f * (1.0 + inv_bf) + i_r);

    // Linear leakage + Gmin conditioning terms (shift-invariant and exact zero sum)
    let i_bc_leak = g_parallel * s * v_bc; // V_b - V_c = s * v_bc
    let i_be_leak = g_parallel * s * v_be; // V_b - V_e = s * v_be
    let i_ce_leak = g_ce_min * s * (v_be - v_bc); // V_c - V_e = s * (v_be - v_bc)

    let i_c = i_c_nl - i_bc_leak + i_ce_leak;
    let i_b = i_b_nl + i_be_leak + i_bc_leak;
    let i_e = i_e_nl - i_be_leak - i_ce_leak;

    // Exact Jacobian entries d(i_k)/d(V_l) over [C=0, B=1, E=2]. Note s*s == 1.
    let g_fo = g_f * (1.0 + inv_bf);
    let g_ro = g_r * (1.0 + inv_br);
    let g_bf = g_f * inv_bf;
    let g_br = g_r * inv_br;

    let j = [
        [
            g_ro + g_parallel + g_ce_min,
            g_f - g_ro - g_parallel,
            -g_f - g_ce_min,
        ],
        [
            -g_br - g_parallel,
            g_bf + g_br + 2.0 * g_parallel,
            -g_bf - g_parallel,
        ],
        [
            -g_r - g_ce_min,
            -g_fo + g_r - g_parallel,
            g_fo + g_parallel + g_ce_min,
        ],
    ];

    // Norton RHS offset Ieq = i - J*V = i_nl(vbe, vbc) - d(i_nl)/d(vbe)*vbe - d(i_nl)/d(vbc)*vbc
    let ieq_c = i_c_nl - s * (g_f * v_be - g_ro * v_bc);
    let ieq_b = i_b_nl - s * (g_bf * v_be + g_br * v_bc);
    let ieq_e = i_e_nl - s * (-g_fo * v_be + g_r * v_bc);

    BjtEvaluation {
        i_f_a: i_f,
        i_r_a: i_r,
        currents: [i_c, i_b, i_e],
        jacobian: j,
        ieq: [ieq_c, ieq_b, ieq_e],
    }
}

#[inline]
fn pnjlim(v_new: f64, v_old: f64, vt: f64, v_crit: f64) -> f64 {
    if v_new > v_crit && (v_new - v_old).abs() > 2.0 * vt {
        if v_old > 0.0 {
            let arg = 1.0 + (v_new - v_old) / vt;
            if arg > 0.0 {
                v_old + vt * arg.ln()
            } else {
                v_crit
            }
        } else {
            vt * (v_new / vt).max(1e-12).ln()
        }
    } else {
        v_new
    }
}

/// Applies SPICE3 `DEVpnjlim` independently to forward BE and BC junction potentials.
pub fn limit_bjt_voltages(
    vbe_new: f64,
    vbe_old: f64,
    vbc_new: f64,
    vbc_old: f64,
    params: &BjtModelParams,
) -> (f64, f64) {
    (
        pnjlim(vbe_new, vbe_old, params.nf_vt(), params.v_crit_f()),
        pnjlim(vbc_new, vbc_old, params.nr_vt(), params.v_crit_r()),
    )
}

/// Classifies BJT operating region from actual Ebers-Moll junction transport currents.
pub fn classify_bjt_region(
    eval: &BjtEvaluation,
    v_be: f64,
    v_bc: f64,
) -> BjtOperatingRegion {
    let fwd_on = eval.i_f_a > 1e-7 && v_be > 0.0;
    let rev_on = eval.i_r_a > 1e-7 && v_bc > 0.0;
    match (fwd_on, rev_on) {
        (true, true) => BjtOperatingRegion::Saturation,
        (true, false) => BjtOperatingRegion::ForwardActive,
        (false, true) => BjtOperatingRegion::ReverseActive,
        (false, false) => BjtOperatingRegion::Cutoff,
    }
}
