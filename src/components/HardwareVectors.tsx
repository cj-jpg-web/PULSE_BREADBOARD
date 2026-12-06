import React from 'react';
import { SimFaultState, SimResult } from '../engine/types';
import { IPEM_RECT } from '../engine/netlist';
import { MODULE_SOCKETS } from './sockets';

/** Interactive brass/gold socket terminal dot that highlights cleanly for hole-to-hole wiring */
export const TerminalSocket: React.FC<{
  socketId: string;
  wireStart: string | null;
  hoveredSocket: string | null;
  onHover: (id: string | null) => void;
  onClick: (id: string, e: React.MouseEvent) => void;
  color?: string;
}> = ({ socketId, wireStart, hoveredSocket, onHover, onClick, color = '#ca8a04' }) => {
  const s = MODULE_SOCKETS[socketId];
  if (!s) return null;
  const isOrigin = wireStart === socketId;
  const isHovered = hoveredSocket === socketId;

  return (
    <g
      onMouseEnter={() => onHover(socketId)}
      onMouseLeave={() => onHover(null)}
      onClick={(e) => {
        e.stopPropagation();
        onClick(socketId, e);
      }}
      className="cursor-crosshair"
    >
      <circle
        cx={s.x}
        cy={s.y}
        r={isOrigin || isHovered ? 7.5 : 5}
        fill={isOrigin ? '#0284c7' : isHovered ? '#16a34a' : color}
        stroke="#ffffff"
        strokeWidth={isOrigin || isHovered ? 2 : 1.4}
      />
      <circle cx={s.x} cy={s.y} r={2} fill="#1e293b" />
    </g>
  );
};

/* ==================== 1. DETACHABLE AC WALL OUTLET & MALE PLUG ==================== */
export const WallOutletAndPlug: React.FC<{
  state: SimFaultState;
  lineColor: string;
  neutColor: string;
  mainsLive: boolean;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}> = ({ state, lineColor, neutColor, mainsLive, selected, onClick }) => {
  const pluggedIn = state.wallAcOn;
  const flipped = state.plugFlipped;
  const slideOffset = pluggedIn ? 0 : 20;

  return (
    <g onClick={onClick} className="cursor-pointer">
      {/* Crisp multi-layer vector shadow avoids browser SVG filter raster blur */}
      <rect x={21} y={99} width={68} height={146} rx={9} fill="#e2e8f0" opacity={0.55} />
      {/* Molded White Wall Receptacle Backplate */}
      <rect
        x={18}
        y={96}
        width={68}
        height={146}
        rx={9}
        fill="#f8fafc"
        stroke={selected ? '#0284c7' : '#cbd5e1'}
        strokeWidth={selected ? 2.6 : 1.5}
      />
      <rect x={26} y={108} width={52} height={122} rx={6} fill="#ffffff" stroke="#e2e8f0" strokeWidth={1.1} />
      <text x={52} y={122} textAnchor="middle" fill="#475569" fontSize="8" fontWeight="800">
        230V 60Hz
      </text>

      {/* Top Receptacle Slots (Active Upper Outlet) */}
      <rect x={36} y={136} width={32} height={46} rx={8} fill="#f1f5f9" stroke="#cbd5e1" />
      <rect x={43} y={146} width={4} height={15} rx={1} fill="#dc2626" opacity={0.85} />
      <rect x={57} y={145} width={4} height={17} rx={1} fill="#2563eb" opacity={0.85} />
      <text x={45} y={175} textAnchor="middle" fill="#dc2626" fontSize="7" fontWeight="800">L</text>
      <text x={59} y={175} textAnchor="middle" fill="#2563eb" fontSize="7" fontWeight="800">N</text>

      {/* Bottom Receptacle Spare (Shows PH Type-A unpolarized 2-slot duplex clearly!) */}
      <rect x={36} y={190} width={32} height={34} rx={7} fill="#f1f5f9" stroke="#e2e8f0" />
      <rect x={44} y={198} width={3.5} height={12} rx={1} fill="#475569" />
      <rect x={57} y={197} width={3.5} height={14} rx={1} fill="#475569" />

      {/* Grounded / Mains Indicator LED on Wall Plate */}
      <circle cx={68} cy={118} r={3} fill={mainsLive ? '#22c55e' : '#cbd5e1'} />

      {/* DETACHABLE MALE AC PLUG (Shifts right & shows brass blades when unplugged; flips 180° when flipped!) */}
      <g transform={`translate(${slideOffset}, 0)`}>
        {/* Brass prongs visible when unplugged */}
        {!pluggedIn && (
          <g>
            <rect x={63} y={146} width={16} height={4.5} rx={1} fill="#d97706" stroke="#92400e" strokeWidth={0.8} />
            <rect x={63} y={162} width={16} height={4.5} rx={1} fill="#d97706" stroke="#92400e" strokeWidth={0.8} />
          </g>
        )}

        {/* Black Molded Male Plug Body + Ribbed Strain Relief */}
        <rect
          x={78}
          y={136}
          width={38}
          height={42}
          rx={7}
          fill={flipped ? '#451a03' : '#1e293b'}
          stroke={flipped ? '#f59e0b' : '#0f172a'}
          strokeWidth={flipped ? 1.8 : 1.3}
        />
        <rect x={115} y={147} width={12} height={20} rx={3} fill="#334155" />
        {/* Ribbed boot grooves */}
        <line x1={119} y1={149} x2={119} y2={165} stroke="#0f172a" strokeWidth={1.3} />
        <line x1={123} y1={149} x2={123} y2={165} stroke="#0f172a" strokeWidth={1.3} />

        {/* Polarity stamp on plug body */}
        <text x={97} y={154} textAnchor="middle" fill="#f8fafc" fontSize="7.5" fontWeight="800">
          {flipped ? 'N ↔ L' : 'PLUG'}
        </text>
        <text x={97} y={166} textAnchor="middle" fill={flipped ? '#fbbf24' : '#94a3b8'} fontSize="7" fontWeight="700">
          {pluggedIn ? (flipped ? '180° REV' : 'SEATED') : 'PULLED'}
        </text>

        {/* Heavy Black Jacketed Cord entering Enclosure PG9 Gland at x=166 */}
        <path
          d={`M ${127} 157 L ${166 - slideOffset} 157`}
          fill="none"
          stroke="#1e293b"
          strokeWidth={9}
          strokeLinecap="round"
        />
        {/* Stripped Red/Blue inner conductors right before PG9 internal breakout */}
        <circle cx={142} cy={148} r={3} fill={lineColor} />
        <circle cx={142} cy={194} r={3} fill={neutColor} />
      </g>

      <text x={68} y={258} textAnchor="middle" fill={flipped ? '#b45309' : pluggedIn ? '#0f172a' : '#64748b'} fontSize="8.5" fontWeight="700">
        {!pluggedIn ? 'UNPLUGGED (0 V)' : flipped ? 'PLUG FLIPPED 180°!' : 'PH SAKSAKAN (230V)'}
      </text>
    </g>
  );
};

