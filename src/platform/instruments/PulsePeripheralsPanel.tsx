import React from 'react';
import { AlertTriangle, CheckCircle2, Cpu, ShieldAlert, Wrench } from 'lucide-react';
import type { PulsePeripheralTelemetry } from '../pulse/pulseTelemetryTypes';

export interface PulsePeripheralsPanelProps {
  telemetry: PulsePeripheralTelemetry;
  simStatus: 'stopped' | 'running' | 'paused' | 'error';
  onTriggerButton: (role: 'up' | 'select' | 'down', pressed: boolean) => void;
  hasLatchedBurn: boolean;
  onRepairBurned: () => void;
}

export const PulsePeripheralsPanel: React.FC<PulsePeripheralsPanelProps> = ({
  telemetry,
  simStatus,
  onTriggerButton,
  hasLatchedBurn,
  onRepairBurned,
}) => {
  const pulseButton = (role: 'up' | 'select' | 'down') => {
    onTriggerButton(role, true);
    setTimeout(() => onTriggerButton(role, false), 140);
  };

  return (
    <div
      data-testid="pulse-peripherals-panel"
      className="flex h-full flex-col gap-2.5 p-3 text-xs"
    >
      {/* Honest Provenance & Emulation Disclaimer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
        <div className="flex items-center gap-1.5 font-semibold">
          <Cpu className="h-3.5 w-3.5 text-amber-700" />
          <span>
            Behavioral ESP32-C5 Firmware Runtime · Driven by live Rust MNA/Transient pin voltages &amp; I²C netlist
          </span>
        </div>
        <span className="rounded border border-amber-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
          IPEM Rev 1.2606.104P: Legacy Unverified
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        {/* Col 1: SH1106 OLED Preview & BB3 Navigation Buttons */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-700">
                SH1106 OLED (0x3C)
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                  telemetry.oled.burned
                    ? 'bg-rose-100 text-rose-800'
                    : telemetry.addressConflict0x3c
                      ? 'bg-amber-100 text-amber-800'
                      : telemetry.oled.powered
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-700'
                }`}
              >
                {telemetry.oled.burned
                  ? 'BURNED'
                  : telemetry.addressConflict0x3c
                    ? '0x3C CLASH'
                    : telemetry.oled.powered
                      ? `PG ${telemetry.oled.page + 1}/4`
                      : simStatus === 'stopped'
                        ? 'STOPPED'
                        : 'OFF'}
              </span>
            </div>

            <div
              data-testid="pulse-oled-screen"
              className={`rounded-lg border px-2.5 py-2 font-mono text-[11px] leading-tight ${
                telemetry.oled.burned
                  ? 'border-rose-700 bg-rose-950 text-rose-300'
                  : telemetry.oled.powered && !telemetry.addressConflict0x3c
                    ? 'border-sky-700 bg-[#081224] text-cyan-300'
                    : telemetry.addressConflict0x3c
                      ? 'border-amber-600 bg-[#1a1305] text-amber-300'
                      : 'border-slate-700 bg-slate-900 text-slate-500'
              }`}
            >
              {telemetry.oled.lines.map((line, i) => (
                <div key={i} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between gap-1.5">
            {(['up', 'select', 'down'] as const).map((role) => (
              <button
                key={role}
                type="button"
                data-testid={`pulse-btn-${role}`}
                onClick={() => pulseButton(role)}
                className="flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-[10.5px] font-bold text-slate-800 hover:border-sky-500 hover:bg-sky-50"
              >
                {role === 'up' ? '▲ UP' : role === 'select' ? '● SEL' : '▼ DOWN'}
              </button>
            ))}
          </div>
        </div>

        {/* Col 2: I2C Bus Arbitrator */}
        <div className="rounded-xl border border-slate-200 bg-white p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-700">
              I²C Bus (SDA/SCL)
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              3V3:{telemetry.vcc3v3.toFixed(2)}V · SDA:{telemetry.sdaVoltage.toFixed(1)}V
            </span>
          </div>
          <div className="space-y-1">
            {telemetry.i2cDevices.map((dev) => (
              <div
                key={dev.id}
                data-i2c-device={dev.id}
                className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-2 py-1 font-mono text-[10.5px]"
              >
                <span className="font-bold text-slate-800">
                  {dev.address} {dev.name}
                </span>
                <span
                  className={`font-bold ${
                    dev.statusText.includes('CLASH') || dev.statusText.includes('BURNED')
                      ? 'text-rose-700'
                      : dev.ack
                        ? 'text-emerald-700'
                        : 'text-amber-700'
                  }`}
                >
                  {dev.statusText}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Col 3: ATM90E36A AC & CT Channels */}
        <div className="rounded-xl border border-slate-200 bg-white p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-700">
              ATM90E36A Metrology
            </span>
            <span className="font-mono text-[10.5px] font-bold text-sky-800">
              {telemetry.atm90.vrms.toFixed(1)} Vrms · {telemetry.atm90.freqHz} Hz
            </span>
          </div>
          <div className="space-y-1.5">
            {(
              [
                ['CT1 MAIN', telemetry.atm90.ct1, 'ct1'],
                ['CT2 FAN (CB1)', telemetry.atm90.ct2, 'ct2'],
                ['CT3 KETTLE (CB2)', telemetry.atm90.ct3, 'ct3'],
              ] as const
            ).map(([label, ch, id]) => (
              <div
                key={id}
                data-atm-channel={id}
                className="flex items-center justify-between rounded border border-slate-100 bg-slate-50 px-2 py-1 font-mono text-[10.5px]"
              >
                <div>
                  <div className="font-bold text-slate-800">{label}</div>
                  <div className="text-[9.5px] text-slate-500">
                    {ch.openSecondaryHazard
                      ? 'UNPLUGGED >100V HAZARD'
                      : `${ch.wiring} · PF ${ch.powerFactor.toFixed(2)}`}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`font-extrabold ${
                      ch.openSecondaryHazard
                        ? 'text-rose-700'
                        : ch.watts < -1
                          ? 'text-amber-700'
                          : 'text-slate-900'
                    }`}
                  >
                    {ch.watts.toFixed(0)} W
                  </div>
                  <div className="text-[9.5px] text-slate-500">
                    {ch.estimatedIrms.toFixed(2)} Arms
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Col 4: Faults, Safety Alerts & Quick Repair */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-2.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-700">
                Safety &amp; Fault Monitor
              </span>
              {hasLatchedBurn && (
                <button
                  type="button"
                  onClick={onRepairBurned}
                  className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                >
                  <Wrench className="h-3 w-3" /> Repair
                </button>
              )}
            </div>

            {telemetry.faults.length === 0 && telemetry.safetyAlerts.length === 0 ? (
              <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[11px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>All protection, I²C &amp; HV interlocks nominal.</span>
              </div>
            ) : (
              <div data-testid="pulse-alerts-list" className="max-h-36 space-y-1 overflow-y-auto">
                {telemetry.safetyAlerts.map((msg, i) => (
                  <div
                    key={`sa-${i}`}
                    className="flex items-start gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10.5px] font-semibold text-rose-900"
                  >
                    <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0 text-rose-600" />
                    <span>{msg}</span>
                  </div>
                ))}
                {telemetry.faults.map((msg, i) => (
                  <div
                    key={`flt-${i}`}
                    className="flex items-start gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-amber-950"
                  >
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" />
                    <span>{msg}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-slate-100 pt-1 text-[10px] text-slate-500">
            <span>CR2032: {telemetry.cr2032Inserted ? 'Present' : 'Missing'}</span>
            <span>BB3 Debounce: {telemetry.buttons.debounceOk ? 'OK' : 'No Caps'}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
