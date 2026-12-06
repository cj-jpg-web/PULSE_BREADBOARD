use serde::{Deserialize, Serialize};
use std::f64::consts::SQRT_2;

/// Maximum normalized junction exponent `x = V / (n * V_t)` before linear tangent continuation.
/// Prevents `f64::exp` overflow while maintaining C1 continuity of I(V) and dI/dV.
pub const DIODE_EXP_CLAMP_X: f64 = 60.0;

fn default_ibv_a() -> f64 {
    1e-3
}

fn default_nbv() -> f64 {
    1.0
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiodeOperatingRegion {
    Cutoff,
    ForwardConduction,
    ReverseBreakdown,
    ClampingPositive,
    ClampingNegative,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiodeModelParams {
    /// Saturation current I_s (A)
    pub is_a: f64,
    /// Forward emission coefficient (ideality factor) n
    pub n: f64,
    /// Thermal voltage V_t = kT/q (V), ~0.02585 V at 300 K
    pub vt_v: f64,
    /// Bulk / contact series resistance R_s (Ohms)
    pub rs_ohms: f64,
    /// Parallel minimum conductance G_min (S) for numerical conditioning
    pub g_min: f64,
    /// Physical parallel reverse/off-state leakage conductance G_leak (S)
    #[serde(default)]
    pub g_leak_s: f64,
    /// Positive breakdown voltage magnitude B_v (V); `None` disables reverse breakdown
    #[serde(default)]
    pub bv_v: Option<f64>,
    /// Current magnitude I_bv (A) at nominal breakdown knee V = -B_v (or ±B_v for bidirectional TVS)
    #[serde(default = "default_ibv_a")]
    pub ibv_a: f64,
    /// Reverse/breakdown emission coefficient n_bv (defaults to 1.0)
    #[serde(default = "default_nbv")]
    pub nbv: f64,
    /// When true, models an odd-symmetric bidirectional TVS clamp at +B_v and -B_v (requires `bv_v`)
    #[serde(default)]
    pub bidirectional: bool,
    /// Optional peak forward surge rating I_FSM (A). Exceeding it in solver latches `failed_open = true`.
    #[serde(default)]
    pub max_surge_current_a: Option<f64>,
    /// True once junction fails open-circuit due to surge overcurrent or reverse polarity destruction.
    #[serde(default)]
    pub failed_open: bool,
}

impl DiodeModelParams {
    /// M1 baseline 1N4148 parameters (forward Shockley + R_s, without reverse breakdown).
    pub fn silicon_1n4148() -> Self {
        Self {
            is_a: 2.52e-9,
            n: 1.752,
            vt_v: 0.02585,
            rs_ohms: 0.568,
            g_min: 1e-12,
            g_leak_s: 0.0,
            bv_v: None,
            ibv_a: 1e-3,
            nbv: 1.0,
            bidirectional: false,
            max_surge_current_a: None,
            failed_open: false,
        }
    }

    /// 1N4148-class silicon signal diode including reverse leakage & 100 V reverse breakdown.
    pub fn silicon_1n4148_full() -> Self {
        Self {
            is_a: 2.52e-9,
            n: 1.752,
            vt_v: 0.02585,
            rs_ohms: 0.568,
            g_min: 1e-12,
            g_leak_s: 2.5e-10,
            bv_v: Some(100.0),
            ibv_a: 1e-4,
            nbv: 1.0,
            bidirectional: false,
            max_surge_current_a: None,
            failed_open: false,
        }
    }

    pub fn red_led() -> Self {
        Self {
            is_a: 1.0e-18,
            n: 1.9,
            vt_v: 0.02585,
            rs_ohms: 5.0,
            g_min: 1e-12,
            g_leak_s: 0.0,
            bv_v: None,
            ibv_a: 1e-3,
            nbv: 1.0,
            bidirectional: false,
            max_surge_current_a: None,
            failed_open: false,
        }
    }

    /// Generic 5.1 V Zener diode preset (1N4733A-class DC regulation parameters).
    pub fn zener_5v1() -> Self {
        Self {
            is_a: 1.0e-12,
            n: 1.5,
            vt_v: 0.02585,
            rs_ohms: 7.0,
            g_min: 1e-12,
            g_leak_s: 1.0e-7,
            bv_v: Some(5.1),
            ibv_a: 5.0e-3,
            nbv: 1.0,
            bidirectional: false,
            max_surge_current_a: None,
            failed_open: false,
        }
    }

    /// Generic 15 V standoff / ~16.7 V breakdown unidirectional TVS diode preset (SMBJ15A-class).
    pub fn tvs_15v_unidirectional() -> Self {
        Self {
            is_a: 1.0e-11,
            n: 1.5,
            vt_v: 0.02585,
            rs_ohms: 0.4,
            g_min: 1e-12,
            g_leak_s: 1.0e-7,
            bv_v: Some(16.7),
            ibv_a: 1.0e-3,
            nbv: 1.2,
            bidirectional: false,
            max_surge_current_a: None,
            failed_open: false,
        }
    }

    /// Generic 15 V standoff / ±16.7 V breakdown symmetrical bidirectional TVS diode preset (SMBJ15CA-class).
    pub fn tvs_15v_bidirectional() -> Self {
        Self {
            bidirectional: true,
            ..Self::tvs_15v_unidirectional()
        }
    }

    #[inline]
    pub fn n_vt(&self) -> f64 {
        (self.n * self.vt_v).max(1e-6)
    }

    #[inline]
    pub fn nbv_vt(&self) -> f64 {
        let nbv = if self.nbv > 0.0 && self.nbv.is_finite() {
            self.nbv
        } else {
            1.0
        };
        (nbv * self.vt_v).max(1e-6)
    }

    /// Critical forward junction voltage `V_crit = n*V_t * ln(n*V_t / (sqrt(2) * I_s))`.
    pub fn v_crit(&self) -> f64 {
        let nvt = self.n_vt();
        let denom = SQRT_2 * self.is_a.max(1e-30);
        nvt * (nvt / denom).max(1.0).ln()
    }

    /// Critical breakdown overvoltage `u_crit = n_bv*V_t * ln(n_bv*V_t / (sqrt(2) * I_bv))`.
    pub fn v_crit_rev(&self) -> f64 {
        let nbv_vt = self.nbv_vt();
        let ibv = if self.ibv_a > 0.0 && self.ibv_a.is_finite() {
            self.ibv_a
        } else {
            1e-3
        };
        let denom = SQRT_2 * ibv.max(1e-30);
        (nbv_vt * (nbv_vt / denom).max(1.0).ln()).max(0.0)
    }

    pub fn validate(&self) -> Result<(), String> {
        if !self.is_a.is_finite() || self.is_a <= 0.0 {
            return Err(format!("Diode saturation current I_s must be > 0 (got {}).", self.is_a));
        }
        if !self.n.is_finite() || self.n <= 0.0 {
            return Err(format!("Diode ideality factor n must be > 0 (got {}).", self.n));
        }
        if !self.vt_v.is_finite() || self.vt_v <= 0.0 {
            return Err(format!("Diode thermal voltage V_t must be > 0 (got {}).", self.vt_v));
        }
        if !self.rs_ohms.is_finite() || self.rs_ohms < 0.0 {
            return Err(format!("Diode series resistance R_s must be >= 0 (got {}).", self.rs_ohms));
        }
        if !self.g_min.is_finite() || self.g_min < 0.0 {
            return Err(format!("Diode G_min must be >= 0 (got {}).", self.g_min));
        }
        if !self.g_leak_s.is_finite() || self.g_leak_s < 0.0 {
            return Err(format!("Diode leakage conductance G_leak must be >= 0 (got {}).", self.g_leak_s));
        }
        if let Some(bv) = self.bv_v {
            if !bv.is_finite() || bv <= 0.0 {
                return Err(format!("Diode breakdown voltage B_v must be > 0 (got {bv})."));
            }
        }
        if self.bidirectional && self.bv_v.is_none() {
            return Err("Bidirectional TVS diode requires a positive breakdown voltage B_v.".to_string());
        }
        if !self.ibv_a.is_finite() || self.ibv_a <= 0.0 {
            return Err(format!("Diode breakdown current I_bv must be > 0 (got {}).", self.ibv_a));
        }
        if !self.nbv.is_finite() || self.nbv <= 0.0 {
            return Err(format!("Diode breakdown ideality factor n_bv must be > 0 (got {}).", self.nbv));
        }
        if let Some(max_i) = self.max_surge_current_a {
            if !max_i.is_finite() || max_i <= 0.0 {
                return Err(format!("Diode surge current rating I_FSM must be > 0 (got {max_i})."));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DiodeEvaluation {
    /// Junction current I_d(V_j) in Amperes
    pub current_a: f64,
    /// Differential conductance dI_d/dV_j in Siemens
    pub conductance_s: f64,
    /// Norton companion current source I_eq = I_d - G_d * V_j (A)
    pub ieq_a: f64,
}

/// Evaluates `I = I_scale * (exp((u - bv) / scale_v) - exp(-bv / scale_v))` with C1 linear
/// continuation above `DIODE_EXP_CLAMP_X` and exact saturation below `x = -50`.
#[inline]
fn eval_shifted_exp(u: f64, bv: f64, scale_v: f64, i_scale: f64) -> (f64, f64) {
    let x = (u - bv) / scale_v;
    let x_offset = -bv / scale_v;
    let offset_term = if x_offset < -50.0 { 0.0 } else { x_offset.exp() };

    if x > DIODE_EXP_CLAMP_X {
        let exp_max = DIODE_EXP_CLAMP_X.exp();
        let g_max = (i_scale / scale_v) * exp_max;
        let i_at_max = i_scale * (exp_max - offset_term);
        let du = (u - bv) - DIODE_EXP_CLAMP_X * scale_v;
        (i_at_max + g_max * du, g_max)
    } else if x < -50.0 {
        (-i_scale * offset_term, 0.0)
    } else {
        let exp_x = x.exp();
        (i_scale * (exp_x - offset_term), (i_scale / scale_v) * exp_x)
    }
}

/// Evaluates the intrinsic junction (excluding external R_s, which is stamped as a linear
/// resistor to an internal junction node for exact Newton-Raphson convergence).
pub fn evaluate_junction(params: &DiodeModelParams, v_j: f64) -> DiodeEvaluation {
    if params.failed_open {
        let g_open = params.g_min.max(1e-12);
        return DiodeEvaluation {
            current_a: g_open * v_j,
            conductance_s: g_open,
            ieq_a: 0.0,
        };
    }

    let g_parallel = params.g_leak_s.max(0.0) + params.g_min.max(0.0);

    if params.bidirectional {
        let bv = params.bv_v.unwrap_or(15.0).max(1e-3);
        let nbv_vt = params.nbv_vt();
        let ibv = params.ibv_a.max(1e-30);
        // Symmetrical odd breakdown terms: I(+Vj) = -I(-Vj), I(0) = 0
        let (i_pos, g_pos) = eval_shifted_exp(v_j, bv, nbv_vt, ibv);
        let (i_neg_mag, g_neg) = eval_shifted_exp(-v_j, bv, nbv_vt, ibv);
        let current_a = i_pos - i_neg_mag + g_parallel * v_j;
        let conductance_s = g_pos + g_neg + g_parallel;
        let ieq_a = current_a - conductance_s * v_j;
        return DiodeEvaluation {
            current_a,
            conductance_s,
            ieq_a,
        };
    }

    // Standard unidirectional forward Shockley junction
    let nvt = params.n_vt();
    let x = v_j / nvt;
    let (i_fwd, g_fwd) = if x > DIODE_EXP_CLAMP_X {
        let exp_max = DIODE_EXP_CLAMP_X.exp();
        let g_max = (params.is_a / nvt) * exp_max;
        let i_at_max = params.is_a * (exp_max - 1.0);
        let dv = v_j - DIODE_EXP_CLAMP_X * nvt;
        (i_at_max + g_max * dv, g_max)
    } else if x < -50.0 {
        (-params.is_a, 0.0)
    } else {
        let exp_x = x.exp();
        (params.is_a * (exp_x - 1.0), (params.is_a / nvt) * exp_x)
    };

    // Optional reverse avalanche / Zener / unidirectional TVS breakdown at V_j = -bv
    let (i_rev, g_rev) = if let Some(bv) = params.bv_v {
        let bv_pos = bv.max(1e-3);
        let nbv_vt = params.nbv_vt();
        let ibv = params.ibv_a.max(1e-30);
        let (i_mag, g_mag) = eval_shifted_exp(-v_j, bv_pos, nbv_vt, ibv);
        (-i_mag, g_mag)
    } else {
        (0.0, 0.0)
    };

    let current_a = i_fwd + i_rev + g_parallel * v_j;
    let conductance_s = g_fwd + g_rev + g_parallel;
    let ieq_a = current_a - conductance_s * v_j;

    DiodeEvaluation {
        current_a,
        conductance_s,
        ieq_a,
    }
}

#[inline]
fn pnjlim_step(v_new: f64, v_old: f64, vt: f64, v_crit: f64) -> f64 {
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

/// Two-sided SPICE `DEVpnjlim` voltage-step damping for forward and breakdown PN junctions.
pub fn limit_junction_voltage(v_new: f64, v_old: f64, params: &DiodeModelParams) -> f64 {
    if params.bidirectional {
        let bv = params.bv_v.unwrap_or(15.0).max(1e-3);
        let nbv_vt = params.nbv_vt();
        let v_crit_rev = params.v_crit_rev();
        if v_new > bv {
            let u_limited = pnjlim_step(v_new - bv, v_old - bv, nbv_vt, v_crit_rev);
            return bv + u_limited;
        }
        if v_new < -bv {
            let u_limited = pnjlim_step(-(v_new + bv), -(v_old + bv), nbv_vt, v_crit_rev);
            return -(bv + u_limited);
        }
        return v_new;
    }

    if let Some(bv) = params.bv_v {
        if v_new < -bv {
            let nbv_vt = params.nbv_vt();
            let v_crit_rev = params.v_crit_rev();
            let u_limited = pnjlim_step(-(v_new + bv), -(v_old + bv), nbv_vt, v_crit_rev);
            return -(bv + u_limited);
        }
    }

    pnjlim_step(v_new, v_old, params.n_vt(), params.v_crit())
}

/// Classifies solved junction operating region from `(params, v_j, current_a)`.
pub fn classify_diode_region(
    params: &DiodeModelParams,
    v_j: f64,
    current_a: f64,
) -> DiodeOperatingRegion {
    if params.failed_open {
        return DiodeOperatingRegion::Cutoff;
    }
    let knee_margin = 5.0 * params.nbv_vt();
    if params.bidirectional {
        if let Some(bv) = params.bv_v {
            if v_j >= bv - knee_margin && current_a > 1e-5 {
                return DiodeOperatingRegion::ClampingPositive;
            }
            if v_j <= -(bv - knee_margin) && current_a < -1e-5 {
                return DiodeOperatingRegion::ClampingNegative;
            }
        }
        return DiodeOperatingRegion::Cutoff;
    }

    if current_a > 1e-6 && v_j > 0.05 {
        return DiodeOperatingRegion::ForwardConduction;
    }
    if let Some(bv) = params.bv_v {
        if v_j <= -(bv - knee_margin) && current_a < -1e-6 {
            return DiodeOperatingRegion::ReverseBreakdown;
        }
    }
    DiodeOperatingRegion::Cutoff
}