/* ==================== 2. 3W EI CORE TRANSFORMER VECTOR ==================== */
export const TransformerVector: React.FC<{
  state: SimFaultState;
  res: SimResult;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}> = ({ state, res, selected, onClick }) => (
  <g onClick={onClick} className="cursor-pointer">
    <rect x={609} y={109} width={216} height={110} rx={10} fill="#e2e8f0" opacity={0.55} />
    <rect
      x={606}
      y={106}
      width={216}
      height={110}
      rx={10}
      fill="#ffffff"
      stroke={selected ? '#0284c7' : state.txMode === 'wrong_dc' || state.txMode === 'missing' ? '#dc2626' : '#cbd5e1'}
      strokeWidth={selected ? 2.6 : 1.5}
    />
    {state.txMode !== 'missing' ? (
      <g>
        {/* EI Laminated Steel Core */}
        <rect x={642} y={118} width={144} height={68} rx={4} fill="#94a3b8" stroke="#475569" strokeWidth={1.5} />
        {[648, 774].map((bx) => (
          <g key={`tx-bolt-${bx}`}>
            <circle cx={bx} cy={125} r={3.5} fill="#e2e8f0" stroke="#475569" strokeWidth={1} />
            <circle cx={bx} cy={179} r={3.5} fill="#e2e8f0" stroke="#475569" strokeWidth={1} />
          </g>
        ))}
        {/* Primary Bobbin (230V AC Left) & Secondary Bobbin (12V AC Right) */}
        <rect
          x={662}
          y={114}
          width={44}
          height={76}
          rx={4}
          fill={state.txMode === 'wrong_dc' ? '#991b1b' : '#b45309'}
          stroke="#78350f"
          strokeWidth={1.3}
        />
        <rect x={722} y={114} width={44} height={76} rx={4} fill="#eab308" stroke="#a16207" strokeWidth={1.3} />
        {/* Copper Coil Windings Lines */}
        {[124, 132, 140, 148, 156, 164, 172, 180].map((wy) => (
          <g key={`wy-${wy}`}>
            <line x1={666} y1={wy} x2={702} y2={wy} stroke="#fde68a" strokeWidth={0.9} opacity={0.7} />
            <line x1={726} y1={wy} x2={762} y2={wy} stroke="#854d0e" strokeWidth={0.9} opacity={0.45} />
          </g>
        ))}
        <text x={684} y={154} textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="800">
          {state.txMode === 'wrong_dc' ? 'DC IN!' : '230V PRI'}
        </text>
        <text x={744} y={154} textAnchor="middle" fill="#422006" fontSize="8.5" fontWeight="800">
          {state.txMode === '9vac' ? '9V SEC' : '12V SEC'}
        </text>
        {/* Solder Lug Leads Left (p1/p2) & Right (s1/s2) */}
        <line x1={606} y1={134} x2={662} y2={134} stroke="#dc2626" strokeWidth={2.5} />
        <line x1={606} y1={176} x2={662} y2={176} stroke="#2563eb" strokeWidth={2.5} />
        <line x1={766} y1={148} x2={822} y2={148} stroke="#d97706" strokeWidth={2.5} />
        <line x1={766} y1={174} x2={822} y2={174} stroke="#b45309" strokeWidth={2.5} />
      </g>
    ) : (
      <text x={714} y={155} textAnchor="middle" fill="#dc2626" fontSize="10" fontWeight="700">
        3W Tx REMOVED
      </text>
    )}
    <rect x={614} y={194} width={200} height={17} rx={4} fill="#f8fafc" stroke="#e2e8f0" />
    <text x={714} y={206} textAnchor="middle" fill={state.txMode === 'wrong_dc' ? '#dc2626' : '#0f172a'} fontSize="8.5" fontWeight="700" fontFamily="monospace">
      {state.txMode === 'wrong_dc'
        ? 'FAULT: 12V DC ADAPTER (0 Hz!)'
        : state.txMode === 'missing'
          ? 'NO AC REFERENCE (0 Vrms)'
          : `3W 230V→12V • ${res.txSecondaryVrms.toFixed(1)} Vrms`}
    </text>
  </g>
);

