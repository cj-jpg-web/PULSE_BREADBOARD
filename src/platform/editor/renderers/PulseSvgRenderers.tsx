import React from 'react';
import type { ComponentDefinition, PlacedComponentV1 } from '../../schema/types';
import type { ComponentOperatingStateData } from '../../sim/protocol';
import { PITCH_PX } from '../geometry';
import { PULSE_HARDWARE_IMAGES } from '../../pulse/pulseAssets';
import type { PulsePeripheralTelemetry } from '../../pulse/pulseTelemetryTypes';

interface PulseSvgRendererProps {
  instance: PlacedComponentV1;
  definition: ComponentDefinition;
  selected: boolean;
  operatingState?: ComponentOperatingStateData;
  allOperatingStates?: Record<string, ComponentOperatingStateData>;
  terminalVoltages?: Record<string, number> | null;
  pulseTelemetry?: PulsePeripheralTelemetry | null;
}

export const PulseSvgRenderer: React.FC<PulseSvgRendererProps> = ({
  instance,
  definition,
  selected,
  operatingState,
  allOperatingStates,
  terminalVoltages,
  pulseTelemetry,
}) => {
  const p = instance.parameters;
  const rid = definition.visual.rendererId;
  const strokeMain = selected ? '#0284c7' : '#334155';

  switch (rid) {
    case 'pulse_wall_outlet': {
      const plugged = Boolean(p.wallAcOn ?? true);
      const flipped = Boolean(p.plugFlipped ?? false);
      const vrms = Number(p.gridVoltageVrms ?? 230);
      const freq = Number(p.freqHz ?? 60);
      const lineC = flipped ? '#2563eb' : '#dc2626';
      const neutC = flipped ? '#dc2626' : '#2563eb';
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={144}
            height={126}
            rx={10}
            fill="#f8fafc"
            stroke={selected ? '#0284c7' : plugged ? '#94a3b8' : '#ef4444'}
            strokeWidth={selected ? 2.6 : 1.6}
          />
          <text x={72} y={16} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
            PH {vrms}V {freq}Hz
          </text>
          <rect x={16} y={24} width={60} height={82} rx={8} fill="#ffffff" stroke="#cbd5e1" strokeWidth={1.3} />
          <rect x={30} y={36} width={7} height={14} rx={1.5} fill="#0f172a" />
          <rect x={54} y={36} width={7} height={14} rx={1.5} fill="#0f172a" />
          <rect x={30} y={76} width={7} height={14} rx={1.5} fill="#0f172a" />
          <rect x={54} y={76} width={7} height={14} rx={1.5} fill="#0f172a" />
          <g transform={`translate(${plugged ? 52 : 76}, 30)`}>
            <rect x={0} y={4} width={54} height={58} rx={6} fill="#334155" stroke="#0f172a" strokeWidth={1.2} />
            <text x={27} y={28} textAnchor="middle" fill="#f8fafc" fontSize="8" fontWeight="700">
              {flipped ? 'FLIPPED' : 'NEMA-A'}
            </text>
            <text x={27} y={44} textAnchor="middle" fill={flipped ? '#fca5a5' : '#93c5fd'} fontSize="8" fontWeight="800">
              {flipped ? 'N ↔ L' : 'L | N'}
            </text>
          </g>
          <line x1={106} y1={36} x2={144} y2={36} stroke={lineC} strokeWidth={3.5} />
          <line x1={106} y1={90} x2={144} y2={90} stroke={neutC} strokeWidth={3.5} />
          <text x={72} y={118} textAnchor="middle" fill={plugged ? '#15803d' : '#dc2626'} fontSize="8" fontWeight="800">
            {plugged ? (flipped ? 'PLUGGED (L↔N FLIPPED!)' : 'LIVE (Click Plug/Unplug)') : 'UNPLUGGED (0 V)'}
          </text>
        </g>
      );
    }

    case 'pulse_pg9_gland': {
      const ok = Boolean(p.pg9Present ?? true);
      return (
        <g>
          <line x1={18} y1={-16} x2={18} y2={110} stroke="#94a3b8" strokeWidth={1.6} strokeDasharray="5 4" />
          <line x1={0} y1={18} x2={36} y2={18} stroke="#dc2626" strokeWidth={3.2} />
          <line x1={0} y1={72} x2={36} y2={72} stroke="#2563eb" strokeWidth={3.2} />
          <rect
            x={3}
            y={8}
            width={30}
            height={74}
            rx={6}
            fill={ok ? '#cbd5e1' : '#fee2e2'}
            stroke={selected ? '#0284c7' : ok ? '#475569' : '#ef4444'}
            strokeWidth={selected ? 2.5 : 1.5}
          />
          <rect x={8} y={16} width={20} height={58} rx={3} fill={ok ? '#94a3b8' : '#fecaca'} />
          <text x={18} y={102} textAnchor="middle" fill={ok ? '#334155' : '#dc2626'} fontSize="8" fontWeight="800">
            {ok ? 'PG9 GLAND' : 'NO PG9!'}
          </text>
        </g>
      );
    }

    case 'pulse_main_switch': {
      const swType = String(p.switchType ?? 'dpst');
      const closed = Boolean(p.closed ?? true);
      const nOutV = terminalVoltages?.[`${instance.instanceId}:n_out`] ?? 0;
      const lOutV = terminalVoltages?.[`${instance.instanceId}:l_out`] ?? 0;
      const hazard = !closed && Math.max(Math.abs(nOutV), Math.abs(lOutV)) > 50;
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={90}
            height={108}
            rx={8}
            fill="#ffffff"
            stroke={selected ? '#0284c7' : hazard ? '#dc2626' : '#cbd5e1'}
            strokeWidth={selected || hazard ? 2.5 : 1.5}
          />
          <text x={45} y={13} textAnchor="middle" fill="#0f172a" fontSize="9" fontWeight="800">
            {swType === 'dpst' ? 'DPST 2-POLE' : 'SPST 1-POLE'}
          </text>
          {swType === 'spst' ? (
            <line x1={0} y1={18} x2={90} y2={18} stroke="#dc2626" strokeWidth={3} />
          ) : (
            <line x1={0} y1={18} x2={90} y2={closed ? 18 : 6} stroke="#0f172a" strokeWidth={3} strokeLinecap="round" />
          )}
          <line x1={0} y1={72} x2={90} y2={closed ? 72 : 58} stroke="#0f172a" strokeWidth={3} strokeLinecap="round" />
          {swType === 'dpst' && (
            <line x1={45} y1={closed ? 18 : 12} x2={45} y2={closed ? 72 : 65} stroke="#94a3b8" strokeDasharray="3 2" strokeWidth={1.5} />
          )}
          <text x={45} y={96} textAnchor="middle" fill={closed ? '#15803d' : hazard ? '#dc2626' : '#64748b'} fontSize="8" fontWeight="800">
            {closed ? 'CLOSED (ON)' : hazard ? '230V HAZARD!' : 'OPEN (SAFE)'}
          </text>
        </g>
      );
    }

    case 'pulse_fuse_hv':
    case 'pulse_fuse_bb1': {
      const isBb1 = rid === 'pulse_fuse_bb1';
      const w = isBb1 ? 5 * PITCH_PX : 3 * PITCH_PX;
      const cy = isBb1 ? 0 : 18;
      const op = operatingState?.kind === 'fuse' ? operatingState : null;
      const blown = Boolean(p.blown) || !Boolean(p.intact ?? true) || Boolean(op?.blown);
      const labelText = isBb1 ? 'F1 T1A' : String(p.labelText ?? 'FUSE');
      return (
        <g data-fuse-blown={blown ? 'true' : 'false'}>
          <line x1={0} y1={cy} x2={w} y2={cy} stroke="#475569" strokeWidth={2.5} />
          <rect
            x={10}
            y={cy - 10}
            width={w - 20}
            height={20}
            rx={5}
            fill={blown ? '#fee2e2' : '#f8fafc'}
            stroke={selected ? '#0284c7' : blown ? '#dc2626' : '#475569'}
            strokeWidth={selected ? 2.4 : 1.5}
          />
          <rect x={10} y={cy - 10} width={7} height={20} rx={2} fill="#cbd5e1" />
          <rect x={w - 17} y={cy - 10} width={7} height={20} rx={2} fill="#cbd5e1" />
          {!blown ? (
            <line x1={17} y1={cy} x2={w - 17} y2={cy} stroke="#334155" strokeWidth={1.6} />
          ) : (
            <path d={`M 18 ${cy} L 26 ${cy - 5} M ${w - 26} ${cy + 5} L ${w - 18} ${cy}`} stroke="#dc2626" strokeWidth={2} />
          )}
          <text x={w / 2} y={cy - 14} textAnchor="middle" fill={blown ? '#dc2626' : '#0f172a'} fontSize="8" fontWeight="800">
            {labelText}{blown ? ' OPEN' : ''}
          </text>
        </g>
      );
    }

    case 'pulse_wago_221_413': {
      const pole = String(p.pole ?? 'line');
      const conn = Boolean(p.connected ?? true);
      const isLine = pole === 'line';
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={90}
            height={54}
            rx={7}
            fill="#ffffff"
            stroke={selected ? '#0284c7' : conn ? (isLine ? '#ea580c' : '#2563eb') : '#dc2626'}
            strokeWidth={selected ? 2.4 : 1.6}
          />
          <rect x={10} y={6} width={70} height={14} rx={3} fill={conn ? (isLine ? '#fb923c' : '#60a5fa') : '#fecaca'} />
          <text x={45} y={16} textAnchor="middle" fill={isLine ? '#7c2d12' : '#1e3a8a'} fontSize="8" fontWeight="800">
            {isLine ? 'WAGO L (3-WAY)' : 'WAGO N (3-WAY)'}
          </text>
          <text x={45} y={38} textAnchor="middle" fill="#334155" fontSize="8" fontFamily="ui-monospace, monospace">
            {conn ? '221-413 CLOSED' : 'LEVERS OPEN'}
          </text>
        </g>
      );
    }

    case 'pulse_tx_3w_ei': {
      const mode = String(p.txMode ?? '12vac');
      const vSec = operatingState?.kind === 'transformer' ? operatingState.v_sec_v : 0;
      const vPri = operatingState?.kind === 'transformer' ? operatingState.v_pri_v : 0;
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={126}
            height={108}
            rx={10}
            fill="#ffffff"
            stroke={selected ? '#0284c7' : mode === 'wrong_dc' || mode === 'missing' ? '#dc2626' : '#94a3b8'}
            strokeWidth={selected ? 2.5 : 1.5}
          />
          <text x={63} y={14} textAnchor="middle" fill="#0f172a" fontSize="9" fontWeight="800">
            {mode === 'wrong_dc' ? 'WRONG DC ADAPTER' : mode === 'missing' ? 'TX MISSING' : `3W EI ${mode.toUpperCase()}`}
          </text>
          <image href={PULSE_HARDWARE_IMAGES.tx3w} x={18} y={18} width={90} height={68} preserveAspectRatio="xMidYMid meet" />
          <text x={63} y={98} textAnchor="middle" fill="#475569" fontSize="7.5" fontFamily="ui-monospace, monospace">
            {mode === 'wrong_dc' ? '12VDC (0 Hz!)' : `Pri:${Math.abs(vPri).toFixed(0)}V → Sec:${Math.abs(vSec).toFixed(1)}V`}
          </text>
        </g>
      );
    }

    case 'pulse_internal_outlet': {
      return (
        <g>
          <rect x={0} y={0} width={126} height={72} rx={8} fill="#ffffff" stroke={strokeMain} strokeWidth={selected ? 2.4 : 1.4} />
          <text x={63} y={18} textAnchor="middle" fill="#0f172a" fontSize="8.5" fontWeight="800">
            INTERNAL 230V OUTLET
          </text>
          <rect x={38} y={26} width={16} height={24} rx={3} fill="#e2e8f0" stroke="#94a3b8" />
          <rect x={72} y={26} width={16} height={24} rx={3} fill="#e2e8f0" stroke="#94a3b8" />
          <text x={63} y={63} textAnchor="middle" fill="#475569" fontSize="8" fontFamily="ui-monospace, monospace">
            Feeds AVIDUS AC Input
          </text>
        </g>
      );
    }

    case 'pulse_avidus_ups': {
      const conn = Boolean(p.connected ?? true);
      const vv = Number(p.voltageV ?? 12.6);
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={198}
            height={108}
            rx={10}
            fill="#ffffff"
            stroke={selected ? '#0284c7' : !conn ? '#ef4444' : vv > 20 ? '#d97706' : '#16a34a'}
            strokeWidth={selected ? 2.5 : 1.6}
          />
          <image href={PULSE_HARDWARE_IMAGES.avidus} x={8} y={8} width={100} height={92} preserveAspectRatio="xMidYMid meet" />
          <text x={150} y={22} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
            AVIDUS 12V UPS
          </text>
          <text x={150} y={42} textAnchor="middle" fill={vv > 20 ? '#dc2626' : conn ? '#15803d' : '#64748b'} fontSize="11" fontWeight="800" fontFamily="ui-monospace, monospace">
            {conn ? `${vv.toFixed(1)} V DC` : 'DISCONNECTED'}
          </text>
          <text x={150} y={60} textAnchor="middle" fill="#475569" fontSize="7.5" fontFamily="ui-monospace, monospace">
            3×18650 • {Number(p.internalResistanceOhms ?? 0.25).toFixed(2)}Ω ESR
          </text>
          <text x={190} y={40} textAnchor="end" fill="#dc2626" fontSize="8" fontWeight="800">+12V</text>
          <text x={190} y={76} textAnchor="end" fill="#1e293b" fontSize="8" fontWeight="800">GND</text>
        </g>
      );
    }

    case 'pulse_r_lim': {
      const mode = String(p.rLimMode ?? '2r2');
      const w = 5 * PITCH_PX;
      return (
        <g>
          <line x1={0} y1={0} x2={w} y2={0} stroke="#475569" strokeWidth={2.5} />
          {mode === '2r2' || mode === '2k2_wrong' ? (
            <g>
              <rect
                x={14}
                y={-9}
                width={w - 28}
                height={18}
                rx={6}
                fill={mode === '2r2' ? '#fde68a' : '#93c5fd'}
                stroke={selected ? '#0284c7' : '#92400e'}
                strokeWidth={selected ? 2.4 : 1.3}
              />
              <rect x={24} y={-9} width={5} height={18} fill="#dc2626" />
              <rect x={34} y={-9} width={5} height={18} fill="#dc2626" />
              <rect x={44} y={-9} width={5} height={18} fill={mode === '2r2' ? '#b45309' : '#dc2626'} />
              <rect x={56} y={-9} width={4} height={18} fill="#ca8a04" />
            </g>
          ) : mode === '0r_short' ? (
            <line x1={0} y1={0} x2={w} y2={0} stroke="#dc2626" strokeWidth={4} />
          ) : (
            <rect x={14} y={-9} width={w - 28} height={18} rx={5} fill="#fee2e2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
          <text x={w / 2} y={-14} textAnchor="middle" fill={mode === '2r2' ? '#0f172a' : '#dc2626'} fontSize="8" fontWeight="800">
            {mode === '2r2' ? 'R_lim 2.2Ω' : mode === '0r_short' ? '0Ω SHORT!' : mode === '2k2_wrong' ? '2.2kΩ!' : 'OPEN'}
          </text>
        </g>
      );
    }

    case 'pulse_tvs_p6ke15a': {
      const mode = String(p.tvsMode ?? 'p6ke15a');
      const clamping = operatingState?.kind === 'tvs_diode' && operatingState.clamping;
      return (
        <g data-tvs-clamping={clamping ? 'true' : 'false'}>
          <line x1={0} y1={0} x2={0} y2={54} stroke="#475569" strokeWidth={2.4} />
          {mode !== 'missing' ? (
            <g>
              <rect
                x={-9}
                y={10}
                width={18}
                height={34}
                rx={4}
                fill={mode === 'reversed' ? '#991b1b' : clamping ? '#b45309' : '#1e293b'}
                stroke={selected ? '#0284c7' : clamping ? '#facc15' : '#0f172a'}
                strokeWidth={selected || clamping ? 2.4 : 1.2}
              />
              {mode === 'p6ke15a' && <rect x={-9} y={14} width={18} height={4} fill="#e2e8f0" />}
            </g>
          ) : (
            <rect x={-9} y={10} width={18} height={34} rx={4} fill="#fef2f2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
          <text x={13} y={29} fill={mode === 'p6ke15a' ? '#0f172a' : '#dc2626'} fontSize="8" fontWeight="800">
            {mode === 'p6ke15a' ? (clamping ? 'TVS CLAMP!' : 'P6KE15A') : mode === 'missing' ? 'NO TVS!' : 'REVERSED!'}
          </text>
        </g>
      );
    }

    case 'pulse_cap_c1': {
      const mode = String(p.cap1Mode ?? '470uf');
      const vCap = operatingState?.kind === 'capacitor' ? operatingState.voltage_v : 0;
      return (
        <g data-cap-voltage={vCap.toFixed(3)}>
          <line x1={0} y1={0} x2={6} y2={-12} stroke="#475569" strokeWidth={2.2} />
          <line x1={36} y1={0} x2={30} y2={-12} stroke="#475569" strokeWidth={2.2} />
          {mode !== 'missing' ? (
            <g>
              <circle
                cx={18}
                cy={-18}
                r={18}
                fill={mode === 'reversed' ? '#991b1b' : '#1e3a8a'}
                stroke={selected ? '#0284c7' : '#0f172a'}
                strokeWidth={selected ? 2.4 : 1.4}
              />
              <path d="M 27 -33 A 18 18 0 0 1 27 -3 Z" fill="#e2e8f0" />
              <text x={16} y={-15} textAnchor="middle" fill="#ffffff" fontSize="7.5" fontWeight="800">
                470µF
              </text>
            </g>
          ) : (
            <circle cx={18} cy={-18} r={17} fill="#fef2f2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
          <text x={18} y={16} textAnchor="middle" fill={mode === '470uf' ? '#0f172a' : '#dc2626'} fontSize="7.5" fontWeight="800">
            {mode === '470uf' ? `C1 ${vCap.toFixed(1)}V` : mode === 'missing' ? 'C1 OPEN' : 'C1 REV!'}
          </text>
        </g>
      );
    }

    case 'pulse_ipem_plus': {
      const w = 28 * PITCH_PX;
      const h = 21 * PITCH_PX;
      const cr2032 = Boolean(p.cr2032Installed ?? true);
      const d17State = allOperatingStates?.['__ipem_d17'] ?? allOperatingStates?.['ipem::__ipem_d17'];
      const buckState = allOperatingStates?.['__ipem_buck'] ?? allOperatingStates?.['ipem::__ipem_buck'];
      const burnedD17 =
        Boolean(p.burnedD17) ||
        (d17State?.kind === 'diode' && Boolean(d17State.failed_open));
      const burnedBuck =
        Boolean(p.burnedAp63203) ||
        (buckState?.kind === 'buck_regulator' && Boolean(buckState.destroyed));

      const v12 = terminalVoltages?.[`${instance.instanceId}:DC+`] ?? 0;
      const v33 = terminalVoltages?.[`${instance.instanceId}:JP4_3V3`] ?? 0;
      const online = v33 >= 3.0 && !burnedD17 && !burnedBuck;

      return (
        <g data-ipem-online={online ? 'true' : 'false'}>
          <rect
            x={-4}
            y={-4}
            width={w + 8}
            height={h + 8}
            rx={12}
            fill="rgba(15,23,42,0.06)"
            stroke={selected ? '#0284c7' : burnedD17 || burnedBuck ? '#dc2626' : '#64748b'}
            strokeWidth={selected ? 3 : 1.5}
          />
          <image href={PULSE_HARDWARE_IMAGES.ipemPcb} x={0} y={0} width={w} height={h} preserveAspectRatio="xMidYMid meet" />

          {/* Status LED */}
          <circle cx={68} cy={104} r={6} fill={online ? '#22c55e' : '#475569'} />

          {/* Pin Group Labels */}
          <text x={8} y={248} fill="#fef08a" fontSize="7.5" fontWeight="800" fontFamily="ui-monospace, monospace">AC1</text>
          <text x={8} y={284} fill="#fef08a" fontSize="7.5" fontWeight="800" fontFamily="ui-monospace, monospace">AC2</text>
          <text x={8} y={320} fill="#fef08a" fontSize="7.5" fontWeight="800" fontFamily="ui-monospace, monospace">DC+</text>
          <text x={8} y={356} fill="#fef08a" fontSize="7.5" fontWeight="800" fontFamily="ui-monospace, monospace">GND</text>
          <rect x={44} y={148} width={38} height={82} rx={4} fill="rgba(15,23,42,0.75)" />
          <text x={63} y={165} fill="#c084fc" fontSize="7" fontWeight="800">SDA</text>
          <text x={63} y={183} fill="#38bdf8" fontSize="7" fontWeight="800">SCL</text>
          <text x={63} y={201} fill="#f87171" fontSize="7" fontWeight="800">3V3</text>
          <text x={63} y={219} fill="#cbd5e1" fontSize="7" fontWeight="800">GND</text>

          {/* CR2032 J6 Coin Holder */}
          <g transform="translate(335, 22)">
            <circle cx={24} cy={24} r={22} fill="#0f172a" stroke={cr2032 ? '#94a3b8' : '#f59e0b'} strokeWidth={1.6} />
            {cr2032 ? (
              <g>
                <circle cx={24} cy={24} r={17} fill="#e2e8f0" stroke="#94a3b8" />
                <text x={24} y={27} textAnchor="middle" fill="#1e293b" fontSize="7" fontWeight="800">CR2032+</text>
              </g>
            ) : (
              <text x={24} y={27} textAnchor="middle" fill="#fbbf24" fontSize="7" fontWeight="800">NO BATT</text>
            )}
          </g>

          {/* Scorch Fault Overlays */}
          {burnedD17 && (
            <g>
              <circle cx={84} cy={320} r={22} fill="rgba(220,38,38,0.5)" stroke="#fecaca" strokeWidth={2} />
              <rect x={16} y={h - 38} width={140} height={22} rx={5} fill="#dc2626" />
              <text x={86} y={h - 23} textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="800">D17 BURNED OPEN</text>
            </g>
          )}
          {burnedBuck && (
            <g>
              <circle cx={140} cy={320} r={24} fill="rgba(220,38,38,0.5)" stroke="#fecaca" strokeWidth={2} />
              <rect x={164} y={h - 38} width={154} height={22} rx={5} fill="#dc2626" />
              <text x={241} y={h - 23} textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="800">AP63203 DESTROYED</text>
            </g>
          )}

          {/* Live Telemetry Banner */}
          <rect x={16} y={h + 10} width={w - 32} height={22} rx={5} fill="#ffffff" stroke="#cbd5e1" />
          <text x={w / 2} y={h + 24.5} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="700" fontFamily="ui-monospace, monospace">
            DC+: {v12.toFixed(2)}V • 3V3: {v33.toFixed(2)}V • ESP32-C5: {online ? 'ONLINE' : 'OFFLINE'}
          </text>
        </g>
      );
    }

    case 'pulse_sh1106_oled': {
      const installed = Boolean(p.installed ?? true);
      const swapped = Boolean(p.pinSwapped ?? false);
      const burned = Boolean(p.burnedOled) || Boolean(pulseTelemetry?.oled.burned);
      const powered = Boolean(pulseTelemetry?.oled.powered);
      const lines = pulseTelemetry?.oled.lines ?? [
        'PULSE v4 • IPEM Plus',
        'Press RUN to power',
        '3.3V SH1106 (0x3C)',
        'PCF8574T (0x20)',
      ];
      return (
        <g data-oled-powered={powered ? 'true' : 'false'}>
          {[0, 1, 2, 3].map((idx) => (
            <rect key={idx} x={idx * 18 - 2.2} y={-2} width={4.4} height={11} rx={1} fill={installed ? '#ca8a04' : '#e2e8f0'} />
          ))}
          {installed && swapped && (
            <path d="M 0 0 L 18 12 M 18 0 L 0 12" stroke="#dc2626" strokeWidth={2.4} />
          )}
          {installed ? (
            <g transform="translate(-8, 10)">
              <rect
                x={0}
                y={0}
                width={136}
                height={102}
                rx={6}
                fill="#1d4ed8"
                stroke={selected ? '#0284c7' : burned ? '#dc2626' : '#1e3a8a'}
                strokeWidth={selected || burned ? 2.5 : 1.5}
              />
              <text x={68} y={12} textAnchor="middle" fill="#e0f2fe" fontSize="8" fontWeight="700">
                1.3&quot; SH1106 0x3C
              </text>
              <rect x={7} y={16} width={122} height={78} rx={3} fill={burned ? '#450a0a' : powered ? '#0f172a' : '#1e293b'} />
              {lines.slice(0, 4).map((ln, idx) => (
                <text
                  key={idx}
                  x={13}
                  y={33 + idx * 17}
                  fill={burned ? '#fca5a5' : powered ? '#38bdf8' : '#64748b'}
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="ui-monospace, monospace"
                >
                  {ln}
                </text>
              ))}
            </g>
          ) : (
            <rect x={-4} y={10} width={128} height={96} rx={6} fill="#fef2f2" stroke="#dc2626" strokeDasharray="4 3" />
          )}
        </g>
      );
    }

    case 'pulse_pcf8574': {
      const variant = String(p.variant ?? 'pcf8574t_0x20');
      const w = 7 * PITCH_PX + 12;
      return (
        <g>
          {Array.from({ length: 8 }, (_, idx) => (
            <g key={idx}>
              <rect x={idx * PITCH_PX - 2} y={-2} width={4} height={9} fill="#94a3b8" />
              <rect x={idx * PITCH_PX - 2} y={3 * PITCH_PX - 7} width={4} height={9} fill="#94a3b8" />
            </g>
          ))}
          {variant !== 'missing' ? (
            <g>
              <rect
                x={-6}
                y={10}
                width={w}
                height={34}
                rx={3}
                fill={variant === 'pcf8574at_0x3c' ? '#7f1d1d' : '#1e293b'}
                stroke={selected ? '#0284c7' : '#0f172a'}
                strokeWidth={selected ? 2.5 : 1.2}
              />
              <text x={3.5 * PITCH_PX} y={30} textAnchor="middle" fill="#f8fafc" fontSize="8.5" fontWeight="700" fontFamily="ui-monospace, monospace">
                {variant === 'pcf8574t_0x20' ? 'PCF8574T (0x20)' : 'PCF8574AT (0x3C!)'}
              </text>
            </g>
          ) : (
            <rect x={-6} y={10} width={w} height={34} rx={3} fill="#fef2f2" stroke="#dc2626" strokeDasharray="3 2" />
          )}
        </g>
      );
    }

    case 'pulse_cap_104': {
      const present = Boolean(p.present ?? true);
      const lbl = String(p.roleLabel ?? '104');
      return (
        <g>
          <line x1={0} y1={0} x2={PITCH_PX} y2={0} stroke="#475569" strokeWidth={2.2} />
          <ellipse
            cx={PITCH_PX / 2}
            cy={-6}
            rx={9}
            ry={7}
            fill={present ? '#eab308' : '#fef2f2'}
            stroke={selected ? '#0284c7' : present ? '#a16207' : '#dc2626'}
            strokeDasharray={present ? undefined : '2 2'}
            strokeWidth={selected ? 2.2 : 1.2}
          />
          <text x={PITCH_PX / 2} y={-16} textAnchor="middle" fill={present ? '#475569' : '#dc2626'} fontSize="7" fontWeight="700">
            {lbl}
          </text>
        </g>
      );
    }

    case 'pulse_tactile_btn': {
      const pressed = Boolean(p.pressed ?? false);
      const role = String(p.buttonRole ?? 'up');
      const color = role === 'up' ? '#059669' : role === 'select' ? '#ea580c' : '#4f46e5';
      const lbl = role === 'up' ? 'UP (P0)' : role === 'select' ? 'SEL (P1)' : 'DOWN (P2)';
      const w = 2 * PITCH_PX;
      const h = 3 * PITCH_PX;
      return (
        <g>
          <rect
            x={-4}
            y={-3}
            width={w + 8}
            height={h + 6}
            rx={5}
            fill="#e2e8f0"
            stroke={selected ? '#0284c7' : '#475569'}
            strokeWidth={selected ? 2.4 : 1.5}
          />
          <circle cx={w / 2} cy={h / 2} r={pressed ? 10 : 12} fill={color} stroke="#ffffff" strokeWidth={1.6} />
          <text x={w / 2} y={h + 15} textAnchor="middle" fill="#0f172a" fontSize="8" fontWeight="800">
            {lbl}
          </text>
        </g>
      );
    }

    case 'pulse_utility_feeder': {
      const live = Boolean(p.energized ?? true);
      const v = Number(p.gridVoltageVrms ?? 230);
      return (
        <g>
          <rect x={0} y={0} width={72} height={270} rx={8} fill="#f8fafc" stroke={selected ? '#0284c7' : '#94a3b8'} strokeWidth={selected ? 2.4 : 1.5} />
          <text x={36} y={18} textAnchor="middle" fill="#0f172a" fontSize="8.5" fontWeight="800">UTILITY</text>
          <text x={36} y={30} textAnchor="middle" fill={live ? '#15803d' : '#dc2626'} fontSize="8" fontWeight="700" fontFamily="ui-monospace, monospace">
            {live ? `${v}V IN` : 'OFF'}
          </text>
          <text x={36} y={48} textAnchor="middle" fill="#dc2626" fontSize="8" fontWeight="800">L (HOT)</text>
          <text x={36} y={238} textAnchor="middle" fill="#2563eb" fontSize="8" fontWeight="800">N (BAR)</text>
        </g>
      );
    }

    case 'pulse_mcb_breaker': {
      const closed = Boolean(p.closed ?? true);
      const rating = Number(p.ratingA ?? 10);
      return (
        <g>
          <rect x={0} y={0} width={72} height={54} rx={6} fill="#ffffff" stroke={selected ? '#0284c7' : '#cbd5e1'} strokeWidth={selected ? 2.4 : 1.5} />
          <text x={36} y={17} textAnchor="middle" fill="#0f172a" fontSize="9" fontWeight="800">
            {instance.label ?? `MCB ${rating}A`}
          </text>
          <rect x={16} y={24} width={40} height={18} rx={3} fill={closed ? '#16a34a' : '#94a3b8'} />
          <text x={36} y={36} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="800">
            {closed ? 'ON' : 'OFF'}
          </text>
        </g>
      );
    }

    case 'pulse_trs_bank': {
      const isolated = Boolean(p.sleevesIsolated ?? true);
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={144}
            height={270}
            rx={10}
            fill="#ffffff"
            stroke={selected ? '#0284c7' : !isolated ? '#dc2626' : '#cbd5e1'}
            strokeWidth={selected || !isolated ? 2.5 : 1.5}
          />
          <text x={72} y={18} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
            3.5mm TRS JACKS
          </text>
          {!isolated && <line x1={72} y1={42} x2={72} y2={228} stroke="#dc2626" strokeWidth={5} opacity={0.8} />}
          {[
            { y: 45, lbl: 'CH1 • CT1 MAIN' },
            { y: 135, lbl: 'CH2 • CT2 CB1' },
            { y: 225, lbl: 'CH3 • CT3 CB2' },
          ].map((jk, i) => (
            <g key={i}>
              <rect x={16} y={jk.y - 14} width={112} height={28} rx={5} fill="#f8fafc" stroke={isolated ? '#94a3b8' : '#dc2626'} />
              <circle cx={72} cy={jk.y} r={8} fill="#e2e8f0" stroke={isolated ? '#334155' : '#dc2626'} strokeWidth={2} />
              <circle cx={72} cy={jk.y} r={3} fill="#0f172a" />
              <text x={72} y={jk.y + 24} textAnchor="middle" fill="#475569" fontSize="8" fontWeight="700" fontFamily="ui-monospace, monospace">
                {jk.lbl}
              </text>
            </g>
          ))}
          {!isolated && (
            <text x={72} y={262} textAnchor="middle" fill="#dc2626" fontSize="8" fontWeight="800">
              SLEEVES SHORTED!
            </text>
          )}
        </g>
      );
    }

    case 'pulse_ct_clamp': {
      const ctType = String(p.ctType ?? 'sct_013_000');
      const wiring = String(p.clampWiring ?? 'l_only');
      const lbl = String(p.channelLabel ?? instance.label ?? 'CT');
      const chKey = lbl.includes('CT1') ? 'ct1' : lbl.includes('CT2') ? 'ct2' : 'ct3';
      const watts = pulseTelemetry?.atm90[chKey]?.watts ?? 0;
      return (
        <g>
          <rect
            x={14}
            y={12}
            width={44}
            height={58}
            rx={6}
            fill={ctType === 'sct_1v_wrong' ? '#d97706' : '#0284c7'}
            stroke={selected ? '#0f172a' : '#0369a1'}
            strokeWidth={selected ? 2.5 : 1.5}
          />
          <rect x={24} y={28} width={24} height={22} rx={3} fill="#ffffff" stroke="#0f172a" />
          <line x1={0} y1={36} x2={72} y2={36} stroke="#dc2626" strokeWidth={4} />
          {wiring === 'l_plus_n' && <line x1={0} y1={44} x2={72} y2={44} stroke="#2563eb" strokeWidth={3} />}
          <text x={36} y={23} textAnchor="middle" fill="#ffffff" fontSize="7" fontWeight="800">
            {wiring === 'reversed' ? '←L K' : wiring === 'unplugged_live' ? 'OPEN!' : 'K → L'}
          </text>
          <text x={36} y={8} textAnchor="middle" fill="#0f172a" fontSize="8" fontWeight="800">{lbl}</text>
          <rect x={2} y={73} width={68} height={17} rx={4} fill="#ffffff" stroke="#cbd5e1" />
          <text x={36} y={84.5} textAnchor="middle" fill="#0f172a" fontSize="8.5" fontWeight="700" fontFamily="ui-monospace, monospace">
            {watts.toFixed(0)} W
          </text>
        </g>
      );
    }

    case 'pulse_appliance_fan': {
      const enabled = Boolean(p.enabled ?? true);
      const fanW = pulseTelemetry?.atm90.ct2.watts ?? 0;
      const spinning = enabled && Math.abs(fanW) > 5;
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={252}
            height={90}
            rx={10}
            fill={spinning ? '#f0fdf4' : '#ffffff'}
            stroke={selected ? '#0284c7' : spinning ? '#16a34a' : '#cbd5e1'}
            strokeWidth={selected ? 2.5 : 1.6}
          />
          <g transform="translate(46, 45)">
            <circle cx={0} cy={0} r={26} fill="#f8fafc" stroke={spinning ? '#16a34a' : '#94a3b8'} strokeWidth={1.6} />
            <g>
              {spinning && <animateTransform attributeName="transform" type="rotate" from="0 0 0" to="360 0 0" dur="0.55s" repeatCount="indefinite" />}
              {[0, 90, 180, 270].map((ang) => (
                <ellipse key={ang} cx={0} cy={-12} rx={5} ry={10} fill={spinning ? '#0284c7' : '#94a3b8'} transform={`rotate(${ang})`} />
              ))}
              <circle cx={0} cy={0} r={4.5} fill="#1e293b" />
            </g>
          </g>
          <text x={86} y={28} fill="#0f172a" fontSize="11" fontWeight="800">Electric Fan (CB1)</text>
          <text x={86} y={46} fill="#475569" fontSize="9.5" fontFamily="ui-monospace, monospace">65 W • PF 0.72 (R+L)</text>
          <text x={86} y={68} fill={spinning ? '#15803d' : '#64748b'} fontSize="10" fontWeight="800" fontFamily="ui-monospace, monospace">
            {spinning ? `SPINNING (${fanW.toFixed(0)} W)` : enabled ? 'STANDBY (0 W)' : 'OFF'}
          </text>
        </g>
      );
    }

    case 'pulse_appliance_kettle': {
      const enabled = Boolean(p.enabled ?? true);
      const ketW = pulseTelemetry?.atm90.ct3.watts ?? 0;
      const heating = enabled && Math.abs(ketW) > 50;
      return (
        <g>
          <rect
            x={0}
            y={0}
            width={252}
            height={90}
            rx={10}
            fill={heating ? '#fff7ed' : '#ffffff'}
            stroke={selected ? '#0284c7' : heating ? '#ea580c' : '#cbd5e1'}
            strokeWidth={selected ? 2.5 : 1.6}
          />
          <g transform="translate(46, 52)">
            <path d="M -15 18 L -11 -14 L 11 -14 L 15 18 Z" fill="#e2e8f0" stroke="#475569" strokeWidth={1.6} />
            <path d="M 12 -8 C 22 -8, 22 10, 14 10" fill="none" stroke="#475569" strokeWidth={2.2} />
            <rect x={-15} y={16} width={30} height={5} rx={2} fill="#1e293b" />
            <circle cx={0} cy={10} r={3.5} fill={heating ? '#ef4444' : '#94a3b8'} />
            {heating && (
              <path d="M -5 -20 Q -9 -27, -3 -32 M 4 -20 Q 0 -27, 6 -32" fill="none" stroke="#94a3b8" strokeWidth={1.6} strokeLinecap="round">
                <animate attributeName="opacity" values="0.2;0.9;0.2" dur="1.1s" repeatCount="indefinite" />
              </path>
            )}
          </g>
          <text x={86} y={28} fill="#0f172a" fontSize="11" fontWeight="800">Electric Kettle (CB2)</text>
          <text x={86} y={46} fill="#475569" fontSize="9.5" fontFamily="ui-monospace, monospace">1250 W • PF 1.00 Resistive</text>
          <text x={86} y={68} fill={heating ? '#c2410c' : '#64748b'} fontSize="10" fontWeight="800" fontFamily="ui-monospace, monospace">
            {heating ? `HEATING (${ketW.toFixed(0)} W)` : enabled ? 'STANDBY (0 W)' : 'OFF'}
          </text>
        </g>
      );
    }

    default:
      return (
        <rect
          x={0}
          y={0}
          width={definition.footprint.width * PITCH_PX}
          height={definition.footprint.height * PITCH_PX}
          rx={6}
          fill="#f1f5f9"
          stroke={strokeMain}
          strokeWidth={2}
        />
      );
  }
};
