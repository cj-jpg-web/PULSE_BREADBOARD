# PULSE Platform — Architecture & Engineering Safeguards

This document captures the approved architecture for evolving `PULSE_BREADBOARD` from a single-project PULSE v4 fault visualizer into a modular, general-purpose electronics design and simulation platform while preserving the existing PULSE v4 workbench.

---

## 1. Hybrid Two-Tier Architecture

```text
Browser SPA (React 19 + TypeScript 5.8 + SVG)
  ├── Legacy PULSE v4 Mode  (preserved untouched behind mode switch until Milestone 6)
  └── Circuit Studio Mode
        ├── Universal Component Registry (6-facet schema)
        ├── Authoritative Project JSON (versioned schemaVersion = 1)
        └── Web Worker Simulation Runtime (timeline independent of rAF FPS)
              ├── Tier A: Rust/WASM (`circuit-core` + `circuit-wasm`)
              │     ├── Node extraction & topology diagnostics
              │     ├── MNA + Newton-Raphson + Backward Euler / Trapezoidal
              │     ├── Fault, rating & simplified thermal monitor
              │     └── SPICE netlist exporter
              └── Mixed-Signal MCU Bridge (M4–M5)
                    ├── `avr8js` (ATmega328P) [M4]
                    ├── `espressif/esp-emulator` (ESP32-C5 spike + integration) [M5]
                    └── Explicitly labeled Generic Behavioral GPIO Board

Optional Decoupled Backend (`services/sim-backend`, local in dev / server later)
  ├── Tier B SPICE Runner: sandboxed `ngspice` (.op, .tran, .ac / Bode, vendor .model) [M3]
  ├── Sandboxed Compiler API: `arduino-cli`, `ESP-IDF` [M4–M5]
  └── Optional Project Sync (never required for offline simulation or precompiled firmware)
```

---

## 2. Universal Component Registry & Traceability

Every built-in, user-defined, or specialized pack component (including future DitroniX IPEM Plus / PULSE v4 hardware in Milestone 6) separates six concerns:

1. **Identity & Traceability:** `manufacturer`, `productName`, `modelNumber`, `revision`, `datasheetRefs`, `schematicRefs`, `bomInfo`, `verificationStatus` (`verified_datasheet`, `verified_bench`, `generic_ideal`, `legacy_unverified`).
2. **Physical Footprint & Pin Geometry:** Exact coordinates on a `2.54 mm` grid, rotation (`0°/90°/180°/270°`), and breadboard-snap flags.
3. **Visual Representation:** Modular SVG renderer driven purely by solver outputs.
4. **Parameters & Ratings:** Typed parameter specs + electrical/thermal limits (`maxVoltageV`, `maxCurrentA`, `maxPowerW`, `thermalRthCPerW`, `thermalCthJPerC`, `i2tMeltA2s`, `reverseBreakdownV`).
5. **Electrical Model & Fidelity Declaration:** Explicit `fidelityClass` (`ideal`, `simplified_behavioral`, `nonlinear_electrical`, `datasheet_derived`, `manufacturer_spice`, `unsupported`), supported analyses (`dc`, `transient`, `ac`, `spice`), Tier A primitive composition, SPICE mapping or explicit `unsupportedSpiceReason`, and documented limitations.
6. **Optional Firmware / Behavioral Adapter:** Pin-level mixed-signal coupling interface.

> **PULSE v4 / IPEM Plus Verification Policy:** Legacy `Rev 1.2606.104P` assumptions in `src/engine/*` and `src/components/*` are explicitly treated as `legacy_unverified` until Milestone 6 schematic/BOM verification.

---

## 3. Core Engineering Safeguards

### A. Electrical Wire-Current Calculation Strategy
- **Why Union-Find alone is insufficient:** Union-Find merges ideal zero-ohm copper connections (breadboard strips, rails, jumper wires) into a single electrical equipotential node. While this is valid for determining connectivity and node voltages, it cannot resolve individual wire currents when multiple wires form parallel paths or loops.
- **Physically and numerically valid strategy:**
  1. **Branch Elements & Current Probes:** Every two-terminal component branch (`R`, `C`, `L`, `V`, `D`, `Switch`) directly yields its branch current from the MNA solution (`I_branch` from `G·ΔV`, companion history, or the voltage-source KCL augmentation variable).
  2. **Individual Wire Currents:** Where individual jumper wire current is observed or animated, wires are either modeled as:
     - **0 V current-sense branches** (augmented MNA current unknowns) when forming non-redundant tree edges, or
     - **Small physical conductor/contact resistance** (`R_wire`, e.g., `10–50 mΩ` jumper + breadboard spring contact resistance) when parallel wire loops or explicit wire-current probing require deterministic current division without singular zero-ohm loops.
  3. **Zero Fabricated Animations:** UI current indicators animate **only** from solved non-zero branch/wire currents (`|I| > I_display_threshold`), in the solved sign direction. At `I = 0`, zero flow is shown.

