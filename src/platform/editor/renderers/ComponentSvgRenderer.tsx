import React from 'react';
import type { ComponentDefinition, PlacedComponentV1 } from '../../schema/types';
import type { ComponentOperatingStateData } from '../../sim/protocol';
import { PITCH_PX } from '../geometry';
import { computeCapacitorDisplay, formatChargeCompact } from '../vizMath';
import { PulseSvgRenderer } from './PulseSvgRenderers';
import type { PulsePeripheralTelemetry } from '../../pulse/pulseTelemetryTypes';

interface ComponentSvgRendererProps {
  instance: PlacedComponentV1;
  definition: ComponentDefinition;
  selected: boolean;
  operatingState?: ComponentOperatingStateData;
  allOperatingStates?: Record<string, ComponentOperatingStateData>;
  terminalVoltages?: Record<string, number> | null;
  pulseTelemetry?: PulsePeripheralTelemetry | null;
  hoveredTerminalKey: string | null;
  wireStartKey: string | null;
  onSelect: (e: React.MouseEvent) => void;
  onStartDrag: (e: React.MouseEvent) => void;
  onToggleInteractive?: () => void;
  onHoverPin: (pinId: string | null) => void;
  onClickPin: (pinId: string, e: React.MouseEvent) => void;
}

const LED_PALETTE: Record<string, { off: string; on: string; glow: string }> = {
  red: { off: '#991b1b', on: '#ef4444', glow: 'rgba(239,68,68,0.65)' },
  green: { off: '#166534', on: '#22c55e', glow: 'rgba(34,197,94,0.65)' },
  amber: { off: '#92400e', on: '#f59e0b', glow: 'rgba(245,158,11,0.65)' },
  blue: { off: '#1e40af', on: '#38bdf8', glow: 'rgba(56,189,248,0.65)' },
};

function formatResistanceShort(ohms: number): string {
  if (ohms >= 1e6) return `${(ohms / 1e6).toFixed(1)}MΩ`;
  if (ohms >= 1e3) return `${(ohms / 1e3).toFixed(ohms % 1000 === 0 ? 0 : 1)}kΩ`;
  return `${ohms}Ω`;
}

function formatCapacitanceShort(f: number): string {
  if (f >= 1e-3) return `${(f * 1e3).toFixed(1)}mF`;
  if (f >= 1e-6) return `${(f * 1e6).toFixed(0)}µF`;
  if (f >= 1e-9) return `${(f * 1e9).toFixed(0)}nF`;
  return `${(f * 1e12).toFixed(0)}pF`;
}

