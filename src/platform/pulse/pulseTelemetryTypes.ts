export interface I2cDeviceStatus {
  id: 'oled' | 'pcf' | 'ds3231' | 'tmp102' | 'ads1115';
  name: string;
  address: string;
  onBus: boolean;
  powered: boolean;
  ack: boolean;
  statusText: string;
}

export interface Atm90ChannelTelemetry {
  ctType: 'sct_013_000' | 'sct_1v_wrong';
  wiring: 'l_only' | 'l_plus_n' | 'reversed' | 'unplugged_live';
  secondaryVrms: number;
  estimatedIrms: number;
  watts: number;
  powerFactor: number;
  openSecondaryHazard: boolean;
}

export interface PulsePeripheralTelemetry {
  firmwareModel: 'behavioral_esp32_c5';
  ipemPowered3v3: boolean;
  ipemPowered5v: boolean;
  vcc3v3: number;
  vcc5v: number;
  i2cBusHealthy: boolean;
  sdaVoltage: number;
  sclVoltage: number;
  addressConflict0x3c: boolean;
  conflictDetail: string | null;
  i2cDevices: I2cDeviceStatus[];
  oled: {
    powered: boolean;
    burned: boolean;
    page: number;
    pageTitle: string;
    lines: string[];
  };
  buttons: {
    upPressed: boolean;
    selectPressed: boolean;
    downPressed: boolean;
    missingPullups: string[];
    debounceOk: boolean;
  };
  atm90: {
    active: boolean;
    vrms: number;
    freqHz: number;
    ct1: Atm90ChannelTelemetry;
    ct2: Atm90ChannelTelemetry;
    ct3: Atm90ChannelTelemetry;
  };
  cr2032Inserted: boolean;
  rtcRetained: boolean;
  safetyAlerts: string[];
  faults: string[];
}
