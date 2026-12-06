# Solver Mathematics & Authoritative Circuit Graph (`circuit-core` M1.2)

This document specifies the exact mathematical formulation, component stamps, topology rules, and numerical verification tolerances implemented in `crates/circuit-core`.

---

## 1. Authoritative Circuit Graph & Breadboard Topology

Electrical connectivity is determined strictly by logical component terminal bindings and explicit wires—never by visual proximity.

- **Breadboard equivalence rules (`breadboard_internal_group`):**
  - **400-point (`Bb400`, columns `1..=30`):**
    - Power rails `T-`, `T+`, `B+`, `B-` are each continuous across columns `1..=30`.
    - Terminal strips are isolated vertically across the center ravine: `{board}:top:{col}` covers rows `f..=j` and `{board}:bot:{col}` covers rows `a..=e`.
  - **830-point (`Bb830`, columns `1..=63`):**
    - Terminal strips `{board}:top:{col}` (`f..=j`) and `{board}:bot:{col}` (`a..=e`) per column.
    - Power rails split between left half (`1..=30`) and right half (`31..=63`): `{board}:rail:{row}:L` and `{board}:rail:{row}:R`.

### Wire-Current Identifiability Strategy
1. **`WireKind::Ideal`:** Merged via Union-Find into equipotential electrical nodes. Ideal copper wires do **not** inject `0 V` sources because ideal wire loops create singular systems with underdetermined loop currents.
2. **`WireKind::Resistive { resistance_ohms }`:** Stamped as a linear conductance $G = 1 / R_{\text{wire}}$. Wire current $I_{\text{wire}} = (V_{\text{from}} - V_{\text{to}}) / R_{\text{wire}}$ is always uniquely identifiable even in parallel wire loops.
3. **`WireKind::CurrentProbe`:** Inserts a selective $0\text{ V}$ ideal voltage constraint ($V_{\text{from}} - V_{\text{to}} = 0$) with an explicit MNA branch current unknown. If placed in a redundant ideal loop (e.g., two parallel `CurrentProbe`s), the graph compiler rejects it with `DiagnosticCode::InconsistentVoltageConstraint`.

---

## 2. Modified Nodal Analysis (MNA) Formulation

For $N$ non-ground nodes ($1 \dots N$, with node $0 = \text{Ground}$, $V_0 = 0$) and $M$ ideal voltage-source / current-probe constraints, the linear system has dimension $(N + M)$:

$$
\begin{bmatrix} G & B \\ C & D \end{bmatrix}
\begin{bmatrix} v \\ i \end{bmatrix}
=
\begin{bmatrix} i_s \\ e_s \end{bmatrix}
$$

where $v \in \mathbb{R}^N$ are node voltages, $i \in \mathbb{R}^M$ are ideal voltage-branch currents (entering `pos` / leaving `neg`), $C = B^T$, and $D = 0$.

### Component Stamps
- **Resistor ($R$ between $a, b$, $g = 1/R$):**
  $$G_{aa} \mathrel{+}= g, \quad G_{bb} \mathrel{+}= g, \quad G_{ab} \mathrel{-}= g, \quad G_{ba} \mathrel{-}= g$$
- **Potentiometer ($R_{\text{total}}$, wiper $\alpha \in [0, 1]$, end-stop $R_{\text{end}}$):**
  $R_{aw} = \max(\alpha R_{\text{total}}, R_{\text{end}})$, $R_{wb} = \max((1 - \alpha) R_{\text{total}}, R_{\text{end}})$, stamped as two series resistors meeting at `wiper`.
- **SPST Switch / Push Button:** Open = non-conducting (zero stamp + `OpenBranch` diagnostic); Closed = conductance $g_{\text{on}} = 1 / R_{\text{on}}$.
- **Independent Current Source ($I_s$ leaving `pos`, returning to `neg`):**
  $$i_{s,\text{pos}} \mathrel{+}= I_s, \quad i_{s,\text{neg}} \mathrel{-}= I_s$$
- **Independent Voltage Source ($V_s$ across `pos`, `neg`, optional $R_{\text{int}}$):**
  - If ideal ($R_{\text{int}} = \text{None}$): $B_{\text{pos}, k} = +1$, $B_{\text{neg}, k} = -1$, $C_{k,\text{pos}} = +1$, $C_{k,\text{neg}} = -1$, $e_{s,k} = V_s$. Delivered source current reported as $-i_k$.
  - If practical ($R_{\text{int}}$ present): allocates internal node $m$ with ideal source $V_s$ between $(m, \text{neg})$ and resistor $R_{\text{int}}$ between $(m, \text{pos})$.