### B. Virtual Instruments (Physically Valid Measurement Models)
The platform distinguishes four physical multimeter/instrument modes (`MeasurementMode`):
- **`voltage` (Voltmeter):** Differential node voltage `V(probe+) - V(probe-)` (high-impedance ideal or configurable `10 MΩ` input impedance).
- **`current_series` (Ammeter):** True current requires inserting a series measurement element (low-burden shunt / `0 V` MNA current probe) into the broken branch, or attaching to an explicitly solved component terminal branch—never guessing current from an arbitrary pair of unconnected nodes.
- **`resistance_isolated` (Ohmmeter):** Applied only with controlled test excitation (`I_test` or `V_test`) on an **isolated / de-energized** sub-network; attempting ohmmeter measurement on a live energized node reports an explicit live-circuit warning instead of corrupting the operating point.
- **`continuity_deenergized` (Continuity):** Evaluates de-energized path resistance against a continuity threshold (`< R_thresh`) and warns if the circuit is energized.

### C. Versioned Project Compatibility
Every saved/exported project (`CircuitProjectV1`) must include:
- `schemaVersion` (integer, validated strictly on import; unknown future/missing versions are rejected explicitly with actionable diagnostics).
- `id`, `name`, and optional `description`.
- `components[]` (instance ID, definition ID, `(x, y)`, `rotationDeg`, parameters, optional breadboard mount coordinates).
- `connections[]` (wire ID, source/destination `(componentInstanceId, pinId)`, color).
- `simulationSettings` (`mode`, `timestepUs`, `stopTimeMs`, `integrationMethod`).
- Optional `firmware` metadata (`targetBoard`, `framework`, `sourceFiles`, `compiledArtifactRef`).

Future schema upgrades (`v2+`) will register deterministic migration transforms (`migrateV1ToV2`) before graph construction.

### D. Numerical Verification & Topology Diagnostics
- **Timestep-dependent transient tolerances:** Transient integration (`Backward Euler` / `Trapezoidal`) must track step-size truncation error and validate benchmark circuits (RC charging, RL step, diode rectifier) against closed-form analytical curves and `ngspice` within documented timestep-dependent tolerances.
- **Explicit topology & solver diagnostics (`DiagnosticCode`):** The solver never silently returns `NaN`, `0`, or stale values. It classifies and surfaces:
  - `floating_node` — isolated island with no DC path to ground reference.
  - `disconnected_component` — component with unattached/open terminals.
  - `open_branch` — single-ended open wire or open switch path.
  - `inconsistent_voltage_constraint` — parallel ideal voltage sources with unequal voltages or voltage source loop.
  - `direct_short_circuit` — zero-impedance short across a power source or rail.
  - `singular_matrix` — ill-conditioned or singular MNA Jacobian.
  - `non_convergence` — Newton-Raphson failed to converge within iteration/tolerance bounds.

---

## 4. Current Repository Structure (Milestone 1.1)

```text
pulse-breadboard/
├── Cargo.toml                         # Rust workspace (circuit-core, circuit-wasm)
├── crates/
│   ├── circuit-core/                  # Core schema, status, envelope validation, future MNA solver
│   └── circuit-wasm/                  # wasm-bindgen bindings for browser Web Worker
├── docs/
│   └── ARCHITECTURE.md                # Platform architecture & engineering safeguards
├── src/
│   ├── App.tsx                        # Application-level mode switcher (Circuit Studio ↔ Legacy PULSE v4)
│   ├── LegacyPulseApp.tsx             # Preserved root component for Legacy PULSE v4 workbench
│   ├── assets/                        # Preserved 25 hardware & reference PNGs
│   ├── components/                    # Preserved Legacy PULSE v4 UI & SVG vectors
│   ├── engine/                        # Preserved Legacy PULSE v4 netlist, basis, & fault solver
│   ├── platform/                      # New universal platform
│   │   ├── schema/types.ts            # Versioned project & 6-facet component schema + validator
│   │   ├── sim/simWorker.ts           # Web Worker hosting Rust WASM module
│   │   ├── sim/wasmBridge.ts          # Promise client for Worker ↔ React
│   │   ├── sim/wasm-pkg/              # Generated (gitignored) wasm-pack build output
│   │   └── studio/CircuitStudioShell.tsx
│   └── tests/                         # Vitest regression & schema test suite
├── package.json
└── vitest.config.ts
```

---

## 5. Milestone 1–6 Roadmap Summary
1. **M1 (Current):** Repo transition (M1.1) → Rust MNA DC/RC-transient/simplified-diode solver (M1.2) → WASM Worker runtime (M1.3) → Drag/drop breadboard editor & 13-part registry (M1.4) → Physics-driven visuals, Multimeter, 2-Ch Scope, JSON I/O (M1.5) → Verification benchmarks (M1.6).
2. **M2:** Semiconductors (Zener/TVS, BJT, MOSFET, op-amp), RL transients, physics-based faults (`I²t`, ratings) & simplified thermal (`R_th`/`C_th`).
3. **M3:** Optional backend `ngspice` integration, SPICE netlist exporter, `.ac` Bode plots, vendor `.model`/`.subckt`.
4. **M4:** Arduino Uno (`avr8js`), Monaco Editor, sandboxed `arduino-cli` backend, offline `.hex` upload, Serial Monitor/Plotter.
5. **M5:** ESP32 / ESP32-C5 (`espressif/esp-emulator` spike & integration), ESP-IDF / Arduino-ESP32 compiler, I²C/SPI/UART monitors & Logic Analyzer.
6. **M6:** Full hardware verification & migration of DitroniX IPEM Plus and PULSE v4 into an independent verified hardware pack.
