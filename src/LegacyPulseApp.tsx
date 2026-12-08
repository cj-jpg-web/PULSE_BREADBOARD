import { useEffect, useMemo, useState } from 'react';
import { BasisModal } from './components/BasisModal';
import { ComponentPopover, PartId } from './components/ComponentPopover';
import { ScopeDrawer } from './components/ScopeDrawer';
import { SideControlsDrawer } from './components/SideControlsDrawer';
import { getSocketLabel } from './components/sockets';
import { TopSimBar } from './components/TopSimBar';
import { UnifiedCanvas, ViewOptions, ZoomZone } from './components/UnifiedCanvas';
import { BenchWire, createDefaultWires, resolveWiresToCircuit } from './engine/netlist';
import { DEFAULT_SIM_STATE, evaluateCircuit } from './engine/solver';
import { SimFaultState } from './engine/types';

export function LegacyPulseApp() {
  const [state, setState] = useState<SimFaultState>(DEFAULT_SIM_STATE);
  const [wires, setWires] = useState<BenchWire[]>(() => createDefaultWires());
  const [wireColor, setWireColor] = useState<string>('#dc2626');
  const [wireStart, setWireStart] = useState<string | null>(null);
  const [selectedWireId, setSelectedWireId] = useState<string | null>(null);

  const [zoomZone, setZoomZone] = useState<ZoomZone>('all');
  const [zoomResetSeq, setZoomResetSeq] = useState(0);
  const [selectedPart, setSelectedPart] = useState<PartId | null>(null);
  const [viewOpts, setViewOpts] = useState<ViewOptions>({
    showSideControls: false,
    showDiagnostics: false,
    showLabels: true,
    showContinuity: true,
  });
  const [oledPage, setOledPage] = useState(1);
  const [ghostPressed, setGhostPressed] = useState(false);
  const [basisId, setBasisId] = useState<string | null>(null);

  // Netlist Union-Find evaluation merges user copper wiring with component states
  const resolved = useMemo(() => resolveWiresToCircuit(state, wires), [state, wires]);

  const { result: rawResult, damagePatch } = useMemo(
    () => evaluateCircuit(resolved.effectiveState, oledPage, ghostPressed),
    [resolved.effectiveState, oledPage, ghostPressed]
  );

  const result = useMemo(() => {
    const mergedDiags = [...resolved.wireDiagnostics, ...rawResult.diagnostics];
    return { ...rawResult, diagnostics: mergedDiags };
  }, [resolved.wireDiagnostics, rawResult]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedPart(null);
        setWireStart(null);
        setSelectedWireId(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedWireId) {
        setWires((prev) => prev.filter((w) => w.id !== selectedWireId));
        setSelectedWireId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedWireId]);

  useEffect(() => {
    const keys = Object.keys(damagePatch) as (keyof SimFaultState)[];
    if (keys.length === 0) return;
    const needsUpdate = keys.some((k) => state[k] !== damagePatch[k]);
    if (needsUpdate) {
      setState((prev) => ({ ...prev, ...damagePatch }));
    }
  }, [damagePatch, state]);

  useEffect(() => {
    if (state.simRunning && !resolved.effectiveState.rPullupsPresent && result.i2cBusHealthy) {
      const t = setInterval(() => {
        setGhostPressed(true);
        setOledPage((p) => (p % 4) + 1);
        setTimeout(() => setGhostPressed(false), 250);
      }, 1700);
      return () => clearInterval(t);
    }
    setGhostPressed(false);
  }, [state.simRunning, resolved.effectiveState.rPullupsPresent, result.i2cBusHealthy]);

  const patch = (next: Partial<SimFaultState>) =>
    setState((prev) => ({ ...prev, ...next }));

  const repairBurnedParts = () =>
    setState((prev) => ({
      ...prev,
      burnedD17: false,
      burnedAp63203: false,
      burnedOled: false,
      blownF1: false,
      blownFAc: false,
      blownFMainL: false,
      blownFMainN: false,
      f1Intact: true,
      fAcIntact: true,
      fMainLIntact: true,
      fMainNIntact: true,
    }));

  const resetNominal = () => {
    setState({ ...DEFAULT_SIM_STATE, simRunning: true });
    setWires(createDefaultWires());
    setWireStart(null);
    setSelectedWireId(null);
    setSelectedPart(null);
    setOledPage(1);
  };

  const handleStartOrFinishWire = (socketId: string) => {
    if (!wireStart) {
      setWireStart(socketId);
      return;
    }
    if (wireStart === socketId) {
      setWireStart(null);
      return;
    }
    const newWire: BenchWire = {
      id: `user-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      from: wireStart,
      to: socketId,
      color: wireColor,
      width: 3.2,
      kind: 'signal',
    };
    setWires((prev) => [...prev, newWire]);
    setWireStart(null);
  };

  const handleSetWireColor = (color: string) => {
    setWireColor(color);
    if (selectedWireId) {
      setWires((prev) => prev.map((w) => (w.id === selectedWireId ? { ...w, color } : w)));
    }
  };

  const handleDeleteSelectedWire = () => {
    if (!selectedWireId) return;
    setWires((prev) => prev.filter((w) => w.id !== selectedWireId));
    setSelectedWireId(null);
  };

  const handlePressButton = (btn: 'up' | 'select' | 'down') => {
    if (!state.simRunning || !result.i2cBusHealthy) return;
    if (btn === 'down') setOledPage((p) => (p % 4) + 1);
    else if (btn === 'up') setOledPage((p) => ((p - 2 + 4) % 4) + 1);
    else setOledPage(1);
  };

  const handleToggleLoad = (target: 'fan' | 'kettle') => {
    const hasFan = state.loadPreset === 'fan' || state.loadPreset === 'both';
    const hasKettle = state.loadPreset === 'kettle' || state.loadPreset === 'both';
    const nextFan = target === 'fan' ? !hasFan : hasFan;
    const nextKettle = target === 'kettle' ? !hasKettle : hasKettle;
    const nextPreset: SimFaultState['loadPreset'] =
      nextFan && nextKettle ? 'both' : nextFan ? 'fan' : nextKettle ? 'kettle' : 'idle';
    patch({ loadPreset: nextPreset });
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white text-slate-900">
      <TopSimBar
        state={resolved.effectiveState}
        res={result}
        zoomZone={zoomZone}
        viewOpts={viewOpts}
        wireColor={wireColor}
        wireStartLabel={wireStart ? getSocketLabel(wireStart) : null}
        selectedWireId={selectedWireId}
        onSetWireColor={handleSetWireColor}
        onDeleteSelectedWire={handleDeleteSelectedWire}
        onStripWires={() => {
          setWires([]);
          setWireStart(null);
          setSelectedWireId(null);
        }}
        onRestoreWires={() => {
          setWires(createDefaultWires());
          setWireStart(null);
          setSelectedWireId(null);
        }}
        onToggleSim={() => patch({ simRunning: !state.simRunning })}
        onSelectZoom={(z) => {
          setZoomZone(z);
          setZoomResetSeq((s) => s + 1);
        }}
        onSetViewOpts={setViewOpts}
        onRepair={repairBurnedParts}
        onResetNominal={resetNominal}
      />

      <main className="relative flex-1 overflow-hidden">
        <UnifiedCanvas
          state={resolved.effectiveState}
          res={result}
          wires={wires}
          wireColor={wireColor}
          wireStart={wireStart}
          selectedWireId={selectedWireId}
          zoomZone={zoomZone}
          zoomResetSeq={zoomResetSeq}
          selectedPart={selectedPart}
          viewOpts={viewOpts}
          onSelectPart={setSelectedPart}
          onSelectWire={setSelectedWireId}
          onStartOrFinishWire={handleStartOrFinishWire}
          onPressButton={handlePressButton}
          onToggleLoad={handleToggleLoad}
        />

        <ComponentPopover
          partId={selectedPart}
          state={resolved.effectiveState}
          res={result}
          oledPage={oledPage}
          onSetOledPage={setOledPage}
          onPatch={patch}
          onRepair={repairBurnedParts}
          onClose={() => setSelectedPart(null)}
          onShowBasis={setBasisId}
        />

        <SideControlsDrawer
          open={viewOpts.showSideControls}
          state={resolved.effectiveState}
          res={result}
          onClose={() => setViewOpts({ ...viewOpts, showSideControls: false })}
          onPatch={patch}
          onSelectPart={setSelectedPart}
          onShowBasis={setBasisId}
        />
      </main>

      <ScopeDrawer
        open={viewOpts.showDiagnostics}
        state={resolved.effectiveState}
        res={result}
        onClose={() => setViewOpts({ ...viewOpts, showDiagnostics: false })}
        onPatch={patch}
        onResetNominal={resetNominal}
        onShowBasis={setBasisId}
      />

      <BasisModal basisId={basisId} onClose={() => setBasisId(null)} />
    </div>
  );
}

export default LegacyPulseApp;