export const ComponentSvgRenderer: React.FC<ComponentSvgRendererProps> = ({
  instance,
  definition,
  selected,
  operatingState,
  allOperatingStates,
  terminalVoltages,
  pulseTelemetry,
  hoveredTerminalKey,
  wireStartKey,
  onSelect,
  onStartDrag,
  onToggleInteractive,
  onHoverPin,
  onClickPin,
}) => {
  const p = instance.parameters;
  const rendererId = definition.visual.rendererId;

  const renderBody = () => {
    if (rendererId.startsWith('pulse_')) {
      return (
        <g
          onDoubleClick={(e) => {
            if (!onToggleInteractive) return;
            e.stopPropagation();
            onToggleInteractive();
          }}
        >
          <PulseSvgRenderer
            instance={instance}
            definition={definition}
            selected={selected}
            operatingState={operatingState}
            allOperatingStates={allOperatingStates}
            terminalVoltages={terminalVoltages}
            pulseTelemetry={pulseTelemetry}
          />
        </g>
      );
    }
    switch (rendererId) {
      case 'resistor': {
        const r = Number(p.resistanceOhms ?? 220);
        const span = 4 * PITCH_PX;
        return (
          <g>
            <line x1={0} y1={0} x2={span} y2={0} stroke="#64748b" strokeWidth={2.8} />
            <rect
              x={14}
              y={-9}
              width={span - 28}
              height={18}
              rx={6}
              fill="#fde68a"
              stroke={selected ? '#0284c7' : '#92400e'}
              strokeWidth={selected ? 2.4 : 1.3}
            />
            <rect x={22} y={-9} width={4} height={18} fill="#dc2626" />
            <rect x={30} y={-9} width={4} height={18} fill="#78350f" />
            <rect x={38} y={-9} width={4} height={18} fill="#0284c7" />
            <rect x={48} y={-9} width={3.5} height={18} fill="#ca8a04" />
            <text
              x={span / 2}
              y={-14}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} ({formatResistanceShort(r)})
            </text>
          </g>
        );
      }

      case 'capacitor': {
        const cap = Number(p.capacitanceF ?? 100e-6);
        const initV = Number(p.initialVoltageV ?? 0);
        const capOp = operatingState?.kind === 'capacitor' ? operatingState : null;
        const capViz = computeCapacitorDisplay(cap, initV, capOp?.voltage_v, capOp?.current_a);
        const span = 2 * PITCH_PX;
        const barW = 36;
        const fillW = Math.round(barW * capViz.fillRatio);
        const badgeColor = capViz.reversedPolarity
          ? '#dc2626'
          : capViz.activity === 'charging'
            ? '#16a34a'
            : capViz.activity === 'discharging'
              ? '#d97706'
              : '#475569';
        return (
          <g
            data-cap-voltage={capViz.voltageV.toFixed(4)}
            data-cap-activity={capViz.activity}
            data-cap-reversed={capViz.reversedPolarity ? 'true' : 'false'}
          >
            <line x1={0} y1={0} x2={6} y2={-10} stroke="#64748b" strokeWidth={2.4} />
            <line x1={span} y1={0} x2={span - 6} y2={-10} stroke="#64748b" strokeWidth={2.4} />
            <circle
              cx={span / 2}
              cy={-16}
              r={16}
              fill={capViz.reversedPolarity ? '#991b1b' : '#1e3a8a'}
              stroke={selected ? '#0284c7' : capViz.reversedPolarity ? '#ef4444' : '#0f172a'}
              strokeWidth={selected ? 2.4 : 1.4}
            />
            <path
              d={`M ${span / 2 + 7} -29 A 16 16 0 0 1 ${span / 2 + 7} -3 Z`}
              fill="#e2e8f0"
            />
            <text x={3} y={-8} fill={capViz.reversedPolarity ? '#fde047' : '#dc2626'} fontSize="9" fontWeight="800">
              {capViz.reversedPolarity ? '-' : '+'}
            </text>
            <text
              x={span / 2}
              y={-58}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} ({formatCapacitanceShort(cap)})
            </text>
            {/* Dynamic charge/voltage pill */}
            <g transform={`translate(${span / 2 - 24}, -53)`}>
              <rect
                x={0}
                y={0}
                width={48}
                height={18}
                rx={4}
                fill="#0f172a"
                opacity={0.88}
                stroke={badgeColor}
                strokeWidth={0.9}
              />
              <rect x={6} y={13} width={barW} height={2.5} rx={1} fill="#334155" />
              <rect
                x={6}
                y={13}
                width={fillW}
                height={2.5}
                rx={1}
                fill={capViz.reversedPolarity ? '#f87171' : '#38bdf8'}
              />
              <text
                x={24}
                y={9.5}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize="7.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {capViz.voltageV.toFixed(2)}V {capViz.reversedPolarity ? 'REV' : capViz.activityLabel}
              </text>
            </g>
            <text
              x={span / 2}
              y={-1}
              textAnchor="middle"
              fill="#334155"
              fontSize="7"
              fontWeight="600"
              fontFamily="ui-monospace, monospace"
            >
              Q={formatChargeCompact(capViz.chargeCoulombs)}
            </text>
          </g>
        );
      }

      case 'led': {
        const colorKey = String(p.color ?? 'red');
        const pal = LED_PALETTE[colorKey] ?? LED_PALETTE.red;
        const ledCurrentA =
          operatingState?.kind === 'led' ? operatingState.current_a : 0;
        const lit = ledCurrentA > 1e-4;
        const span = PITCH_PX;
        return (
          <g>
            <line x1={0} y1={0} x2={span / 2 - 4} y2={-10} stroke="#64748b" strokeWidth={2.2} />
            <line x1={span} y1={0} x2={span / 2 + 4} y2={-10} stroke="#64748b" strokeWidth={2.2} />
            {lit && (
              <circle
                cx={span / 2}
                cy={-20}
                r={17}
                fill={pal.glow}
                opacity={Math.min(0.85, 0.25 + ledCurrentA * 35)}
              />
            )}
            <circle
              cx={span / 2}
              cy={-20}
              r={11}
              fill={lit ? pal.on : pal.off}
              stroke={selected ? '#0284c7' : '#0f172a'}
              strokeWidth={selected ? 2.4 : 1.4}
            />
            <text x={-4} y={-8} fill="#dc2626" fontSize="8.5" fontWeight="800">+</text>
            <text x={span + 2} y={-8} fill="#475569" fontSize="9" fontWeight="800">-</text>
            <text
              x={span / 2}
              y={-35}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId}
              {lit ? ` (${(ledCurrentA * 1000).toFixed(1)}mA)` : ''}
            </text>
          </g>
        );
      }

      case 'diode': {
        const span = 4 * PITCH_PX;
        const dRegion =
          operatingState?.kind === 'diode' ? (operatingState.region ?? 'cutoff') : 'cutoff';
        return (
          <g data-diode-region={dRegion}>
            <line x1={0} y1={0} x2={span} y2={0} stroke="#64748b" strokeWidth={2.4} />
            <rect
              x={18}
              y={-8}
              width={span - 36}
              height={16}
              rx={3}
              fill="#1e293b"
              stroke={selected ? '#0284c7' : '#0f172a'}
              strokeWidth={selected ? 2.4 : 1.3}
            />
            <rect x={span - 25} y={-8} width={5} height={16} fill="#cbd5e1" />
            <text
              x={span / 2}
              y={-13}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} (1N4148)
            </text>
          </g>
        );
      }

      case 'zener_diode': {
        const span = 4 * PITCH_PX;
        const bv = Number(p.bvV ?? 5.1);
        const zState = operatingState?.kind === 'zener_diode' ? operatingState : null;
        const region = zState?.region ?? 'cutoff';
        const badgeText =
          region === 'reverse_breakdown'
            ? 'ZENER'
            : region === 'forward_conduction'
              ? 'FWD'
              : 'OFF';
        const badgeColor =
          region === 'reverse_breakdown'
            ? '#16a34a'
            : region === 'forward_conduction'
              ? '#0284c7'
              : '#64748b';
        return (
          <g data-diode-region={region}>
            <line x1={0} y1={0} x2={span} y2={0} stroke="#64748b" strokeWidth={2.4} />
            <rect
              x={18}
              y={-8}
              width={span - 36}
              height={16}
              rx={3}
              fill="#7c2d12"
              stroke={selected ? '#0284c7' : badgeColor}
              strokeWidth={selected ? 2.4 : 1.5}
            />
            {/* Zener cathode band + angled Z-wing glyph */}
            <rect x={span - 25} y={-8} width={5} height={16} fill="#fed7aa" />
            <path
              d={`M ${span / 2 - 5} -5 L ${span / 2 + 4} 0 L ${span / 2 - 5} 5`}
              fill="#fb923c"
            />
            <path
              d={`M ${span / 2 + 2} -6 L ${span / 2 + 4} -4 L ${span / 2 + 4} 4 L ${span / 2 + 6} 6`}
              fill="none"
              stroke="#fef3c7"
              strokeWidth={1.4}
            />
            <text
              x={span / 2}
              y={-13}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} ({bv.toFixed(1)}V {badgeText})
            </text>
          </g>
        );
      }

      case 'tvs_diode': {
        const span = 4 * PITCH_PX;
        const bv = Number(p.bvV ?? 16.7);
        const bi = String(p.polarityMode ?? 'bidirectional') === 'bidirectional';
        const tState = operatingState?.kind === 'tvs_diode' ? operatingState : null;
        const region = tState?.region ?? 'cutoff';
        const badgeText =
          region === 'clamping_positive'
            ? 'CLAMP+'
            : region === 'clamping_negative' || region === 'reverse_breakdown'
              ? 'CLAMP'
              : region === 'forward_conduction'
                ? 'FWD'
                : 'STBY';
        const strokeClr = tState?.clamping ? '#dc2626' : '#0f172a';
        return (
          <g data-diode-region={region} data-tvs-clamping={tState?.clamping ? 'true' : 'false'}>
            <line x1={0} y1={0} x2={span} y2={0} stroke="#64748b" strokeWidth={2.4} />
            <rect
              x={16}
              y={-9}
              width={span - 32}
              height={18}
              rx={3}
              fill={tState?.clamping ? '#450a0a' : '#0f172a'}
              stroke={selected ? '#0284c7' : strokeClr}
              strokeWidth={selected ? 2.4 : 1.6}
            />
            <rect x={span - 23} y={-9} width={4.5} height={18} fill="#38bdf8" />
            {bi && <rect x={18.5} y={-9} width={4.5} height={18} fill="#38bdf8" />}
            <text
              x={span / 2}
              y={3}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.5"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
            >
              TVS {bi ? 'BI' : 'UNI'}
            </text>
            <text
              x={span / 2}
              y={-13}
              textAnchor="middle"
              fill={tState?.clamping ? '#dc2626' : '#0f172a'}
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} ({bv.toFixed(1)}V {badgeText})
            </text>
          </g>
        );
      }

      case 'npn_bjt':
      case 'pnp_bjt': {
        const isPnp = rendererId === 'pnp_bjt';
        const span = 2 * PITCH_PX;
        const bjtSt = operatingState?.kind === 'bjt' ? operatingState : null;
        const reg = bjtSt?.region ?? 'cutoff';
        const regBadge =
          reg === 'forward_active'
            ? 'ACT'
            : reg === 'saturation'
              ? 'SAT'
              : reg === 'reverse_active'
                ? 'REV'
                : 'OFF';
        const strokeClr =
          reg === 'saturation'
            ? '#16a34a'
            : reg === 'forward_active'
              ? '#0284c7'
              : reg === 'reverse_active'
                ? '#d97706'
                : '#0f172a';
        return (
          <g data-bjt-region={reg}>
            <line x1={0} y1={0} x2={4} y2={-12} stroke="#64748b" strokeWidth={2} />
            <line x1={PITCH_PX} y1={0} x2={PITCH_PX} y2={-12} stroke="#64748b" strokeWidth={2} />
            <line x1={span} y1={0} x2={span - 4} y2={-12} stroke="#64748b" strokeWidth={2} />
            <rect
              x={-2}
              y={-40}
              width={span + 4}
              height={28}
              rx={5}
              fill={isPnp ? '#312e81' : '#1e293b'}
              stroke={selected ? '#38bdf8' : strokeClr}
              strokeWidth={selected ? 2.4 : 1.5}
            />
            <text
              x={span / 2}
              y={-28}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.5"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
            >
              {isPnp ? 'PNP' : 'NPN'} · {regBadge}
            </text>
            <text
              x={span / 2}
              y={-17}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="7"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              C B E
            </text>
            <text
              x={span / 2}
              y={-45}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId}
              {bjtSt ? ` (${(bjtSt.ic_a * 1000).toFixed(1)}mA)` : ''}
            </text>
          </g>
        );
      }

      case 'nmos':
      case 'pmos': {
        const isPmos = rendererId === 'pmos';
        const span = 2 * PITCH_PX;
        const mosSt = operatingState?.kind === 'mosfet' ? operatingState : null;
        const reg = mosSt?.region ?? 'cutoff';
        const regBadge = reg === 'triode' ? 'TRI' : reg === 'saturation' ? 'SAT' : 'OFF';
        const strokeClr =
          reg === 'triode'
            ? '#16a34a'
            : reg === 'saturation'
              ? '#0284c7'
              : '#0f172a';
        return (
          <g data-mosfet-region={reg}>
            <line x1={0} y1={0} x2={4} y2={-12} stroke="#64748b" strokeWidth={2} />
            <line x1={PITCH_PX} y1={0} x2={PITCH_PX} y2={-12} stroke="#64748b" strokeWidth={2} />
            <line x1={span} y1={0} x2={span - 4} y2={-12} stroke="#64748b" strokeWidth={2} />
            {/* Heat-sink tab + TO-220 style body */}
            <rect
              x={1}
              y={-46}
              width={span - 2}
              height={7}
              rx={2}
              fill="#94a3b8"
            />
            <circle cx={span / 2} cy={-42.5} r={2} fill="#f8fafc" />
            <rect
              x={-2}
              y={-40}
              width={span + 4}
              height={28}
              rx={4}
              fill={isPmos ? '#4c1d95' : '#0f172a'}
              stroke={selected ? '#38bdf8' : strokeClr}
              strokeWidth={selected ? 2.4 : 1.5}
            />
            <text
              x={span / 2}
              y={-28}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="7.5"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
            >
              {isPmos ? 'PMOS' : 'NMOS'} · {regBadge}
            </text>
            <text
              x={span / 2}
              y={-17}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize="7"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              G D S
            </text>
            <text
              x={span / 2}
              y={-51}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId}
              {mosSt ? ` (${(mosSt.id_a * 1000).toFixed(1)}mA)` : ''}
            </text>
          </g>
        );
      }

      case 'potentiometer': {
        const rTot = Number(p.totalResistanceOhms ?? 10000);
        const pos = Number(p.wiperPosition ?? 0.5);
        const span = 2 * PITCH_PX;
        const angle = -135 + pos * 270;
        return (
          <g>
            <rect
              x={-8}
              y={-46}
              width={span + 16}
              height={46}
              rx={7}
              fill="#0284c7"
              stroke={selected ? '#0f172a' : '#0369a1'}
              strokeWidth={selected ? 2.5 : 1.4}
            />
            <circle cx={span / 2} cy={-24} r={14} fill="#f8fafc" stroke="#334155" strokeWidth={1.3} />
            <g transform={`translate(${span / 2}, -24) rotate(${angle})`}>
              <line x1={0} y1={0} x2={0} y2={-11} stroke="#0f172a" strokeWidth={2.4} strokeLinecap="round" />
            </g>
            <text
              x={span / 2}
              y={-51}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} ({formatResistanceShort(rTot)})
            </text>
          </g>
        );
      }

      case 'spst_switch': {
        const closed = Boolean(p.closed ?? true);
        const span = 2 * PITCH_PX;
        return (
          <g onDoubleClick={onToggleInteractive}>
            <rect
              x={-6}
              y={-28}
              width={span + 12}
              height={28}
              rx={5}
              fill="#f8fafc"
              stroke={selected ? '#0284c7' : closed ? '#16a34a' : '#94a3b8'}
              strokeWidth={selected ? 2.4 : 1.4}
            />
            <line
              x1={4}
              y1={-12}
              x2={span - 4}
              y2={closed ? -12 : -22}
              stroke="#0f172a"
              strokeWidth={2.6}
              strokeLinecap="round"
            />
            <text
              x={span / 2}
              y={-33}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId} ({closed ? 'CLOSED' : 'OPEN'})
            </text>
          </g>
        );
      }

      case 'push_button': {
        const pressed = Boolean(p.pressed ?? false);
        const span = 2 * PITCH_PX;
        return (
          <g onDoubleClick={onToggleInteractive}>
            <rect
              x={-6}
              y={-30}
              width={span + 12}
              height={30}
              rx={6}
              fill="#e2e8f0"
              stroke={selected ? '#0284c7' : '#475569'}
              strokeWidth={selected ? 2.4 : 1.4}
            />
            <circle
              cx={span / 2}
              cy={-15}
              r={10}
              fill={pressed ? '#16a34a' : '#dc2626'}
              stroke="#ffffff"
              strokeWidth={1.5}
            />
            <text
              x={span / 2}
              y={-35}
              textAnchor="middle"
              fill="#0f172a"
              fontSize="9"
              fontWeight="700"
              fontFamily="ui-monospace, monospace"
            >
              {instance.label ?? instance.instanceId}
            </text>
          </g>
        );
      }

      case 'battery':
      case 'dc_source': {
        const v = Number(p.voltageV ?? 5.0);
        const w = 4 * PITCH_PX;
        const h = 4 * PITCH_PX;
        const isBattery = rendererId === 'battery';
        return (
          <g>
            <rect
              x={0}
              y={0}
              width={w}
              height={h}
              rx={9}
              fill={isBattery ? '#1e293b' : '#f8fafc'}
              stroke={selected ? '#0284c7' : isBattery ? '#f59e0b' : '#475569'}
              strokeWidth={selected ? 2.6 : 1.6}
            />
            {isBattery && (
              <rect x={0} y={0} width={w} height={16} rx={7} fill="#d97706" />
            )}
            <text
              x={w / 2}
              y={isBattery ? 11 : 18}
              textAnchor="middle"
              fill={isBattery ? '#ffffff' : '#0f172a'}
              fontSize="8.5"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
            >
              {isBattery ? 'BATTERY' : 'DC SUPPLY'}
            </text>
            <text
              x={w / 2}
              y={40}
              textAnchor="middle"
              fill={isBattery ? '#fde68a' : '#0284c7'}
              fontSize="12"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
            >
              {v.toFixed(1)}V
            </text>
            <text x={PITCH_PX} y={h - 8} textAnchor="middle" fill="#ef4444" fontSize="10" fontWeight="800">+</text>
            <text x={3 * PITCH_PX} y={h - 8} textAnchor="middle" fill={isBattery ? '#cbd5e1' : '#334155'} fontSize="10" fontWeight="800">-</text>
          </g>
        );
      }

      case 'ground': {
        const w = 2 * PITCH_PX;
        return (
          <g>
            <rect
              x={2}
              y={4}
              width={w - 4}
              height={2 * PITCH_PX - 6}
              rx={5}
              fill="#f8fafc"
              stroke={selected ? '#0284c7' : '#cbd5e1'}
              strokeWidth={selected ? 2.2 : 1.1}
            />
            <line x1={PITCH_PX} y1={0} x2={PITCH_PX} y2={12} stroke="#0f172a" strokeWidth={2.2} />
            <line x1={PITCH_PX - 11} y1={12} x2={PITCH_PX + 11} y2={12} stroke="#0f172a" strokeWidth={2.2} />
            <line x1={PITCH_PX - 7} y1={18} x2={PITCH_PX + 7} y2={18} stroke="#0f172a" strokeWidth={2} />
            <line x1={PITCH_PX - 3} y1={24} x2={PITCH_PX + 3} y2={24} stroke="#0f172a" strokeWidth={1.8} />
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
            stroke={selected ? '#0284c7' : '#475569'}
            strokeWidth={2}
          />
        );
    }
  };

  return (
    <g
      transform={`translate(${instance.x}, ${instance.y}) rotate(${instance.rotationDeg})`}
      data-component-id={instance.instanceId}
      className="cursor-move"
      onMouseDown={onStartDrag}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(e);
      }}
    >
      {renderBody()}

      {/* Physical pin terminals */}
      {definition.footprint.pins.map((pin) => {
        const px = pin.x * PITCH_PX;
        const py = pin.y * PITCH_PX;
        const termKey = `${instance.instanceId}:${pin.id}`;
        const isPicked = wireStartKey === termKey;
        const isHov = hoveredTerminalKey === termKey;
        const mounted = Boolean(instance.pinMounts?.[pin.id]);

        return (
          <g
            key={pin.id}
            data-terminal-key={termKey}
            onMouseEnter={() => onHoverPin(pin.id)}
            onMouseLeave={() => onHoverPin(null)}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClickPin(pin.id, e);
            }}
            className="cursor-crosshair"
          >
            <circle cx={px} cy={py} r={9} fill="transparent" />
            <circle
              cx={px}
              cy={py}
              r={isPicked || isHov ? 6.2 : 4.2}
              fill={
                isPicked
                  ? '#0284c7'
                  : isHov
                    ? '#16a34a'
                    : mounted
                      ? '#10b981'
                      : '#eab308'
              }
              stroke="#ffffff"
              strokeWidth={1.5}
            />
            <circle cx={px} cy={py} r={1.6} fill="#0f172a" />
          </g>
        );
      })}
    </g>
  );
};
