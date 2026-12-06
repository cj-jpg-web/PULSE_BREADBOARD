import React from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, RotateCcw, X, Zap } from 'lucide-react';
import avidusImg from '../assets/avidus_clean.png';
import cr2032Img from '../assets/cr2032_holder.png';
import ipemPcbImg from '../assets/ipem_plus_pcb.png';
import tx3wImg from '../assets/tx3w.png';
import btnRef from '../assets/refs/btn.png';
import cap104Ref from '../assets/refs/cap104.png';
import capelRef from '../assets/refs/capel.png';
import dcjackRef from '../assets/refs/dcjack.png';
import dpstRef from '../assets/refs/dpst.png';
import fuseRef from '../assets/refs/fuse.png';
import hdr4Ref from '../assets/refs/hdr4.png';
import mcbMainRef from '../assets/refs/mcb_main.png';
import oledRef from '../assets/refs/oled.png';
import pcfRef from '../assets/refs/pcf.png';
import pg9Ref from '../assets/refs/pg9.png';
import plugRef from '../assets/refs/plug.png';
import res2r2Ref from '../assets/refs/res2r2.png';
import sctRef from '../assets/refs/sct.png';
import trsRef from '../assets/refs/trs.png';
import tvsRef from '../assets/refs/tvs.png';
import wagoRef from '../assets/refs/wago.png';
import { SimFaultState, SimResult } from '../engine/types';

export type PartId =
  | 'plug'
  | 'pg9'
  | 'breaker'
  | 'f_main'
  | 'wago'
  | 'f_ac'
  | 'tx3w'
  | 'avidus'
  | 'f1_bb1'
  | 'r_lim'
  | 'tvs_bb1'
  | 'c1_bb1'
  | 'bb1_out'
  | 'ipem'
  | 'cr2032'
  | 'jp4_bus'
  | 'oled'
  | 'c4_bb2'
  | 'pcf_bb2'
  | 'c5_bb2'
  | 'bb3_btns'
  | 'trs_jacks'
  | 'ct_clamps'
  | 'loads';

interface ComponentPopoverProps {
  partId: PartId | null;
  state: SimFaultState;
  res: SimResult;
  oledPage: number;
  onSetOledPage: (page: number) => void;
  onPatch: (patch: Partial<SimFaultState>) => void;
  onRepair: () => void;
  onClose: () => void;
  onShowBasis: (basisId: string) => void;
}

