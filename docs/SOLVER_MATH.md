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

## 3.1 M2.1 Advanced Diode, Zener & TVS Extensions (`ModelFidelity::NonlinearElectrical`)

All two-terminal diode family primitives (`Diode`, `Led`, `ZenerDiode`, `TvsDiode`) share a unified C¹-continuous constitutive junction kernel parameterized by `DiodeModelParams`:

| Parameter | Rust Field | Units | Default | Physical Meaning / ngspice `.model D` Equivalent |
| --- | --- | --- | --- | --- |
| Saturation Current | `is_a` | A | `2.52e-9` | Forward Shockley scale current (`IS`) |
| Forward Ideality | `n` | — | `1.752` | Forward emission coefficient (`N`) |
| Thermal Voltage | `vt_v` | V | `0.02585` | Junction thermal potential $kT/q$ at $300\text{ K}$ |
| Series Resistance | `rs_ohms` | $\Omega$ | `0.568` | Bulk / lead contact resistance (`RS`, explicit internal node) |
| Conditioning Conductance | `g_min` | S | `1e-12` | Minimum diagonal Jacobian floor (`GMIN`) |
| Reverse Leakage | `g_leak_s` | S | `0.0` | Parallel off-state/standby leakage conductance |
| Breakdown Voltage | `bv_v` | V | `None` | Positive breakdown magnitude $B_v$ (`BV`) |
| Breakdown Knee Current | `ibv_a` | A | `1e-3` | Current magnitude at nominal knee $V_j = \pm B_v$ (`IBV`) |
| Breakdown Ideality | `nbv` | — | `1.0` | Reverse/clamping avalanche emission factor (`NBV`) |
| Bidirectional Flag | `bidirectional` | bool | `false` | Enables symmetrical $\pm B_v$ clamping (bidirectional TVS) |

### Junction Equations

1. **Unidirectional (`bidirectional = false`)** — standard rectifier/signal diode (`Bv = 100 V`), LED, Zener diode (`Bv = 5.1 V`), and unidirectional TVS (`Bv = 16.7 V`):
   $$I_d(V_j) = I_s\left(e^{\frac{V_j}{n V_t}} - 1\right) - I_{bv}\left(e^{\frac{-(V_j + B_v)}{n_{bv} V_t}} - e^{\frac{-B_v}{n_{bv} V_t}}\right) + (G_{\text{leak}} + G_{\min}) V_j$$
   (the reverse breakdown term is omitted when $B_v = \text{None}$). Notice $I_d(0) = 0$ identically.
2. **Bidirectional TVS (`bidirectional = true`, requires $B_v > 0$):**
   $$I_d(V_j) = I_{bv}\left(e^{\frac{V_j - B_v}{n_{bv} V_t}} - e^{\frac{-B_v}{n_{bv} V_t}}\right) - I_{bv}\left(e^{\frac{-(V_j + B_v)}{n_{bv} V_t}} - e^{\frac{-B_v}{n_{bv} V_t}}\right) + (G_{\text{leak}} + G_{\min}) V_j$$
   Strictly odd-symmetric ($I_d(-V_j) = -I_d(+V_j)$) with positive differential conductance $g_d > 0$ everywhere.
3. **Two-Sided `DEVpnjlim` Damping & Overflow Clamping:**
   - Exponents exceeding `DIODE_EXP_CLAMP_X = 60.0` transition smoothly with $C^1$ linear tangent continuation on both forward and breakdown branches.
   - `limit_junction_voltage` applies SPICE logarithmic damping on both the forward diode knee ($V_j > V_{\text{crit}}$) and the shifted breakdown coordinates $u = \pm V_j - B_v$ whenever $|V_j| > B_v$.
4. **Operating Regions:** Reports `cutoff`, `forward_conduction`, `reverse_breakdown`, `clamping_positive`, or `clamping_negative`.

### M2.1 Limitations
- Static/quasi-static $I$-$V$ curves only: reverse-recovery charge / depletion capacitance ($C_{j0}$), temperature-dependent $B_v(T)$ coefficients, and thermal $I^2 t$ / $P_{\max}$ permanent damage are deferred to M2.6.

---

## 3.2 M2.2 Ebers-Moll BJT Model (`ModelFidelity::NonlinearElectrical`)

