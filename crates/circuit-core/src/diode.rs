use serde::{Deserialize, Serialize};
use std::f64::consts::SQRT_2;

/// Maximum normalized junction exponent `x = V_j / (n * V_t)` before linear tangent continuation.
/// Prevents `f64::exp` overflow while maintaining C1 continuity of I(V) and dI/dV.
pub const DIODE_EXP_CLAMP_X: f64 = 60.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiodeModelParams {
    /// Saturation current I_s (A)
    pub is_a: f64,
    /// Emission coefficient (ideality factor) n
    pub n: f64,
    /// Thermal voltage V_t = kT/q (V), ~0.02585 V at 300 K
    pub vt_v: f64,
    /// Bulk / contact series resistance R_s (Ohms)
    pub rs_ohms: f64,
    /// Parallel minimum conductance G_min (S) for numerical conditioning
    pub g_min: f64,
}

impl DiodeModelParams {
    pub fn silicon_1n4148() -> Self {
        Self {
            is_a: 2.52e-9,
            n: 1.752,
            vt_v: 0.02585,
            rs_ohms: 0.568,
            g_min: 1e-12,
        }
    }

    pub fn red_led() -> Self {
        Self {
            is_a: 1.0e-18,
            n: 1.9,
            vt_v: 0.02585,
            rs_ohms: 5.0,
            g_min: 1e-12,
        }
    }

    #[inline]
    pub fn n_vt(&self) -> f64 {
        (self.n * self.vt_v).max(1e-6)
    }

    /// Critical junction voltage V_crit = n*V_t * ln(n*V_t / (sqrt(2) * I_s)) used by `pnjlim`.
    pub fn v_crit(&self) -> f64 {
        let nvt = self.n_vt();
        let denom = SQRT_2 * self.is_a.max(1e-30);
        nvt * (nvt / denom).max(1.0).ln()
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

/// Evaluates the intrinsic Shockley junction (excluding external R_s, which is stamped
/// as a linear resistor to an internal junction node for exact Newton-Raphson convergence).
pub fn evaluate_junction(params: &DiodeModelParams, v_j: f64) -> DiodeEvaluation {
    let nvt = params.n_vt();
    let x = v_j / nvt;

    let (i_shockley, g_shockley) = if x > DIODE_EXP_CLAMP_X {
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

    let current_a = i_shockley + params.g_min * v_j;
    let conductance_s = g_shockley + params.g_min;
    let ieq_a = current_a - conductance_s * v_j;

    DiodeEvaluation {
        current_a,
        conductance_s,
        ieq_a,
    }
}

/// SPICE-style `DEVpnjlim` voltage-step damping for exponential PN junctions.
pub fn limit_junction_voltage(v_new: f64, v_old: f64, params: &DiodeModelParams) -> f64 {
    let nvt = params.n_vt();
    let v_crit = params.v_crit();

    if v_new > v_crit && (v_new - v_old).abs() > 2.0 * nvt {
        if v_old > 0.0 {
            let arg = 1.0 + (v_new - v_old) / nvt;
            if arg > 0.0 {
                v_old + nvt * arg.ln()
            } else {
                v_crit
            }
        } else {
            nvt * (v_new / nvt).max(1e-12).ln()
        }
    } else {
        v_new
    }
}