const ToggleGroup: React.FC<{
  label: string;
  options: { id: string; label: string; danger?: boolean }[];
  value: string;
  onChange: (id: string) => void;
}> = ({ label, options, value, onChange }) => (
  <div className="space-y-1">
    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</div>
    <div className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            onClick={() => onChange(opt.id)}
            className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${
              active
                ? opt.danger
                  ? 'border-rose-500 bg-rose-50 text-rose-700'
                  : 'border-sky-600 bg-sky-50 text-sky-800'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  </div>
);

export const ComponentPopover: React.FC<ComponentPopoverProps> = ({
  partId,
  state,
  res,
  oledPage,
  onSetOledPage,
  onPatch,
  onRepair,
  onClose,
  onShowBasis,
}) => {
  if (!partId) return null;

  const meta: Record<
    PartId,
    {
      title: string;
      role: string;
      photo: string;
      specs: string[];
      purpose: string;
      basisId?: string;
      statusOk: boolean;
      note: string;
    }
  > = {
    plug: {
      title: 'PH Wall Outlet & Detachable AC Plug',
      role: 'AC Mains Source',
      photo: plugRef,
      specs: [`${state.gridVoltage.toFixed(0)} Vrms`, '60 Hz', 'Unpolarized 2-Pin'],
      purpose: 'Plugs into the wall receptacle to feed 230 V grid power; reversible 2-prong orientation can flip L and N.',
      basisId: 'pec_hv_dpst',
      statusOk: state.wallAcOn && !state.plugFlipped,
      note: !state.wallAcOn
        ? 'Male cord plug pulled out of wall socket (0 Vrms).'
        : state.plugFlipped
          ? 'Live (L) & Neutral (N) prongs flipped 180° in unpolarized wall socket!'
          : `Plug seated cleanly — supplying ${state.gridVoltage} Vrms 60 Hz L/N mains.`,
    },
    pg9: {
      title: 'PG9 Nylon Cord Grip / Strain Relief',
      role: 'Mechanical Safety Entry',
      photo: pg9Ref,
      specs: ['4–8 mm Cable', 'IP68 Nylon', 'ABS Wall Lock'],
      purpose: 'Anchors the AC power cord at the enclosure wall so physical tugs cannot pull out live WAGO terminals.',
      statusOk: state.pg9Present,
      note: state.pg9Present
        ? 'Cord anchored at ABS wall entry — pulling cable cannot tear WAGO wires.'
        : 'PG9 gland removed — pulling the AC cord directly stresses 230 V WAGO terminals.',
    },
    breaker: {
      title: 'Main Enclosure Rocker Switch',
      role: 'HV Power Isolation',
      photo: dpstRef,
      specs: ['250 V AC / 10 A', state.switchType === 'dpst' ? 'DPST 2-Pole' : 'SPST 1-Pole'],
      purpose: 'Disconnects both Line and Neutral poles simultaneously so internal circuitry drops safely to 0 V.',
      basisId: 'pec_hv_dpst',
      statusOk: state.switchType === 'dpst' && state.switchClosed,
      note:
        state.switchType === 'spst' && !state.switchClosed && state.plugFlipped
          ? 'HAZARD: SPST opened Neutral only; internal circuitry stays at 230 V potential!'
          : state.switchType === 'dpst'
            ? state.switchClosed
              ? 'DPST isolating both L & N poles cleanly when opened.'
              : 'DPST switch OPEN — both L and N isolated safely.'
            : 'SPST 1-pole switch — vulnerable to reversed plug polarity.',
    },
    f_main: {
      title: 'F_MAIN_L & F_MAIN_N Primary Fuses',
      role: 'Mains Overcurrent Protection',
      photo: fuseRef,
      specs: ['2.0 A / 250 V', '5×20 mm Slow-Blow', 'Dual Line + Neutral'],
      purpose: 'Clears short circuits on either Line or Neutral inside the enclosure before house breakers trip.',
      statusOk: state.fMainLIntact && state.fMainNIntact && !state.blownFMainL && !state.blownFMainN,
      note:
        state.fMainLIntact && state.fMainNIntact && !state.blownFMainL && !state.blownFMainN
          ? 'Both 2 A enclosure fuses intact (Line & Neutral protected).'
          : 'One or both main fuses open — downstream AC distribution dead.',
    },
    wago: {
      title: 'Dual WAGO 221-413 Split Blocks',
      role: 'HV Mains Bus Splitter',
      photo: wagoRef,
      specs: ['32 A / 450 V', '3-Port Lever', 'Separate L & N'],
      purpose: 'Splits mains safely into two parallel AC paths: one to the sense transformer and one to the 12 V UPS.',
      statusOk: state.wagoConnected,
      note: state.wagoConnected
        ? 'Separate L block & N block feeding Tx and Internal Outlet in parallel.'
        : 'WAGO lever cages opened — AC circuit interrupted safely.',
    },
    f_ac: {
      title: 'F_AC Secondary Fuse',
      role: 'Transformer Primary Guard',
      photo: fuseRef,
      specs: ['500 mA / 250 V', '5×20 mm Glass', 'Primary Branch'],
      purpose: 'Protects the thin primary winding of the 3 W voltage-sense transformer against winding faults.',
      statusOk: state.fAcIntact && !state.blownFAc,
      note:
        state.fAcIntact && !state.blownFAc
          ? 'Protecting 3W 230V/12V transformer primary.'
          : '500 mA fuse open — IPEM AC_V1 loses voltage reference (0 W readout).',
    },
    tx3w: {
      title: '3W Step-Down Voltage Transformer',
      role: 'Isolated AC Waveform Sensor',
      photo: tx3wImg,
      specs: ['230 V → 12 V AC', '3 W EI Core', '2.5 kV Isolation'],
      purpose: 'Provides an isolated low-voltage 60 Hz sine copy for ATM90E36A Vrms and phase-angle metrology.',
      basisId: 'tx_ac_sense',
      statusOk: state.txMode === '12vac' || state.txMode === '9vac',
      note:
        state.txMode === 'wrong_dc'
          ? 'CRITICAL FAULT: DC adapter connected to AC_V1 — zero-crossing dead (0 Hz / 0 W).'
          : state.txMode === 'missing'
            ? 'Transformer removed — AC_V1 floating (0 Vrms).'
            : `Stepping down cleanly to ${res.txSecondaryVrms.toFixed(1)} Vrms at IPEM AC_V1.`,
    },
    avidus: {
      title: 'AVIDUS 12 V Mini UPS (3× 18650)',
      role: 'Uninterruptible 12 V Supply',
      photo: avidusImg,
      specs: ['12.6 V DC Out', '2 A Max', 'Auto Battery Hold'],
      purpose: 'Keeps the ESP32-C5 logger online during brownouts and blackouts so outage events get saved.',
      statusOk: state.avidusConnected,
      note: state.avidusConnected
        ? state.wallAcOn && state.wagoConnected && state.switchClosed
          ? `Online Float Charge: ${state.avidusVoltage.toFixed(1)} V DC`
          : `Battery Backup Hold-Up Active: ${state.avidusVoltage.toFixed(1)} V DC`
        : 'DC UPS unplugged — IPEM 12 V DC bus drops to 0 V.',
    },
    f1_bb1: {
      title: 'BB1 F1 (T1A Slow-Blow Glass Fuse)',
      role: 'DC Input Overcurrent Guard',
      photo: fuseRef,
      specs: ['1.0 A / 250 V', 'I²t = 6.73 A²s', 'BB1 Col 4–9'],
      purpose: 'Opens cleanly if a reversed diode, shorted capacitor, or mis-wired column draws sustained fault current.',
      basisId: 'd17_inrush',
      statusOk: state.f1Intact && !state.blownF1,
      note:
        state.f1Intact && !state.blownF1
          ? `Intact. Surge I²t = ${res.d17I2t.toFixed(4)} A²s (safe below 6.73 A²s).`
          : 'Fuse OPEN — fix any 12 V short then click Repair Burned.',
    },
    r_lim: {
      title: 'BB1 R_lim Current-Limiting Resistor',
      role: 'Hot-Plug Inrush Soft-Starter',
      photo: res2r2Ref,
      specs: ['2.2 Ω ±5%', '0.5 W Film', '1.59 A Peak (< 5.0 A)'],
      purpose: 'Limits hot-plug capacitor inrush current so onboard diode D17 never exceeds its 5.0 A surge rating.',
      basisId: state.rLimMode === '2k2_wrong' ? 'rlim_2k2_starve' : 'd17_inrush',
      statusOk: state.rLimMode === '2r2',
      note:
        state.burnedD17 && state.rLimMode === '0r_short'
          ? 'D17 BURNED OPEN (> 5.0 A surge from 0 Ω path)! Restore 2.2 Ω then click Repair Burned.'
          : state.rLimMode === '2r2'
            ? `Limits hot-plug D17 inrush to ${res.hotPlugD17PeakA.toFixed(2)} A (< 5.0 A RB168VAM150 I_FSM).`
            : state.rLimMode === '0r_short'
              ? `DANGER: 0 Ω path surges ${res.hotPlugD17PeakA.toFixed(1)} A (> 5.0 A I_FSM) — destroys D17!`
              : state.rLimMode === '2k2_wrong'
                ? 'BROWNOUT: 2.2 kΩ starves AP63203 (< 3.5 V UVLO at 138 mA ESP32-C5 draw).'
                : 'Open circuit — no 12 V path reaches IPEM Plus.',
    },
    tvs_bb1: {
      title: 'BB1 D1: P6KE15A Bidirectional TVS Diode',
      role: 'Transient Voltage Spike Clamp',
      photo: tvsRef,
      specs: ['V_BR 14.3–15.8 V', 'V_C 21.2 V Max', '600 W Pulse'],
      purpose: 'Clamps inductive kickback spikes from DC cable unplugging well below the AP63203 35 V limit.',
      basisId: 'ap63203_tvs',
      statusOk: state.tvsMode === 'p6ke15a',
      note:
        state.tvsMode === 'p6ke15a'
          ? 'Clamps transient inductive spikes > 21.2 V before D17 / AP63203.'
          : state.tvsMode === 'missing'
            ? 'Unclamped spikes (>32 V) or missing TVS jumper — risks AP63203 destruction!'
            : 'Shorted polarity clamps 12 V UPS straight through R_lim!',
    },
    c1_bb1: {
      title: 'BB1 C1: 470 µF Electrolytic Bulk Cap',
      role: 'Power Swap Hold-Up Bank',
      photo: capelRef,
      specs: ['470 µF / 25 V', '700 µF Total Rail', `Hold-Up ${res.holdUpMs.toFixed(1)} ms`],
      purpose: 'Holds the 12 V rail up across > 16.7 ms AC switchover glitches without rebooting the ESP32-C5.',
      basisId: 'holdup_c1',
      statusOk: state.cap1Mode === '470uf',
      note:
        state.cap1Mode === '470uf'
          ? `Adds ${res.holdUpMs.toFixed(1)} ms swap holdup (> 16.7 ms one 60 Hz cycle).`
          : state.cap1Mode === 'missing'
            ? 'Missing or disconnected — capacitance drops to 230 µF (~8.3 ms holdup).'
            : 'Electrolytic reversed — shorts 12 V rail to GND!',
    },
    bb1_out: {
      title: 'BB1 → IPEM Plus 12 V Harness',
      role: 'Filtered DC Feeder',
      photo: dcjackRef,
      specs: ['18 AWG Pair', 'TB6 DC+ / GND', `${res.vProtected12.toFixed(2)} V`],
      purpose: 'Carries surge-protected, transient-clamped 12 V power from BB1 directly into IPEM terminal TB6.',
      statusOk: state.bb1OutputConnected,
      note: state.bb1OutputConnected
        ? `Delivering ${res.vProtected12.toFixed(2)} V DC to IPEM TB6.`
        : '2-pin 12 V harness unplugged or incomplete from BB1 to IPEM TB6.',
    },
    ipem: {
      title: 'DitroniX IPEM Plus Rev 1.2606.104P',
      role: 'Main Energy Metrology PCB',
      photo: ipemPcbImg,
      specs: ['ESP32-C5', 'ATM90E36A', 'AP63203 +3.3V', 'D17 Schottky'],
      purpose: 'Digitizes 3 CT channels + AC voltage at high speed, runs local UI over I2C, and logs telemetry.',
      basisId: 'd17_inrush',
      statusOk: !state.burnedD17 && !state.burnedAp63203 && res.v3v3Rail >= 3.2,
      note:
        state.burnedD17 || state.burnedAp63203
          ? 'PERMANENT SILICON DAMAGE LATCHED — Fix fault & click Repair Burned.'
          : `Rail OK: DC_IN=${res.vProtected12.toFixed(2)} V, 3.3V=${res.v3v3Rail.toFixed(2)} V, ESP32=${res.ipemPowered ? 'BOOTED' : 'OFF'}.`,
    },
    cr2032: {
      title: 'J6 CR2032 RTC Backup Coin Cell',
      role: 'Real-Time Clock Memory Cell',
      photo: cr2032Img,
      specs: ['3.0 V Lithium', 'DS3231SN (0x68)', 'J6 Socket'],
      purpose: 'Preserves accurate UNIX timestamps inside DS3231SN when both mains AC and UPS power are removed.',
      basisId: 'rtc_flash',
      statusOk: state.cr2032Installed,
      note: state.cr2032Installed
        ? 'Maintaining 3.0 V epoch timestamp across blackouts.'
        : 'Removed — DS3231SN loses epoch timestamp after AC/UPS power cycle.',
    },
    jp4_bus: {
      title: 'JP4 I2C 4-Wire Ribbon Bus',
      role: 'Logic Power & I2C Interconnect',
      photo: hdr4Ref,
      specs: ['Pin1 GND • Pin2 +3V3', 'Pin3 SCL (GP3)', 'Pin4 SDA (GP2)'],
      purpose: 'Connects the IPEM Plus 3.3 V rail and GP2/GP3 I2C bus out to breadboard BB2 devices.',
      basisId: 'oled_pin_swap',
      statusOk: state.jp4WireConnected,
      note: state.jp4WireConnected
        ? 'All 4 I2C/power leads seated cleanly from JP4 to BB2.'
        : 'JP4 bus incomplete or unplugged — check wire from JP4 to BB2.',
    },
    oled: {
      title: '1.3" SH1106 I2C OLED Display',
      role: 'Local Live Telemetry Screen',
      photo: oledRef,
      specs: ['128×64 px', 'Fixed Addr 0x3C', 'Pin1=GND 2=VCC 3=SCL 4=SDA'],
      purpose: 'Displays real-time voltage, wattage, power factor, and faults across 4 selectable pages.',
      basisId: 'oled_pin_swap',
      statusOk: state.oledInstalled && !state.oledPinSwapped && !state.burnedOled,
      note: state.burnedOled
        ? 'PERMANENTLY FRIED — Reverse VCC/GND destroyed SH1106 driver!'
        : state.oledPinSwapped
          ? 'Reversed Pin 1/2 (+3.3 V into GND) — destroys OLED instantly when powered!'
          : state.oledInstalled
            ? `Active at 0x3C • Showing Page ${oledPage}/4`
            : 'OLED unplugged from BB2.',
    },
    c4_bb2: {
      title: 'BB2 C4 (100 nF 104 Ceramic Bypass)',
      role: 'OLED Charge-Pump Decoupling',
      photo: cap104Ref,
      specs: ['100 nF (104)', '50 V Ceramic', 'Across OLED 8g–9g'],
      purpose: 'Suppresses high-frequency OLED charge-pump noise right at the display header pins.',
      statusOk: state.c4Present,
      note: state.c4Present
        ? 'Filters SH1106 charge-pump spikes off 3.3 V rail.'
        : 'Removed — charge-pump current ripple appears on +3V3.',
    },
    pcf_bb2: {
      title: 'PCF8574T DIP-16 I2C Expander',
      role: 'I2C GPIO Button Expander',
      photo: pcfRef,
      specs: ['8-Bit I/O', 'Addr 0x20 (A0-2=0)', 'DIP-16 Straddle'],
      purpose: 'Reads the UP, SELECT, and DOWN tactile pushbuttons over I2C without needing extra ESP32 pins.',
      basisId: 'oled_pin_swap',
      statusOk: state.pcfVariant === 'pcf8574t_0x20',
      note:
        state.pcfVariant === 'pcf8574t_0x20'
          ? 'Safe at 0x20 — zero conflict with SH1106 (0x3C), ADS1115 (0x49), TMP102 (0x4A), 24C64 (0x50), DS3231 (0x68).'
          : state.pcfVariant === 'pcf8574at_0x3c'
            ? 'ADDRESS CLASH at 0x3C! PCF8574AT collides directly with OLED (0x3C) -> SDA locked low!'
            : 'PCF8574 removed or missing BB2 wires — button P0/P1/P2 reads fail.',
    },
    c5_bb2: {
      title: 'BB2 C5 (100 nF 104 Ceramic Bypass)',
      role: 'Expander IC Decoupling',
      photo: cap104Ref,
      specs: ['100 nF (104)', '50 V Ceramic', 'Beside PCF Pin 16'],
      purpose: 'Stabilizes the 3.3 V supply directly adjacent to the PCF8574T DIP-16 logic VCC pin.',
      statusOk: state.c5Present,
      note: state.c5Present
        ? 'Decouples PCF8574T logic switching transients.'
        : 'Removed — local digital noise increases on VCC.',
    },
    bb3_btns: {
      title: 'BB3 Button Array + R1–R3 + C6–C8',
      role: 'Hardware-Debounced User Input',
      photo: btnRef,
      specs: ['10 kΩ Pull-Ups', '100 nF (104) Caps', 'τ = 1.0 ms'],
      purpose: 'Prevents mains 60 Hz EMI false triggers and eliminates switch contact bounce when pressing buttons.',
      basisId: 'pullup_debounce',
      statusOk: state.rPullupsPresent && state.cDebouncePresent,
      note: !state.rPullupsPresent
        ? 'R1-R3 10kΩ pull-ups MISSING or unpowered (+3.3V wire missing) — EMI triggers ghost presses!'
        : !state.cDebouncePresent
          ? '104 debounce caps removed — mechanical contacts chatter 4–8× per press.'
          : '10kΩ × 100nF gives τ = 1.0 ms clean hardware debounce.',
    },
    trs_jacks: {
      title: '3× Panel-Mount 3.5 mm TRS Jacks',
      role: 'Isolated Differential CT Interface',
      photo: trsRef,
      specs: ['CT1 / CT2 / CT3', 'Isolated Nylon Sleeves', '600 V Lead Sleeve'],
      purpose: 'Connects split-core CTs cleanly into IPEM differential 4.8 Ω burdens without channel-to-channel crosstalk.',
      basisId: 'ct_differential',
      statusOk: state.trsSleevesIsolated && state.sleeve600vPresent && state.ctClampWiring !== 'unplugged_live',
      note: !state.trsSleevesIsolated
        ? 'CROSSTALK FAULT: Exposed metal sleeves shorting on panel — +367% fake CT1/CT2 reading!'
        : 'Isolated sleeves keep CT1/CT2/CT3 differential burdens independent.',
    },
    ct_clamps: {
      title: 'YHDC SCT-013-000 Current Clamps',
      role: 'Non-Invasive Line Current Sensors',
      photo: sctRef,
      specs: ['100 A : 50 mA (1:2000)', 'Current-Output Only', 'K→L Arrow'],
      purpose: 'Measures branch and main current via magnetic induction around the Line wire only.',
      basisId: state.phiCalibrated ? 'ct_differential' : 'tx_ac_sense',
      statusOk:
        state.ctType === 'sct_50ma' &&
        state.ctClampWiring === 'l_only' &&
        state.phiCalibrated,
      note:
        state.ctType === 'sct_1v_wrong'
          ? 'WRONG SENSOR (SCT-013-030 1V Voltage Out) — IPEM 4.8 Ω shunt divides signal by ~26× (~96% under-read)!'
          : state.ctClampWiring === 'l_plus_n'
            ? 'KCL CANCELLATION: Clamping both L + N inside core gives I_L + I_N = 0 A net flux -> 0 W!'
            : state.ctClampWiring === 'reversed'
              ? 'Reversed arrow polarity flips signed watts (-W).'
              : !state.phiCalibrated
                ? 'Uncalibrated 2.5° Tx phase lag shifts inductive Fan reading by ~6%.'
                : 'SCT-013-000 around LINE conductor only + Phi calibrated — exact KCL match.',
    },
    loads: {
      title: 'Stage 3 Parallel Breaker Panel & Loads',
      role: 'Real-Time Bench Calibration Loads',
      photo: mcbMainRef,
      specs: ['CB1 Fan (65 W / 0.72 PF)', 'CB2 Kettle (1250 W / 1.0 PF)'],
      purpose: 'Provides resistive and inductive loads to verify active power, power factor, and KCL branch conservation.',
      basisId: 'tx_ac_sense',
      statusOk: true,
      note: `True Sum = ${res.trueTotalW.toFixed(0)} W | Measured OLED = ${res.measuredWTotal.toFixed(0)} W.`,
    },
  };

  const m = meta[partId];

  return (
    <div className="fixed bottom-4 left-4 z-40 w-[395px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-300 bg-white/98 p-4 shadow-2xl backdrop-blur">
      <div className="mb-2.5 flex items-start justify-between gap-2.5">
        {/* Real-World Photo Reference Thumbnail */}
        <div className="flex shrink-0 flex-col items-center">
          <div className="flex h-20 w-24 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-1">
            <img src={m.photo} alt={m.title} className="max-h-full max-w-full object-contain" />
          </div>
          <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">
            Real Part
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-center justify-between gap-1">
            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-sky-700 ring-1 ring-sky-200">
              {m.role}
            </span>
            <button
              onClick={onClose}
              className="rounded-lg border border-slate-200 p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="Close & clear focus (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <h3 className="text-sm font-bold leading-snug text-slate-900">{m.title}</h3>
          <p className="mt-1 text-[11px] leading-snug text-slate-600">{m.purpose}</p>
        </div>
      </div>

      {/* Key Specs Pill Strip */}
      <div className="mb-2 flex flex-wrap gap-1">
        {m.specs.map((sp) => (
          <span
            key={sp}
            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
          >
            {sp}
          </span>
        ))}
      </div>

      {/* Live Status Callout */}
      <div
        className={`mb-2.5 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
          m.statusOk
            ? 'border-emerald-200 bg-emerald-50/75 text-emerald-900'
            : 'border-rose-200 bg-rose-50/85 text-rose-900'
        }`}
      >
        {m.statusOk ? (
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
        ) : (
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
        )}
        <span>{m.note}</span>
      </div>

      {/* Interactive Part Controls */}
      <div className="space-y-2.5">
        {partId === 'plug' && (
          <>
            <ToggleGroup
              label="Wall Cord Plug Action"
              value={state.wallAcOn ? 'on' : 'off'}
              onChange={(v) => onPatch({ wallAcOn: v === 'on' })}
              options={[
                { id: 'on', label: 'Plug Into Outlet' },
                { id: 'off', label: 'Unplug Cord' },
              ]}
            />
            <ToggleGroup
              label="Plug Pin Orientation"
              value={state.plugFlipped ? 'flipped' : 'normal'}
              onChange={(v) => onPatch({ plugFlipped: v === 'flipped' })}
              options={[
                { id: 'normal', label: 'Normal (L/N)' },
                { id: 'flipped', label: 'Flip 180° (L↔N Fault)', danger: true },
              ]}
            />
            <ToggleGroup
              label="Grid Voltage"
              value={String(state.gridVoltage)}
              onChange={(v) => onPatch({ gridVoltage: Number(v) })}
              options={[
                { id: '220', label: '220 V' },
                { id: '230', label: '230 V' },
                { id: '240', label: '240 V' },
              ]}
            />
          </>
        )}

        {partId === 'pg9' && (
          <ToggleGroup
            label="PG9 Gland State"
            value={state.pg9Present ? 'ok' : 'no'}
            onChange={(v) => onPatch({ pg9Present: v === 'ok' })}
            options={[
              { id: 'ok', label: 'Installed & Tightened' },
              { id: 'no', label: 'Removed (Unanchored)', danger: true },
            ]}
          />
        )}

        {partId === 'breaker' && (
          <>
            <ToggleGroup
              label="Switch Architecture"
              value={state.switchType}
              onChange={(v) => onPatch({ switchType: v as 'dpst' | 'spst' })}
              options={[
                { id: 'dpst', label: 'DPST 2-Pole (Safe)' },
                { id: 'spst', label: 'SPST 1-Pole (Risk)', danger: true },
              ]}
            />
            <ToggleGroup
              label="Rocker Contact"
              value={state.switchClosed ? 'closed' : 'open'}
              onChange={(v) => onPatch({ switchClosed: v === 'closed' })}
              options={[
                { id: 'closed', label: 'Closed (ON)' },
                { id: 'open', label: 'Open (OFF)' },
              ]}
            />
          </>
        )}

        {partId === 'f_main' && (
          <div className="space-y-2">
            <ToggleGroup
              label="F_MAIN_L (2 A)"
              value={state.fMainLIntact && !state.blownFMainL ? 'ok' : 'open'}
              onChange={(v) => onPatch({ fMainLIntact: v === 'ok', blownFMainL: v !== 'ok' })}
              options={[
                { id: 'ok', label: 'Intact' },
                { id: 'open', label: 'Blown / Removed', danger: true },
              ]}
            />
            <ToggleGroup
              label="F_MAIN_N (2 A)"
              value={state.fMainNIntact && !state.blownFMainN ? 'ok' : 'open'}
              onChange={(v) => onPatch({ fMainNIntact: v === 'ok', blownFMainN: v !== 'ok' })}
              options={[
                { id: 'ok', label: 'Intact' },
                { id: 'open', label: 'Blown / Removed', danger: true },
              ]}
            />
          </div>
        )}

        {partId === 'wago' && (
          <ToggleGroup
            label="L & N WAGO 221-413 Cages"
            value={state.wagoConnected ? 'ok' : 'open'}
            onChange={(v) => onPatch({ wagoConnected: v === 'ok' })}
            options={[
              { id: 'ok', label: 'Levers Clamped' },
              { id: 'open', label: 'Levers Open', danger: true },
            ]}
          />
        )}

        {partId === 'f_ac' && (
          <ToggleGroup
            label="F_AC (500 mA 250 V)"
            value={state.fAcIntact && !state.blownFAc ? 'ok' : 'open'}
            onChange={(v) => onPatch({ fAcIntact: v === 'ok', blownFAc: v !== 'ok' })}
            options={[
              { id: 'ok', label: 'Intact' },
              { id: 'open', label: 'Blown', danger: true },
            ]}
          />
        )}

        {partId === 'tx3w' && (
          <ToggleGroup
            label="Step-Down Reference Mode"
            value={state.txMode}
            onChange={(v) => onPatch({ txMode: v as SimFaultState['txMode'] })}
            options={[
              { id: '12vac', label: '12 V AC (3W Tx)' },
              { id: '9vac', label: '9 V AC (Safe)' },
              { id: 'missing', label: 'Unplugged', danger: true },
              { id: 'wrong_dc', label: '12 V DC Wall Wart', danger: true },
            ]}
          />
        )}

        {partId === 'avidus' && (
          <>
            <ToggleGroup
              label="12 V DC Output"
              value={state.avidusConnected ? 'on' : 'off'}
              onChange={(v) => onPatch({ avidusConnected: v === 'on' })}
              options={[
                { id: 'on', label: 'Plugged Into BB1' },
                { id: 'off', label: 'Unplugged' },
              ]}
            />
            <ToggleGroup
              label="Battery Charge State"
              value={state.avidusVoltage > 12 ? '12.6' : '11.4'}
              onChange={(v) => onPatch({ avidusVoltage: Number(v) })}
              options={[
                { id: '12.6', label: '12.6 V Charged' },
                { id: '11.4', label: '11.4 V Low' },
              ]}
            />
          </>
        )}

        {partId === 'f1_bb1' && (
          <ToggleGroup
            label="F1 (T1A 250 V Slow-Blow)"
            value={state.f1Intact && !state.blownF1 ? 'ok' : 'open'}
            onChange={(v) => onPatch({ f1Intact: v === 'ok', blownF1: v !== 'ok' })}
            options={[
              { id: 'ok', label: 'Intact (I²t 6.73)' },
              { id: 'open', label: 'Blown / Pulled', danger: true },
            ]}
          />
        )}

        {partId === 'r_lim' && (
          <ToggleGroup
            label="Install Resistor Value"
            value={state.rLimMode}
            onChange={(v) => onPatch({ rLimMode: v as SimFaultState['rLimMode'] })}
            options={[
              { id: '2r2', label: '2.2 Ω 0.5W (Spec)' },
              { id: '0r_short', label: '0 Ω Wire Short!', danger: true },
              { id: '2k2_wrong', label: '2.2 kΩ Wrong!', danger: true },
              { id: 'open', label: 'Removed (Open)', danger: true },
            ]}
          />
        )}

        {partId === 'tvs_bb1' && (
          <ToggleGroup
            label="TVS P6KE15A State"
            value={state.tvsMode}
            onChange={(v) => onPatch({ tvsMode: v as SimFaultState['tvsMode'] })}
            options={[
              { id: 'p6ke15a', label: 'Installed (Bidir)' },
              { id: 'missing', label: 'Removed', danger: true },
              { id: 'reversed', label: 'Shorted', danger: true },
            ]}
          />
        )}

        {partId === 'c1_bb1' && (
          <ToggleGroup
            label="470 µF Electrolytic State"
            value={state.cap1Mode}
            onChange={(v) => onPatch({ cap1Mode: v as SimFaultState['cap1Mode'] })}
            options={[
              { id: '470uf', label: 'Installed (25 V)' },
              { id: 'missing', label: 'Removed', danger: true },
              { id: 'reversed', label: 'Reversed +/-', danger: true },
            ]}
          />
        )}

        {partId === 'bb1_out' && (
          <ToggleGroup
            label="TB6 12 V Feed"
            value={state.bb1OutputConnected ? 'on' : 'off'}
            onChange={(v) => onPatch({ bb1OutputConnected: v === 'on' })}
            options={[
              { id: 'on', label: 'Connected to TB6' },
              { id: 'off', label: 'Unplugged' },
            ]}
          />
        )}

        {partId === 'ipem' && (state.burnedD17 || state.burnedAp63203) && (
          <button
            onClick={onRepair}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Replace Burned Silicon (D17 / AP63203)
          </button>
        )}

        {partId === 'cr2032' && (
          <ToggleGroup
            label="J6 Coin Cell"
            value={state.cr2032Installed ? 'in' : 'out'}
            onChange={(v) => onPatch({ cr2032Installed: v === 'in' })}
            options={[
              { id: 'in', label: 'Installed (3.0 V)' },
              { id: 'out', label: 'Removed' },
            ]}
          />
        )}

        {partId === 'jp4_bus' && (
          <ToggleGroup
            label="JP4 Bus Cable"
            value={state.jp4WireConnected ? 'on' : 'off'}
            onChange={(v) => onPatch({ jp4WireConnected: v === 'on' })}
            options={[
              { id: 'on', label: 'Seated to BB2' },
              { id: 'off', label: 'Unplugged' },
            ]}
          />
        )}

        {partId === 'oled' && (
          <>
            <ToggleGroup
              label="SH1106 Header Wiring"
              value={!state.oledInstalled ? 'out' : state.oledPinSwapped ? 'swap' : 'ok'}
              onChange={(v) =>
                onPatch(
                  v === 'out'
                    ? { oledInstalled: false, oledPinSwapped: false }
                    : v === 'swap'
                      ? { oledInstalled: true, oledPinSwapped: true }
                      : { oledInstalled: true, oledPinSwapped: false }
                )
              }
              options={[
                { id: 'ok', label: 'Normal (GND,VCC,SCL,SDA)' },
                { id: 'swap', label: 'Swap Pin 1/2 (Fried!)', danger: true },
                { id: 'out', label: 'Unplugged' },
              ]}
            />
            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                OLED Display Screen Page
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[1, 2, 3, 4].map((p) => (
                  <button
                    key={p}
                    onClick={() => onSetOledPage(p)}
                    className={`rounded border py-1 text-[11px] font-bold ${
                      oledPage === p
                        ? 'border-sky-600 bg-sky-50 text-sky-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Pg {p}
                  </button>
                ))}
              </div>
            </div>
            {state.burnedOled && (
              <button
                onClick={onRepair}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Replace Burned OLED Module
              </button>
            )}
          </>
        )}

        {partId === 'c4_bb2' && (
          <ToggleGroup
            label="C4 100 nF (104)"
            value={state.c4Present ? 'in' : 'out'}
            onChange={(v) => onPatch({ c4Present: v === 'in' })}
            options={[
              { id: 'in', label: 'Installed' },
              { id: 'out', label: 'Removed' },
            ]}
          />
        )}

        {partId === 'pcf_bb2' && (
          <ToggleGroup
            label="IC Part Variant"
            value={state.pcfVariant}
            onChange={(v) => onPatch({ pcfVariant: v as SimFaultState['pcfVariant'] })}
            options={[
              { id: 'pcf8574t_0x20', label: 'PCF8574T (0x20)' },
              { id: 'pcf8574at_0x3c', label: 'PCF8574AT (0x3C Clash!)', danger: true },
              { id: 'missing', label: 'Unplugged' },
            ]}
          />
        )}

        {partId === 'c5_bb2' && (
          <ToggleGroup
            label="C5 100 nF (104)"
            value={state.c5Present ? 'in' : 'out'}
            onChange={(v) => onPatch({ c5Present: v === 'in' })}
            options={[
              { id: 'in', label: 'Installed' },
              { id: 'out', label: 'Removed' },
            ]}
          />
        )}

        {partId === 'bb3_btns' && (
          <>
            <ToggleGroup
              label="R1–R3 10 kΩ Pull-Ups"
              value={state.rPullupsPresent ? 'in' : 'out'}
              onChange={(v) => onPatch({ rPullupsPresent: v === 'in' })}
              options={[
                { id: 'in', label: 'Installed' },
                { id: 'out', label: 'Removed (Floating!)', danger: true },
              ]}
            />
            <ToggleGroup
              label="C6–C8 100 nF (104) Debounce"
              value={state.cDebouncePresent ? 'in' : 'out'}
              onChange={(v) => onPatch({ cDebouncePresent: v === 'in' })}
              options={[
                { id: 'in', label: 'Installed' },
                { id: 'out', label: 'Removed (Chatter)', danger: true },
              ]}
            />
          </>
        )}

        {partId === 'trs_jacks' && (
          <>
            <ToggleGroup
              label="TRS Sleeve Panel Isolation"
              value={state.trsSleevesIsolated ? 'iso' : 'bare'}
              onChange={(v) => onPatch({ trsSleevesIsolated: v === 'iso' })}
              options={[
                { id: 'iso', label: 'Nylon Washers (Isolated)' },
                { id: 'bare', label: 'Bare Short (+367%)', danger: true },
              ]}
            />
            <ToggleGroup
              label="600 V CT Lead Heat-Shrink"
              value={state.sleeve600vPresent ? 'yes' : 'no'}
              onChange={(v) => onPatch({ sleeve600vPresent: v === 'yes' })}
              options={[
                { id: 'yes', label: '600V Sleeving OK' },
                { id: 'no', label: 'Missing', danger: true },
              ]}
            />
          </>
        )}

        {partId === 'ct_clamps' && (
          <>
            <ToggleGroup
              label="CT Sensor Variant"
              value={state.ctType}
              onChange={(v) => onPatch({ ctType: v as SimFaultState['ctType'] })}
              options={[
                { id: 'sct_50ma', label: 'SCT-013-000 (50mA)' },
                { id: 'sct_1v_wrong', label: 'SCT-013-030 (1V Wrong)', danger: true },
              ]}
            />
            <ToggleGroup
              label="Conductor Clamp Method"
              value={state.ctClampWiring}
              onChange={(v) => onPatch({ ctClampWiring: v as SimFaultState['ctClampWiring'] })}
              options={[
                { id: 'l_only', label: 'Line Only (Correct)' },
                { id: 'l_plus_n', label: 'Line + Neutral (0 W!)', danger: true },
                { id: 'reversed', label: 'Reversed Arrow (-W)', danger: true },
                { id: 'unplugged_live', label: 'Unplugged TRS', danger: true },
              ]}
            />
            <ToggleGroup
              label="Phase Delay Calibration"
              value={state.phiCalibrated ? 'cal' : 'uncal'}
              onChange={(v) => onPatch({ phiCalibrated: v === 'cal' })}
              options={[
                { id: 'cal', label: 'Phi Calibrated' },
                { id: 'uncal', label: 'Uncalibrated (2.5° Lag)' },
              ]}
            />
          </>
        )}

        {partId === 'loads' && (
          <ToggleGroup
            label="Connected Stage 3 Appliances"
            value={state.loadPreset}
            onChange={(v) => onPatch({ loadPreset: v as SimFaultState['loadPreset'] })}
            options={[
              { id: 'idle', label: 'Idle (Both Breakers Off)' },
              { id: 'fan', label: 'CB1 Fan (65 W)' },
              { id: 'kettle', label: 'CB2 Kettle (1250 W)' },
              { id: 'both', label: 'CB1 + CB2 (1315 W)' },
            ]}
          />
        )}
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2">
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
          <Zap className="h-3 w-3 text-amber-500" /> Click blank background or Esc to exit focus
        </span>
        {m.basisId && (
          <button
            onClick={() => onShowBasis(m.basisId!)}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <BookOpen className="h-3 w-3 text-sky-600" /> Basis
          </button>
        )}
      </div>
    </div>
  );
};