/* ==================== 3. AVIDUS 12V MINI UPS VECTOR ==================== */
export const AvidusUpsVector: React.FC<{
  state: SimFaultState;
  wagoFed: boolean;
  selected: boolean;
  onClick: (e: React.MouseEvent) => void;
}> = ({ state, wagoFed, selected, onClick }) => (
  <g onClick={onClick} className="cursor-pointer">
    <rect x={269} y={745} width={234} height={186} rx={12} fill="#e2e8f0" opacity={0.55} />
    <rect
      x={266}
      y={742}
      width={234}
      height={186}
      rx={12}
      fill="#ffffff"
      stroke={selected ? '#0284c7' : state.avidusConnected ? '#cbd5e1' : '#f59e0b'}
      strokeWidth={selected ? 2.8 : 1.5}
    />
    {/* Sleek Charcoal Anodized UPS Case */}
    <rect x={282} y={754} width={202} height={130} rx={9} fill="#1e293b" stroke="#334155" strokeWidth={1.5} />
    {/* Clear Cell Window showing 3x 18650 Lithium Cells */}
    <rect x={292} y={766} width={108} height={82} rx={5} fill="#0f172a" stroke="#475569" strokeWidth={1} />
    {[772, 798, 824].map((cy, idx) => (
      <g key={`cell-${idx}`}>
        <rect x={298} y={cy} width={96} height={18} rx={4} fill="#7e22ce" stroke="#a855f7" strokeWidth={0.9} />
        <rect x={298} y={cy} width={9} height={18} rx={2} fill="#cbd5e1" />
        <text x={349} y={cy + 12} textAnchor="middle" fill="#faf5ff" fontSize="7.5" fontWeight="700" fontFamily="monospace">
          18650 3.7V #{idx + 1}
        </text>
      </g>
    ))}
    {/* Status LED & Brand Panel safely clear of +12V / GND output labels */}
    <text x={428} y={778} textAnchor="middle" fill="#f8fafc" fontSize="9.5" fontWeight="800">
      AVIDUS
    </text>
    <text x={428} y={791} textAnchor="middle" fill="#94a3b8" fontSize="7.5" fontWeight="700">
      12V UPS
    </text>
    <circle
      cx={428}
      cy={814}
      r={5}
      fill={!state.simRunning ? '#64748b' : wagoFed ? '#22c55e' : '#f59e0b'}
      stroke="#0f172a"
      strokeWidth={1}
    />
    <text x={428} y={832} textAnchor="middle" fill="#e2e8f0" fontSize="7.5" fontFamily="monospace">
      {wagoFed ? 'AC FLOAT' : 'BAT HOLD'}
    </text>
    {/* Top AC Input Barrel Socket & Right +12V/GND Labels */}
    <rect x={402} y={744} width={26} height={12} rx={2} fill="#475569" />
    <text x={338} y={874} fill="#94a3b8" fontSize="8" fontFamily="monospace">
      OUT: {state.avidusVoltage.toFixed(1)}V DC
    </text>
    <text x={480} y={787} textAnchor="end" fill="#fca5a5" fontSize="7.5" fontWeight="800">+12V</text>
    <text x={480} y={815} textAnchor="end" fill="#cbd5e1" fontSize="7.5" fontWeight="800">GND</text>

    <rect x={278} y={894} width={210} height={24} rx={5} fill="#f8fafc" stroke="#e2e8f0" />
    <text x={383} y={910} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="700" fontFamily="monospace">
      AVIDUS 12V UPS • {state.avidusConnected ? `${state.avidusVoltage.toFixed(1)}V` : 'UNPLUGGED'}
    </text>
  </g>
);