The system is solved deterministically via dense Gaussian elimination with **scaled partial pivoting** (`solve_linear_system`), rejecting pivots with ratio $\le 10^{-14}$ as `DiagnosticCode::SingularMatrix`.

---

## 3. Nonlinear Diode & LED Model (`ModelFidelity::NonlinearElectrical`)

Each Diode / LED is modeled as an internal junction node $m$ (when $R_s > 0$) in series with bulk resistance $R_s$ (`anode` $\to m$) and the intrinsic Shockley junction ($m \to$ `cathode`) with parallel conditioning conductance $G_{\min}$:

$$
I_d(V_j) = I_s \left( e^{\frac{V_j}{n V_t}} - 1 \right) + G_{\min} V_j, \qquad
g_d(V_j) = \frac{\partial I_d}{\partial V_j} = \frac{I_s}{n V_t} e^{\frac{V_j}{n V_t}} + G_{\min}
$$

- **Overflow Protection:** For normalized exponent $x = V_j / (n V_t) > 60$, $I_d$ and $g_d$ switch to a $C^1$-continuous linear tangent continuation at $x = 60$. For $x < -50$, exponential terms saturate cleanly to $-I_s + G_{\min} V_j$.
- **Newton-Raphson Linearization:** At iterate $k$, stamp $g_d(V_j^{(k)})$ and Norton current $I_{\text{eq}} = I_d(V_j^{(k)}) - g_d(V_j^{(k)}) V_j^{(k)}$ from $m$ to `cathode`.
- **Damping & Convergence:** Uses SPICE3 `DEVpnjlim` logarithmic voltage-step limiting when $\Delta V_j > 2 n V_t$ above $V_{\text{crit}}$. Convergence requires:
  1. Step change $\le \text{abs\_tol} + \text{rel\_tol} \cdot |V|$ (default `1e-9`, `1e-6`),
  2. Zero active `pnjlim` clamping (`|v_next - v_raw| <= abs_tol`), and
  3. Linear MNA residual and nonlinear KCL residual $I_{R_s} - I_d(V_j)$ both $\le \text{residual\_tol}$ (`1e-9`).
  If exceeded within `max_newton_iterations`, the solver returns `converged = false` and `DiagnosticCode::NonConvergence`.

---

## 4. RC Transient Integration

### Initialization at $t = 0$
Each capacitor (`capacitance_f`, `initial_voltage_v`) is temporarily clamped via an ideal voltage constraint $V(\text{pos}) - V(\text{neg}) = V_C(0)$ (`CompilationMode::TransientInitClamp`) to compute the exact KCL-consistent initial current $I_C(0)$ and detect any $t=0$ capacitor-to-voltage-source impulse conflicts.

### Companion Models for Timestep $\Delta t$
- **Backward Euler (1st-order L-stable):**
  $$G_{\text{eq}} = \frac{C}{\Delta t}, \quad I_{\text{eq}} = G_{\text{eq}} V_C(t_{k-1}), \quad I_C(t_k) = G_{\text{eq}} V_C(t_k) - I_{\text{eq}}$$
- **Trapezoidal (2nd-order A-stable):**
  $$G_{\text{eq}} = \frac{2C}{\Delta t}, \quad I_{\text{eq}} = G_{\text{eq}} V_C(t_{k-1}) + I_C(t_{k-1}), \quad I_C(t_k) = G_{\text{eq}} V_C(t_k) - I_{\text{eq}}$$

State `(time_s, capacitor_states, diode_vj)` is preserved in `TransientSession` across calls to `step(dt_s)`.

### Documented Benchmark Timesteps & Tolerances ($\tau = RC = 0.1\text{ s}$)
- **Backward Euler ($\Delta t = 0.5\text{ ms}$, $\Delta t / \tau = 0.005$):** Maximum error over $0 \dots 5\tau$ $< 12.5\text{ mV}$ ($< 0.25\%$ of $5\text{ V}$).
- **Trapezoidal ($\Delta t = 1.0\text{ ms}$, $\Delta t / \tau = 0.01$):** Maximum error over $0 \dots 5\tau$ $< 0.5\text{ mV}$ ($< 0.01\%$ of $5\text{ V}$).

---

## 5. Known Numerical Limitations (M1.2 Scope)
1. **Dense LU scaling:** Current linear solver uses dense $O((N+M)^3)$ Gaussian elimination; sparse LU factorization is deferred until larger circuits/benchmarks warrant it.
2. **No inductors or switching dynamics yet:** Inductors, BJTs, MOSFETs, Zener/TVS reverse breakdown, junction capacitance, op-amps, and thermal/rating damage models are scheduled for **M2**.
3. **Fixed timestep per call:** Adaptive LTE-based timestep control for stiff switching transients will be introduced in M2 alongside semiconductor/inductor switching.
