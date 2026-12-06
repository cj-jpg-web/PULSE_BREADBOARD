use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub enum LinearSolveError {
    DimensionMismatch,
    NonFiniteInput,
    SingularMatrix { pivot_index: usize, pivot_value: f64 },
}

impl fmt::Display for LinearSolveError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LinearSolveError::DimensionMismatch => write!(f, "Matrix dimensions do not match RHS vector"),
            LinearSolveError::NonFiniteInput => write!(f, "Non-finite value encountered in linear system"),
            LinearSolveError::SingularMatrix {
                pivot_index,
                pivot_value,
            } => write!(
                f,
                "Singular or ill-conditioned MNA matrix at row {pivot_index} (pivot={pivot_value:.3e})"
            ),
        }
    }
}

/// Deterministic Gaussian elimination with scaled partial pivoting.
/// Rejects singular/zero-row matrices and non-finite inputs explicitly.
pub fn solve_linear_system(a: &[Vec<f64>], b: &[f64]) -> Result<Vec<f64>, LinearSolveError> {
    let n = b.len();
    if a.len() != n || a.iter().any(|row| row.len() != n) {
        return Err(LinearSolveError::DimensionMismatch);
    }
    if n == 0 {
        return Ok(Vec::new());
    }

    let mut mat = a.to_vec();
    let mut rhs = b.to_vec();
    let mut scale = vec![0.0_f64; n];

    for i in 0..n {
        if !rhs[i].is_finite() {
            return Err(LinearSolveError::NonFiniteInput);
        }
        let mut row_max = 0.0_f64;
        for &val in &mat[i] {
            if !val.is_finite() {
                return Err(LinearSolveError::NonFiniteInput);
            }
            let abs_val = val.abs();
            if abs_val > row_max {
                row_max = abs_val;
            }
        }
        if row_max <= 1e-18 {
            return Err(LinearSolveError::SingularMatrix {
                pivot_index: i,
                pivot_value: row_max,
            });
        }
        scale[i] = row_max;
    }

    for k in 0..n {
        let mut best_row = k;
        let mut best_ratio = -1.0_f64;

        for i in k..n {
            let ratio = mat[i][k].abs() / scale[i];
            if ratio > best_ratio {
                best_ratio = ratio;
                best_row = i;
            }
        }

        let pivot_raw = mat[best_row][k];
        if !pivot_raw.is_finite() || best_ratio <= 1e-14 {
            return Err(LinearSolveError::SingularMatrix {
                pivot_index: k,
                pivot_value: pivot_raw,
            });
        }

        if best_row != k {
            mat.swap(k, best_row);
            rhs.swap(k, best_row);
            scale.swap(k, best_row);
        }

        let pivot = mat[k][k];
        for i in (k + 1)..n {
            let factor = mat[i][k] / pivot;
            if factor == 0.0 {
                continue;
            }
            mat[i][k] = 0.0;
            for j in (k + 1)..n {
                mat[i][j] -= factor * mat[k][j];
            }
            rhs[i] -= factor * rhs[k];
        }
    }

    let mut x = vec![0.0_f64; n];
    for i in (0..n).rev() {
        let mut sum = rhs[i];
        for j in (i + 1)..n {
            sum -= mat[i][j] * x[j];
        }
        let val = sum / mat[i][i];
        if !val.is_finite() {
            return Err(LinearSolveError::SingularMatrix {
                pivot_index: i,
                pivot_value: mat[i][i],
            });
        }
        x[i] = val;
    }

    Ok(x)
}

/// Computes infinity-norm residual ||A*x - b||_inf for numerical verification.
pub fn max_residual(a: &[Vec<f64>], x: &[f64], b: &[f64]) -> f64 {
    let mut max_err = 0.0_f64;
    for (i, row) in a.iter().enumerate() {
        let ax: f64 = row.iter().zip(x.iter()).map(|(aij, xj)| aij * xj).sum();
        let err = (ax - b[i]).abs();
        if !err.is_finite() {
            return f64::INFINITY;
        }
        if err > max_err {
            max_err = err;
        }
    }
    max_err
}
