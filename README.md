# PULSE v4 — Interactive Breadboard & Hardware Fault Simulator

An interactive, pure-white **Tinkercad Circuits / Wokwi-style breadboard and bench physics simulator** for the **PULSE v4** `230 V 60 Hz` smart energy monitor built around the **DitroniX IPEM Plus Rev 1.2606.104P** (`ESP32-C5` + `ATM90E36A` + `AP63203` + `DS3231SN` + `TMP102` + `ADS1115`).

Test wiring topology, surge protection, AC/DC fault modes, I²C bus conflicts, CT polarity/crosstalk errors, and hardware protection components safely in your browser before committing anything to a solder joint or PCB.

---

## Key Features

### 1. Unified Whole-Circuit Drafting Workbench
Every stage of PULSE v4 is connected on one pan-and-zoom `.cad-grid` drafting canvas (`2380×1220` SVG viewBox) with instant zone focus presets:
- **Zone 1 (AC Mains & Reference):** Detachable Philippine 2-prong wall plug (`PH Saksakan`) that physically plugs/unplugs and flips `180°`, PG9 cord gland on ABS enclosure wall, `DPST` vs `SPST` rocker switch, `F_MAIN_L/N (2 A)` fuses, separate `WAGO 221-413` L & N lever blocks, `F_AC (500 mA)`, and `3W 230V→12V` EI-core transformer.
- **Zone 2 (`AVIDUS 12 V UPS` & `BB1` Protection Rail):** 400-tie-point breadboard housing `F1 (T1A)`, `R_lim (2.2 Ω 0.5 W)`, `P6KE15A` TVS clamp straddling the center ravine, and `C1 (470 µF 25 V)` bulk hold-up capacitor feeding IPEM `TB6`.
- **Core (`DitroniX IPEM Plus Rev 1.2606.104P`):** Vector PCB with live `3V3 PWR` indicator, `D17` / `AP63203` vector scorch indicators, embedded `J6 CR2032` RTC coin cell, `TB11 AC_V1`, `TB6 DC+`, `JP4` I²C header, and `TB8–10` CT terminals.
- **UI (`BB2` + `BB3`):** `1.3" SH1106` live 4-page I²C OLED (`0x3C`), `C4 (100 nF)`, `PCF8574T` DIP-16 I²C expander (`0x20`) straddling `BB2`'s center channel, `C5 (100 nF)`, and `BB3`'s three clickable tactile buttons (`UP`, `SELECT`, `DOWN`) with `R1–R3 (10 kΩ)` pull-ups and `C6–C8 (100 nF / 104)` hardware debounce caps.
- **Stage 3 (`Utility Feeder`, `TRS Jacks`, `Parallel Breakers` & `CTs`):** Building `230 V IN` panel feeder, `3× 3.5 mm TRS` isolated panel jacks, `CT1 MAIN`, parallel `CB1 (10 A) → CT2 → Electric Fan (65 W, PF 0.72)` and `CB2 (20 A) → CT3 → Electric Kettle (1250 W, PF 1.0)`.

### 2. True Interactive Hole-to-Hole Wiring + Union-Find Netlist Solver
- **Click any breadboard hole or module pin** (`BB1`, `BB2`, `BB3`, `AVIDUS`, `3W Tx`, `IPEM Plus`) and click a destination socket to place custom colored jumper wires (`Red`, `Black`, `Blue`, `Cyan`, `Purple`, `Green`, `Orange`, `Amber`).
- Hovering any hole highlights its conductive 5-hole strip (`a–e`, `f–j`) or horizontal power rail (`+`, `-`).
- **Wire Menu (`Wire ▾`)** lets you switch wire colors, select/recolor/unplug individual wires (`Delete` / `Backspace`), **Strip All Wires** for practice wiring from scratch, or **Restore Default Working Bench**.
- A Union-Find connectivity engine ([`src/engine/netlist.ts`](src/engine/netlist.ts)) evaluates real electrical nets — detecting direct rail shorts (blowing `F1`), `R_lim` bypass jumpers (burning `D17`), open feeders, reversed OLED `VCC`/`GND` wiring, and floating pull-ups.

### 3. Spotlight Focus Cards with Real Component Photos
- Click any physical component on the canvas to softly fade unrelated elements (**Spotlight Fade**) and open its inspector card displaying:
  - **Real Hardware Reference Photo** (`src/assets/` and `src/assets/refs/`)
  - **Role badge, electrical specs, and plain-English purpose**
  - **Interactive fault injection controls** (e.g., `0 Ω` inrush burn, `2.2 kΩ` buck brownout, `PCF8574AT 0x3C` I²C address clash, `SPST` plug-flip `230 V` hazard, `L + N` CT cancellation, TRS sleeve crosstalk)
  - **`Basis` Modal** referencing DitroniX schematic sheets, datasheets, RC ODE math, and PEC standards ([`src/engine/basis.ts`](src/engine/basis.ts)).

### 4. Docked Transient Oscilloscope & Diagnostics (`Display ▾`)
- Side controls and diagnostics stay tucked out of the way by default.
- Toggling **Scope & Diagnostics** docks a `10 µs` RK-Euler inrush & hold-up oscilloscope (`I_inrush(t)`, `V_C1(t)`, `I²t`, and `5.0 A D17 I_FSM` limit line) cleanly beneath the canvas without obstructing any Stage 3 components.

---

## Project Structure

```text
pulse_bench_sim/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
└── src/
    ├── App.tsx                       # Root state, netlist evaluation, keyboard shortcuts
    ├── index.css                     # CAD drafting grid & fault animations
    ├── main.tsx
    ├── assets/                       # Real hardware reference PNGs (PCBs & BOM parts)
    ├── engine/
    │   ├── types.ts                  # Fault state, diagnostic, and telemetry interfaces
    │   ├── basis.ts                  # Datasheet, schematic & PEC physics basis entries
    │   ├── netlist.ts                # Union-Find breadboard strip/rail & wire solver
    │   └── solver.ts                 # 10 µs RC inrush ODE, burnout latches & CT metrology
    └── components/
        ├── BreadboardSvg.tsx         # Aligned 400-pt breadboard & interactive sockets
        ├── HardwareVectors.tsx       # Tinkercad-style 2.5D interactive vector hardware
        ├── UnifiedCanvas.tsx         # Pan/zoom whole-circuit workbench & wire editor
        ├── sockets.ts                # Module socket coordinate & label registry
        ├── ComponentPopover.tsx      # Spotlight card with real photo, specs & toggles
        ├── TopSimBar.tsx             # Calm toolbar (Sim, Status, Wire, Focus, Display)
        ├── SideControlsDrawer.tsx    # Optional hideable right-side telemetry/toggles
        ├── ScopeDrawer.tsx           # Docked bottom transient oscilloscope & diagnostics
        └── BasisModal.tsx            # Technical basis & formula proof modal
```

---

## Getting Started

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`, or specify `npm run dev -- --port 5175 --strictPort`).

### Production Build Check

```bash
npm run build
```

Runs `tsc --noEmit` followed by `vite build` to output static assets into `dist/`.

---

## Tech Stack

- **React 19** & **TypeScript 5.8**
- **Vite 6**
- **Tailwind CSS v4**
- **Lucide React** icons

---

## License

Released under the [MIT License](LICENSE).