Both `npn_bjt` ($s = +1$) and `pnp_bjt` ($s = -1$) implement the coupled 3-terminal transport Ebers-Moll model with optional ohmic terminal resistances $R_C, R_B, R_E$ (each introducing an explicit internal node when $> 0$).

- **Internal Junction Potentials:** $v_{be} = s(V_{b'} - V_{e'})$, $v_{bc} = s(V_{b'} - V_{c'})$.
- **Transport Diode Currents:** $I_f(v_{be})$ and $I_r(v_{bc})$ use the same overflow-clamped $C^1$ Shockley evaluation (`DIODE_EXP_CLAMP_X = 60.0`) with independent two-sided `DEVpnjlim` step damping.
- **Exact KCL-Conserving Terminal Currents Entering `[C', B', E']`:**
  $$i_C = s\left[ I_f - I_r\left(1 + \frac{1}{\beta_R}\right)\right] + G_p(V_{c'}-V_{b'}) + G_{\min}(V_{c'}-V_{e'})$$
  $$i_B = s\left[ \frac{I_f}{\beta_F} + \frac{I_r}{\beta_R}\right] + G_p(V_{b'}-V_{e'}) + G_p(V_{b'}-V_{c'})$$
  $$i_E = s\left[ -I_f\left(1 + \frac{1}{\beta_F}\right) + I_r\right] + G_p(V_{e'}-V_{b'}) + G_{\min}(V_{e'}-V_{c'})$$
  Because the nonlinear, leakage ($G_p = G_{\text{leak}} + G_{\min}$), and $G_{\min}$ coefficients cancel algebraically, $i_C + i_B + i_E \equiv 0$ holds to machine precision at every iterate, and the $3\times 3$ Jacobian matrix rows and columns each sum identically to zero.
- **Operating Regions:** `cutoff`, `forward_active`, `reverse_active`, `saturation` derived directly from active junction currents $(I_f, I_r)$ and potentials.

---

## 3.3 M2.2 Shichman-Hodges Level-1 MOSFET + Intrinsic Body Diode (`ModelFidelity::NonlinearElectrical`)

Both `nmos` ($s = +1$) and `pmos` ($s = -1$) combine a 4-terminal Shichman-Hodges Level-1 channel (`d_int`, `s_int`, `g`, `body`) with optional ohmic $R_D, R_S$, gate oxide leakage conductance $G_{\text{gate}} + G_{\min}$, and an intrinsic PN body diode across (`body`, `d_int`) for NMOS or (`d_int`, `body`) for PMOS. Three-terminal discrete devices tie `body` internally to `source`.

- **Operating Regions (normalized $v_{gs}, v_{ds} \ge 0$, effective $V_{th,\text{eff}}$):**
  - **Cutoff ($v_{gs} \le V_{th,\text{eff}}$):** $I_{\text{ch}} = G_{\min} v_{ds}$.
  - **Triode / Linear ($0 < v_{ds} < v_{ov}$):** $I_{\text{ch}} = K\left(v_{ov} v_{ds} - \frac{1}{2}v_{ds}^2\right)(1 + \lambda v_{ds}) + G_{\min} v_{ds}$.
  - **Saturation / Active Current-Source ($v_{ds} \ge v_{ov} > 0$):** $I_{\text{ch}} = \frac{1}{2}K v_{ov}^2(1 + \lambda v_{ds}) + G_{\min} v_{ds}$. *(Note: MOSFET `saturation` is the constant-current pinch-off region, opposite in meaning to BJT `saturation`!)*
- Both value and partial derivatives $(g_m, g_{ds}, g_{mb})$ are $C^1$-continuous across $v_{ds} = v_{ov}$ and smoothly invert across $v_{ds} = 0$.

### M2.2 Limitations
- Compact Level-1 / Ebers-Moll DC+quasi-static curves only: Early voltage ($V_{AF}$), high-injection ($I_{KF}$), subthreshold exponential tail, velocity saturation, $C_{gs}/C_{gd}/C_{je}/C_{jc}$ depletion/Miller capacitances, storage time $\tau_F$, and thermal/SOA limits are omitted (thermal/rating damage models arrive in M2.6).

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
