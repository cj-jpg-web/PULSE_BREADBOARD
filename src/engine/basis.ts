import { BasisEntry } from './types';

export const BASIS_DB: Record<string, BasisEntry> = {
  d17_inrush: {
    id: 'd17_inrush',
    title: 'Hot-Plug Inrush & D17 (RB168VAM150) Surge Limit',
    category: 'Datasheet Limit',
    source: 'IPEM Plus schematic_pg2.png (D17 = RB168VAM150, C69 = 220µF, C71 = 10µF) + ROHM RB168VAM150 Datasheet',
    formulaOrSpec: 'I_tot(t) = (V_bat - V_c) / (R_src + R_lim) | Limit: I_FSM < 5.0 A | F1 T1A I²t = 6.73 A²s',
    explanation:
      'When 12.6V UPS feeds uncharged C1 (470µF) + C69/C71 (230µF), unbuffered 0Ω wiring exceeds D17 surge ratings. Adding R_lim = 2.2 Ω 0.5W caps D17 surge to 1.59 A (I²t = 0.0023 A²s) with only ~0.30 V drop and 41.6 mW average loss.',
  },
  rlim_2k2_starve: {
    id: 'rlim_2k2_starve',
    title: 'Wrong 2.2 kΩ Resistor UVLO Collapse',
    category: 'Physics / ODE',
    source: 'Ohm’s Law + Diodes Inc. AP63203 Synchronous Buck Datasheet (V_in min = 3.8V / UVLO ~3.5–5V)',
    formulaOrSpec: 'I_max = 12.6 V / 2,200 Ω = 5.73 mA << ~138 mA steady draw required by ESP32-C5 + IPEM (1.65 W)',
    explanation:
      'Because R_lim sits in SERIES on the 12V power rail, mistaking 2.2 Ω for 2.2 kΩ throttles max current below 6 mA, collapsing IPEM DC+ under load near ~0.4 V so the ESP32-C5 never boots.',
  },
  ap63203_tvs: {
    id: 'ap63203_tvs',
    title: 'AP63203 32V Input Ceiling vs Axial P6KE15A Clamp',
    category: 'DitroniX Schematic',
    source: 'DitroniX Transformer Info.txt ("AP63203 Abs Max: 32V DC"), schematic_pg2.png, Littelfuse P6KE15A Datasheet',
    formulaOrSpec: 'P6KE15A: V_R = 15.0 V, V_BR ≈ 16.7 V, V_C(max) = 21.2 V < 32 V (+10.8 V margin) & < 35 V C1 (+13.8 V)',
    explanation:
      'Unidirectional axial P6KE15A shunts transients >17–21.2V safely to GND (and trips F1 1A fuse on sustained overvoltage), preserving +10.8 V margin below AP63203 destruction.',
  },
  holdup_c1: {
    id: 'holdup_c1',
    title: 'Capacitive Brownout Hold-Up Time (C1 470µF + C69/C71 230µF)',
    category: 'Physics / ODE',
    source: 'Energy Conservation for Constant-Power Switching Regulator + 60 Hz Philippine Grid Cycle',
    formulaOrSpec: 'E = ½ · C_tot · (V₀² − V_min²) | t_holdup = E / P_load = 25.2 ms @ 1.65 W (> 16.7 ms one 60 Hz cycle)',
    explanation:
      '700 µF total bank maintains AP63203 >5.0 V input for 25.2 ms (18.1 ms at 2.3 W Wi-Fi TX peak), bridging UPS relay/switchover glitches across a full 60 Hz cycle without brownout resets.',
  },
  oled_pin_swap: {
    id: 'oled_pin_swap',
    title: '1.3" SH1106 OLED Pin 1/2 Swap & PCF8574T I2C Addressing',
    category: 'DitroniX Schematic',
    source: 'IPEM Plus schematic_pg1.png (JP4: 1=GND, 2=+3V3, 3=SCL GP3, 4=SDA GP2) + SH1106/PCF8574 Datasheets',
    formulaOrSpec: 'OLED = 0x3C | PCF8574T (A0–A2=GND) = 0x20 | DS3231 = 0x68 | Avoid PCF8574AT (0x38–0x3F overlaps 0x3C!)',
    explanation:
      'Many aftermarket 1.3" OLEDs ship with Pin 1/2 as VCC/GND instead of GND/VCC — applying reverse voltage destroys the driver immediately. Using PCF8574T at 0x20 guarantees zero bus collision with OLED 0x3C.',
  },
  pullup_debounce: {
    id: 'pullup_debounce',
    title: 'R1–R3 (10 kΩ) Pull-Ups & C6–C8 (100 nF) Hardware Debounce',
    category: 'Physics / ODE',
    source: 'Standard CMOS Input Noise Immunity & First-Order RC Low-Pass Debounce Timing',
    formulaOrSpec: 'τ = R × C = 10 kΩ × 100 nF = 1.0 ms debounce | I_press = 3.3 V / 10 kΩ = 0.33 mA per button',
    explanation:
      'Without 10 kΩ pull-ups, floating pins pick up 60 Hz EMI / hand capacitance causing phantom clicks. Without 100 nF debounce caps, tactile spring bounce triggers 2–5 rapid transitions per press.',
  },
  pec_hv_dpst: {
    id: 'pec_hv_dpst',
    title: 'DPST Switch, Dual 1A Fuses & PG9 for Cord-and-Plug PH Outlets',
    category: 'PEC 2017 / ERC Standard',
    source: 'Philippine Electrical Code (PEC 2017) Portable Appliance Practice & ERC 230V (±10%) Grid Standards',
    formulaOrSpec: 'PH 230V (±10% = 207–253 V, 60 Hz) reversible 2-prong / L1–L2 | Flux Ratio = (253/60) / (220/50) = 0.958×',
    explanation:
      'Because PH 2-prong wall outlets are non-polarized (plug can invert L/N) and some feeds are L1–L2, cord-and-plug equipment uses DPST switching + dual-line fuses so flipping the plug never leaves an "OFF" bay live at 230V to ground.',
  },
  tx_ac_sense: {
    id: 'tx_ac_sense',
    title: '3W EI Transformer AC Reference & ATM90E36A Sense Limit',
    category: 'DitroniX Schematic',
    source: 'DitroniX schematic_pg2.png ("AC In 8–19V RMS", R85/86 = 100kΩ/1kΩ) + Transformer Info.txt',
    formulaOrSpec: 'P = V·I·cos(θ) | Uncalibrated 2.5° Tx phase lag on 0.72 PF fan -> ~4.6–6.8% active power error until Phi cal',
    explanation:
      'Only an AC-to-AC isolation transformer preserves mains phase & zero-crossings within 8–19V RMS safely. A DC adapter yields 0V AC / dead PF, while skipping inductive calibration leaves transformer phase lag error.',
  },
  ct_differential: {
    id: 'ct_differential',
    title: 'SCT-013-000 Current-Output & Differential 4.8 Ω Burden Rules',
    category: 'DitroniX Schematic',
    source: 'IPEM Plus schematic_pg2.png ("Based on YHDC SCT013-000 100A/50mA 1:2000", 2.4Ω + 2.4Ω = 4.8Ω CT jumpers TOP)',
    formulaOrSpec: 'V_diff = (I_line / 2000) × 4.8 Ω (2 A -> 4.80 mV) | Shared CT sleeves -> +367% crosstalk | L+N clamped -> 0 A',
    explanation:
      'IPEM Plus measures CT pairs differentially across two 2.4 Ω resistors. Tying sleeves together on a metal panel shorts channels (+367% bleed), clamping both L+N cancels magnetic flux to 0.00 A, and 1V CTs double-load the signal.',
  },
  rtc_flash: {
    id: 'rtc_flash',
    title: 'DS3231SN (J6 CR2032) & Onboard ESP32-C5 8MB LittleFS Logging',
    category: 'DitroniX Schematic',
    source: 'IPEM Plus schematic_pg1.png & pg2.png (DS3231 Address 0x68, J6 CR2032 Pin1 GND / Pin2 +3V, ESP32-C5-WROOM-1-N8R8)',
    formulaOrSpec: '4 MB LittleFS partition / 100 B record = 41,943 records = 29.1 days @ 1-min (0 SPI contention)',
    explanation:
      'Without CR2032 on J6, draining mains + UPS resets DS3231 timestamps to 1970-01-01 when offline. Logging internally to ESP32-C5 Flash removes J3 MicroSD MISO GP9 lockups completely.',
  },
};