/* ==================== 4. DITRONIX IPEM PLUS 1:1 VECTOR PCB ==================== */
export const IpemPlusVectorPcb: React.FC<{
  state: SimFaultState;
  res: SimResult;
  selectedIpem: boolean;
  selectedCr2032: boolean;
  onClickIpem: (e: React.MouseEvent) => void;
  onClickCr2032: (e: React.MouseEvent) => void;
}> = ({ state, res, selectedIpem, selectedCr2032, onClickIpem, onClickCr2032 }) => {
  const { x: px, y: py, w: pw, h: ph } = IPEM_RECT;
  const ac1Y = py + ph * 0.688;
  const ac2Y = py + ph * 0.768;
  const dcPlusY = py + ph * 0.855;
  const dcGndY = py + ph * 0.938;
  const rxPins = [0.370, 0.450, 0.530, 0.610, 0.690, 0.770];

  return (
    <g>
      <g onClick={onClickIpem} className="cursor-pointer">
        <rect x={px + 4} y={py + 4} width={pw} height={ph} rx={10} fill="#cbd5e1" opacity={0.5} />
        {/* PCB Outer Green Solder Mask Substrate */}
        <rect
          x={px}
          y={py}
          width={pw}
          height={ph}
          rx={10}
          fill="#14532d"
          stroke={
            selectedIpem
              ? '#0284c7'
              : state.burnedD17 || state.burnedAp63203
                ? '#dc2626'
                : '#166534'
          }
          strokeWidth={selectedIpem || state.burnedD17 || state.burnedAp63203 ? 3 : 2}
        />
        {/* Inner PCB silkscreen outline & corner mounting holes */}
        <rect x={px + 6} y={py + 6} width={pw - 12} height={ph - 12} rx={6} fill="none" stroke="#86efac" strokeWidth={0.7} opacity={0.45} />
        {[
          [px + 14, py + 14],
          [px + pw - 14, py + 14],
          [px + 14, py + ph - 14],
          [px + pw - 14, py + ph - 14],
        ].map(([mx, my], idx) => (
          <circle key={`mh-${idx}`} cx={mx} cy={my} r={5} fill="#ffffff" stroke="#eab308" strokeWidth={2} />
        ))}

        {/* ESP32-C5-WROOM-1 RF Shield Module + PCB Antenna */}
        <rect x={px + 125} y={py + 22} width={112} height={92} rx={5} fill="#0f172a" stroke="#475569" strokeWidth={1.2} />
        {/* Antenna meander */}
        <path
          d={`M ${px + 135} ${py + 38} h 92 M ${px + 145} ${py + 30} v 14 h 16 v -14 h 16 v 14 h 16`}
          fill="none"
          stroke="#eab308"
          strokeWidth={2}
        />
        <rect x={px + 131} y={py + 48} width={100} height={60} rx={3} fill="#cbd5e1" stroke="#64748b" />
        <text x={px + 181} y={py + 76} textAnchor="middle" fill="#1e293b" fontSize="9.5" fontWeight="800">
          ESP32-C5
        </text>
        <text x={px + 181} y={py + 90} textAnchor="middle" fill="#475569" fontSize="7.5" fontWeight="700" fontFamily="monospace">
          WROOM-1 WiFi6
        </text>

        {/* ATM90E36A Metering QFP IC & DS3231SN & TMP102 */}
        <rect x={px + 195} y={py + 165} width={64} height={64} rx={3} fill="#1e293b" stroke="#94a3b8" strokeWidth={1.4} />
        <text x={px + 227} y={py + 196} textAnchor="middle" fill="#f8fafc" fontSize="8" fontWeight="800" fontFamily="monospace">
          ATM90E36A
        </text>
        <text x={px + 227} y={py + 208} textAnchor="middle" fill="#94a3b8" fontSize="7">
          6kS/s DSP
        </text>

        <rect x={px + 295} y={py + 115} width={44} height={28} rx={2} fill="#1e293b" stroke="#94a3b8" />
        <text x={px + 317} y={py + 132} textAnchor="middle" fill="#e2e8f0" fontSize="7" fontFamily="monospace">
          DS3231
        </text>
        <rect x={px + 295} y={py + 162} width={36} height={24} rx={2} fill="#1e293b" stroke="#94a3b8" />
        <text x={px + 313} y={py + 177} textAnchor="middle" fill="#e2e8f0" fontSize="6.5" fontFamily="monospace">
          ADS1115
        </text>
        <rect x={px + 295} y={py + 202} width={36} height={22} rx={2} fill="#1e293b" stroke="#94a3b8" />
        <text x={px + 313} y={py + 216} textAnchor="middle" fill="#e2e8f0" fontSize="6.5" fontFamily="monospace">
          TMP102
        </text>

        {/* Center Silkscreen Branding & Glowing 3.3V PWR LED */}
        <text x={px + 225} y={py + 266} textAnchor="middle" fill="#ffffff" fontSize="13" fontWeight="800" fontStyle="italic">
          DitroniX IPEM Plus
        </text>
        <text x={px + 225} y={py + 281} textAnchor="middle" fill="#bbf7d0" fontSize="8.5" fontWeight="700" fontFamily="monospace">
          Rev 1.2606.104P • Isolated Metrology
        </text>

        {/* USB-C Port Bottom Edge */}
        <rect x={px + 210} y={py + ph - 26} width={36} height={24} rx={4} fill="#cbd5e1" stroke="#475569" strokeWidth={1.2} />
        <text x={px + 228} y={py + ph - 32} textAnchor="middle" fill="#bbf7d0" fontSize="7" fontWeight="700">
          USB-C
        </text>

        {/* Power Stage Left-Bottom: D17 Schottky, AP63203 Buck, C69/C71 Caps */}
        <g>
          <rect
            x={px + 72}
            y={dcPlusY - 12}
            width={24}
            height={14}
            rx={2}
            fill={state.burnedD17 ? '#450a0a' : '#1e293b'}
            stroke={state.burnedD17 ? '#ef4444' : '#cbd5e1'}
            strokeWidth={1.3}
          />
          <text x={px + 84} y={dcPlusY - 16} textAnchor="middle" fill="#fef08a" fontSize="7.5" fontWeight="800">
            D17
          </text>
          <rect
            x={px + 114}
            y={dcPlusY - 16}
            width={28}
            height={22}
            rx={3}
            fill={state.burnedAp63203 ? '#450a0a' : '#0f172a'}
            stroke={state.burnedAp63203 ? '#ef4444' : '#94a3b8'}
            strokeWidth={1.3}
          />
          <text x={px + 128} y={dcPlusY + 18} textAnchor="middle" fill="#fef08a" fontSize="7.5" fontWeight="800">
            AP63203
          </text>
          <circle cx={px + 166} cy={dcPlusY - 4} r={13} fill="#334155" stroke="#cbd5e1" strokeWidth={1.3} />
          <text x={px + 166} y={dcPlusY - 1} textAnchor="middle" fill="#f8fafc" fontSize="7" fontWeight="700">
            C69
          </text>
          {/* Glowing 3.3V PWR LED */}
          <circle
            cx={px + 128}
            cy={py + 128}
            r={5}
            fill={res.ipemPowered ? '#4ade80' : '#475569'}
            stroke="#064e3b"
            strokeWidth={1.2}
          />
          <text x={px + 140} y={py + 131} fill="#dcfce7" fontSize="7.5" fontWeight="800">
            3V3 PWR
          </text>
        </g>

        {/* Left Edge Screw Terminal Blocks (TB11 AC_V1 & TB6 DC+) */}
        <rect x={px + 4} y={ac1Y - 16} width={38} height={58} rx={3} fill="#15803d" stroke="#86efac" strokeWidth={1.1} />
        <text x={px + 46} y={ac1Y + 4} fill="#fef08a" fontSize="7.5" fontWeight="800">AC_V1</text>
        <text x={px + 46} y={ac2Y + 4} fill="#bbf7d0" fontSize="7.5" fontWeight="800">GND(AC)</text>

        <rect x={px + 4} y={dcPlusY - 16} width={38} height={58} rx={3} fill="#ea580c" stroke="#fed7aa" strokeWidth={1.1} />
        <text x={px + 46} y={dcPlusY + 4} fill="#fef08a" fontSize="7.5" fontWeight="800">DC+ 12V</text>
        <text x={px + 46} y={dcGndY + 4} fill="#bbf7d0" fontSize="7.5" fontWeight="800">GND(DC)</text>

        {/* Left-Interior JP4 4-Pin Header Silk Frame */}
        <rect x={px + pw * 0.211 - 12} y={py + ph * 0.41} width={48} height={64} rx={4} fill="#064e3b" stroke="#86efac" strokeWidth={1} />
        <text x={px + pw * 0.211 + 12} y={py + ph * 0.436 + 3} fill="#f0fdf4" fontSize="7.5" fontWeight="800">SDA</text>
        <text x={px + pw * 0.211 + 12} y={py + ph * 0.473 + 3} fill="#f0fdf4" fontSize="7.5" fontWeight="800">SCL</text>
        <text x={px + pw * 0.211 + 12} y={py + ph * 0.511 + 3} fill="#fca5a5" fontSize="7.5" fontWeight="800">+3V3</text>
        <text x={px + pw * 0.211 + 12} y={py + ph * 0.550 + 3} fill="#cbd5e1" fontSize="7.5" fontWeight="800">GND</text>
        <text x={px + pw * 0.211 + 12} y={py + ph * 0.39} textAnchor="middle" fill="#fde047" fontSize="8" fontWeight="800">
          JP4 I2C
        </text>

        {/* Right Edge Green Terminal Blocks (CT3, CT2, CT1) */}
        <rect x={px + pw - 42} y={py + ph * 0.34} width={38} height={184} rx={4} fill="#15803d" stroke="#86efac" strokeWidth={1.1} />
        {rxPins.map((frac, idx) => {
          const labels = ['3N', '3P', '2N', '2P', '1N', '1P'];
          return (
            <text
              key={`rxlbl-${idx}`}
              x={px + pw - 48}
              y={py + ph * frac + 3}
              textAnchor="end"
              fill="#fef08a"
              fontSize="7.5"
              fontWeight="800"
              fontFamily="monospace"
            >
              {labels[idx]}
            </text>
          );
        })}

        {/* Burn Scorch Overlays */}
        {state.burnedD17 && (
          <g>
            <circle cx={px + 84} cy={dcPlusY - 5} r={22} fill="rgba(220,38,38,0.45)" stroke="#fecaca" strokeWidth={2} className="fault-glow" />
            <rect x={px + 20} y={py + ph - 44} width={142} height={22} rx={5} fill="#dc2626" />
            <text x={px + 91} y={py + ph - 29} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="800">
              D17 BURNED OPEN
            </text>
          </g>
        )}
        {state.burnedAp63203 && (
          <g>
            <circle cx={px + 128} cy={dcPlusY - 4} r={24} fill="rgba(220,38,38,0.45)" stroke="#fecaca" strokeWidth={2} className="fault-glow" />
            <rect x={px + 95} y={py + ph - 72} width={152} height={22} rx={5} fill="#dc2626" />
            <text x={px + 171} y={py + ph - 57} textAnchor="middle" fill="#ffffff" fontSize="10" fontWeight="800">
              AP63203 DESTROYED
            </text>
          </g>
        )}
      </g>

      {/* Embedded On-PCB J6 CR2032 Coin Holder (No floating box overlap!) */}
      <g onClick={onClickCr2032} className="cursor-pointer">
        <circle
          cx={px + pw * 0.72}
          cy={py + 48}
          r={24}
          fill="#0f172a"
          stroke={selectedCr2032 ? '#38bdf8' : state.cr2032Installed ? '#94a3b8' : '#f59e0b'}
          strokeWidth={selectedCr2032 ? 2.5 : 1.5}
        />
        {state.cr2032Installed ? (
          <g>
            <circle cx={px + pw * 0.72} cy={py + 48} r={19} fill="#e2e8f0" stroke="#94a3b8" strokeWidth={1.2} />
            <rect x={px + pw * 0.72 - 12} y={py + 43} width={24} height={10} rx={2} fill="#cbd5e1" stroke="#64748b" strokeWidth={0.7} />
            <text x={px + pw * 0.72} y={py + 51} textAnchor="middle" fill="#1e293b" fontSize="7" fontWeight="800">
              CR2032 +
            </text>
          </g>
        ) : (
          <text x={px + pw * 0.72} y={py + 51} textAnchor="middle" fill="#fbbf24" fontSize="7" fontWeight="800">
            NO BATT
          </text>
        )}
        <text x={px + pw * 0.72} y={py + 82} textAnchor="middle" fill="#fef08a" fontSize="7.5" fontWeight="800">
          J6 RTC
        </text>
      </g>

      {/* Live Telemetry Bar safely under PCB */}
      <rect x={px + 20} y={py + ph + 14} width={pw - 40} height={26} rx={6} fill="#ffffff" stroke="#cbd5e1" />
      <text x={px + pw / 2} y={py + ph + 31} textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="700" fontFamily="monospace">
        DC_IN: {res.vProtected12.toFixed(2)}V • 3.3V: {res.v3v3Rail.toFixed(2)}V • AC_V1: {res.txSecondaryVrms.toFixed(1)}V • ESP32: {res.ipemPowered ? 'ONLINE' : 'OFFLINE'}
      </text>
    </g>
  );
};

