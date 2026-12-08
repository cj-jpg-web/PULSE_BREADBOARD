use crate::transient::IntegrationMethod;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InductorState {
    pub current_a: f64,
    pub voltage_v: f64,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct InductorCompanion {
    pub g_eq: f64,
    pub i_eq: f64,
}

pub(crate) fn compute_inductor_companion(
    inductance_h: f64,
    dt_s: f64,
    method: IntegrationMethod,
    prev: InductorState,
) -> InductorCompanion {
    let l = inductance_h.max(1e-12);
    match method {
        IntegrationMethod::BackwardEuler => {
            let g_eq = dt_s / l;
            let i_eq = prev.current_a;
            InductorCompanion { g_eq, i_eq }
        }
        IntegrationMethod::Trapezoidal => {
            let g_eq = dt_s / (2.0 * l);
            let i_eq = prev.current_a + g_eq * prev.voltage_v;
            InductorCompanion { g_eq, i_eq }
        }
    }
}