/* ==================== 5. STAGE 3: UTILITY PANEL FEED, SPLIT-CORE CTs, TRS & LOADS ==================== */
export const Stage3UtilityAndLoads: React.FC<{
  state: SimFaultState;
  res: SimResult;
  mainsLive: boolean;
  selectedPart: string | null;
  onSelectPart: (part: any) => void;
  onToggleLoad: (target: 'fan' | 'kettle') => void;
}> = ({ state, res, mainsLive, selectedPart, onSelectPart, onToggleLoad }) => {
  const sign = res.measuredWTotal < 0 ? -1 : 1;
  const ct1MainW = res.measuredWTotal;
  const ct2FanW = res.measuredVrms > 50 ? res.measuredI2 * res.measuredVrms * 0.72 * sign : 0;
  const ct3KettleW = res.measuredVrms > 50 ? res.measuredI3 * res.measuredVrms * sign : 0;
  const fanActive = mainsLive && (state.loadPreset === 'fan' || state.loadPreset === 'both');
  const kettleActive = mainsLive && (state.loadPreset === 'kettle' || state.loadPreset === 'both');

  return (
    <g>
      {/* Building Utility Distribution Feeder Block (eliminates floating left wires!) */}
      <g
        onClick={(e) => {
          e.stopPropagation();
          onSelectPart('loads');
        }}
        className="cursor-pointer"
      >
        <rect x={1495} y={883} width={72} height={290} rx={8} fill="#e2e8f0" opacity={0.55} />
        <rect x={1492} y={880} width={72} height={290} rx={8} fill="#f8fafc" stroke="#94a3b8" strokeWidth={1.5} />
        <text x={1528} y={902} textAnchor="middle" fill="#0f172a" fontSize="8.5" fontWeight="800">
          UTILITY
        </text>
        <text x={1528} y={913} textAnchor="middle" fill="#475569" fontSize="7.5" fontWeight="700" fontFamily="monospace">
          230V IN
        </text>
        <circle cx={1554} cy={910} r={5} fill="#dc2626" stroke="#ffffff" strokeWidth={1.2} />
        <text x={1528} y={928} textAnchor="middle" fill="#dc2626" fontSize="8" fontWeight="800">L (HOT)</text>
        <circle cx={1554} cy={1152} r={5} fill="#2563eb" stroke="#ffffff" strokeWidth={1.2} />
        <text x={1528} y={1155} textAnchor="middle" fill="#2563eb" fontSize="8" fontWeight="800">N (BAR)</text>
      </g>

      {/* Split-Core Hinged YHDC SCT-013-000 Current Clamps */}
      <g
        onClick={(e) => {
          e.stopPropagation();
          onSelectPart('ct_clamps');
        }}
        className="cursor-pointer"
      >
        {[
          { x: 1624, y: 910, lbl: 'CT1 MAIN', watts: ct1MainW },
          { x: 1900, y: 910, lbl: 'CT2 CB1', watts: ct2FanW },
          { x: 1900, y: 1050, lbl: 'CT3 CB2', watts: ct3KettleW },
        ].map((ct, i) => (
          <g key={`ct-hinge-${i}`}>
            {/* Split-Core Molded Clamp Clasp */}
            <rect
              x={ct.x - 18}
              y={ct.y - 30}
              width={36}
              height={60}
              rx={6}
              fill={state.ctType === 'sct_1v_wrong' ? '#d97706' : '#0284c7'}
              stroke={selectedPart === 'ct_clamps' ? '#0f172a' : '#0369a1'}
              strokeWidth={selectedPart === 'ct_clamps' ? 2.6 : 1.5}
            />
            {/* Ferrite Core Window showing L (or L+N!) passing inside */}
            <rect x={ct.x - 10} y={ct.y - 10} width={20} height={24} rx={3} fill="#ffffff" stroke="#0f172a" strokeWidth={1} />
            <line x1={ct.x - 14} y1={ct.y} x2={ct.x + 14} y2={ct.y} stroke="#dc2626" strokeWidth={4} />
            {state.ctClampWiring === 'l_plus_n' && (
              <line x1={ct.x - 14} y1={ct.y + 8} x2={ct.x + 14} y2={ct.y + 8} stroke="#2563eb" strokeWidth={3} />
            )}
            {/* Arrow Direction K->L */}
            <text x={ct.x} y={ct.y - 17} textAnchor="middle" fill="#ffffff" fontSize="7" fontWeight="800">
              {state.ctClampWiring === 'reversed' ? '←L K' : 'K → L'}
            </text>
            <text x={ct.x} y={ct.y - 36} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="800">
              {ct.lbl}
            </text>
            <rect x={ct.x - 36} y={ct.y + 34} width={72} height={19} rx={4} fill="#ffffff" stroke="#cbd5e1" />
            <text x={ct.x} y={ct.y + 47} textAnchor="middle" fill="#0f172a" fontSize="9.5" fontWeight="700" fontFamily="monospace">
              {ct.watts.toFixed(0)} W
            </text>
          </g>
        ))}
      </g>

      {/* Animated Vector Loads: Electric Fan & Electric Kettle */}
      <g>
        <g
          onClick={(e) => {
            e.stopPropagation();
            onToggleLoad('fan');
          }}
          className="cursor-pointer"
        >
          <rect
            x={2040}
            y={862}
            width={284}
            height={104}
            rx={10}
            fill={fanActive ? '#f0fdf4' : '#ffffff'}
            stroke={fanActive ? '#16a34a' : '#cbd5e1'}
            strokeWidth={1.6}
          />
          {/* Spinning Electric Fan Vector Icon */}
          <g transform="translate(2084, 914)">
            <circle cx={0} cy={0} r={28} fill="#f8fafc" stroke={fanActive ? '#16a34a' : '#94a3b8'} strokeWidth={1.6} />
            <g>
              {fanActive && (
                <animateTransform attributeName="transform" type="rotate" from="0 0 0" to="360 0 0" dur="0.55s" repeatCount="indefinite" />
              )}
              {[0, 90, 180, 270].map((ang) => (
                <ellipse
                  key={`blade-${ang}`}
                  cx={0}
                  cy={-13}
                  rx={5.5}
                  ry={11}
                  fill={fanActive ? '#0284c7' : '#94a3b8'}
                  transform={`rotate(${ang})`}
                />
              ))}
              <circle cx={0} cy={0} r={5} fill="#1e293b" />
            </g>
          </g>
          <text x={2126} y={892} fill="#0f172a" fontSize="12" fontWeight="700">
            Electric Fan (CB1)
          </text>
          <text x={2126} y={910} fill="#475569" fontSize="10" fontFamily="monospace">
            65 W • PF 0.72 Inductive
          </text>
          <text x={2126} y={934} fill={fanActive ? '#15803d' : '#64748b'} fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {fanActive ? `SPINNING (${ct2FanW.toFixed(0)} W)` : 'OFF (Click to toggle)'}
          </text>
        </g>

        <g
          onClick={(e) => {
            e.stopPropagation();
            onToggleLoad('kettle');
          }}
          className="cursor-pointer"
        >
          <rect
            x={2040}
            y={996}
            width={284}
            height={104}
            rx={10}
            fill={kettleActive ? '#fff7ed' : '#ffffff'}
            stroke={kettleActive ? '#ea580c' : '#cbd5e1'}
            strokeWidth={1.6}
          />
          {/* Boiling Kettle Vector Icon */}
          <g transform="translate(2084, 1048)">
            <path d="M -16 20 L -12 -14 L 12 -14 L 16 20 Z" fill="#e2e8f0" stroke="#475569" strokeWidth={1.6} />
            <path d="M 13 -8 C 24 -8, 24 12, 15 12" fill="none" stroke="#475569" strokeWidth={2.4} />
            <rect x={-16} y={18} width={32} height={6} rx={2} fill="#1e293b" />
            <circle cx={0} cy={12} r={3.5} fill={kettleActive ? '#ef4444' : '#94a3b8'} />
            {kettleActive && (
              <path d="M -6 -20 Q -10 -28, -4 -33 M 4 -20 Q 0 -28, 6 -33" fill="none" stroke="#94a3b8" strokeWidth={1.6} strokeLinecap="round">
                <animate attributeName="opacity" values="0.2;0.9;0.2" dur="1.1s" repeatCount="indefinite" />
              </path>
            )}
          </g>
          <text x={2126} y={1026} fill="#0f172a" fontSize="12" fontWeight="700">
            Electric Kettle (CB2)
          </text>
          <text x={2126} y={1044} fill="#475569" fontSize="10" fontFamily="monospace">
            1250 W • PF 1.00 Resistive
          </text>
          <text x={2126} y={1068} fill={kettleActive ? '#c2410c' : '#64748b'} fontSize="10.5" fontWeight="700" fontFamily="monospace">
            {kettleActive ? `HEATING (${ct3KettleW.toFixed(0)} W)` : 'OFF (Click to toggle)'}
          </text>
        </g>

        <g
          onClick={(e) => {
            e.stopPropagation();
            onSelectPart('loads');
          }}
          className="cursor-pointer"
        >
          <rect x={2040} y={1116} width={284} height={36} rx={8} fill="#f8fafc" stroke={selectedPart === 'loads' ? '#0284c7' : '#cbd5e1'} strokeWidth={1.4} />
          <text x={2182} y={1138} textAnchor="middle" fill="#334155" fontSize="10" fontWeight="700">
            True Σ = {res.trueTotalW.toFixed(0)} W | Meter Σ = {res.measuredWTotal.toFixed(0)} W
          </text>
        </g>
      </g>
    </g>
  );
};

