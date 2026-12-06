import { describe, expect, it } from 'vitest';
import { createDefaultRegistry } from '../platform/registry';
import {
  PITCH_PX,
  computePinMounts,
  getBreadboardHoleXY,
  getBreadboardHoles,
  getComponentPinWorldXY,
  getDefaultBreadboardProfile,
  reconcileProjectMounts,
  resolveBreadboardGroupId,
  rotateGridOffset,
  snapToGridPx,
} from '../platform/editor/geometry';
import { PROJECT_SCHEMA_VERSION, type CircuitProjectV1, type PlacedComponentV1 } from '../platform/schema/types';

describe('Breadboard geometry, rail profiles, and snapping', () => {
  const reg = createDefaultRegistry();

  it('maps 400-pt 5-hole strips, center trench isolation, and continuous rails', () => {
    const prof400 = getDefaultBreadboardProfile('core.breadboard_400', 'continuous');
    expect(prof400.columns).toBe(30);

    // Same top 5-hole column
    expect(resolveBreadboardGroupId('bb1', prof400, 'j:5')).toBe(
      resolveBreadboardGroupId('bb1', prof400, 'f:5')
    );
    // Center trench isolates f:5 from e:5
    expect(resolveBreadboardGroupId('bb1', prof400, 'f:5')).not.toBe(
      resolveBreadboardGroupId('bb1', prof400, 'e:5')
    );
    // Continuous rails across cols 1..30
    expect(resolveBreadboardGroupId('bb1', prof400, 'T+:1')).toBe(
      resolveBreadboardGroupId('bb1', prof400, 'T+:30')
    );
  });

  it('maps 830-pt split rails and custom segmented rails', () => {
    const prof830 = getDefaultBreadboardProfile('core.breadboard_830', 'center_split');
    expect(prof830.columns).toBe(63);
    expect(resolveBreadboardGroupId('bb2', prof830, 'T+:10')).not.toBe(
      resolveBreadboardGroupId('bb2', prof830, 'T+:40')
    );

    const profSeg = getDefaultBreadboardProfile('core.breadboard_400', 'custom_segments');
    expect(resolveBreadboardGroupId('bb1', profSeg, 'T+:5')).toBe(
      resolveBreadboardGroupId('bb1', profSeg, 'T+:10')
    );
    expect(resolveBreadboardGroupId('bb1', profSeg, 'T+:5')).not.toBe(
      resolveBreadboardGroupId('bb1', profSeg, 'T+:15')
    );
    expect(resolveBreadboardGroupId('bb1', profSeg, 'T+:15')).not.toBe(
      resolveBreadboardGroupId('bb1', profSeg, 'T+:25')
    );
  });

  it('generates exact 400-pt (420 holes) and 830-pt (882 holes) physical layouts', () => {
    const bb400: PlacedComponentV1 = {
      instanceId: 'bb1',
      definitionId: 'core.breadboard_400',
      x: 0,
      y: 0,
      rotationDeg: 0,
      parameters: { railMode: 'continuous' },
    };
    const bb830: PlacedComponentV1 = {
      ...bb400,
      instanceId: 'bb2',
      definitionId: 'core.breadboard_830',
      parameters: { railMode: 'center_split' },
    };
    // 14 rows (4 rails + 10 strips) * 30 cols = 420 holes; * 63 cols = 882 holes
    expect(getBreadboardHoles(bb400)).toHaveLength(420);
    expect(getBreadboardHoles(bb830)).toHaveLength(882);
  });

  it('transforms pin coordinates under 90-degree rotation and grid snapping', () => {
    expect(snapToGridPx(26)).toBe(18);
    expect(snapToGridPx(28)).toBe(36);
    expect(rotateGridOffset(4, 0, 90)).toEqual({ dx: 0, dy: 4 });
    expect(rotateGridOffset(4, 0, 180)).toEqual({ dx: -4, dy: 0 });
    expect(rotateGridOffset(4, 0, 270)).toEqual({ dx: 0, dy: -4 });

    const rDef = reg.require('core.resistor');
    const r: PlacedComponentV1 = {
      instanceId: 'r1',
      definitionId: 'core.resistor',
      x: 180,
      y: 180,
      rotationDeg: 90,
      parameters: { resistanceOhms: 220 },
    };
    expect(getComponentPinWorldXY(r, rDef, 'a')).toEqual({ x: 180, y: 180 });
    expect(getComponentPinWorldXY(r, rDef, 'b')).toEqual({ x: 180, y: 180 + 4 * PITCH_PX });
  });

  it('snaps pins onto breadboard holes and clears stale mounts when moved off-board', () => {
    const bb1: PlacedComponentV1 = {
      instanceId: 'bb1',
      definitionId: 'core.breadboard_400',
      x: 180,
      y: 180,
      rotationDeg: 0,
      parameters: { railMode: 'continuous' },
    };
    const hole5j = getBreadboardHoleXY(bb1, getDefaultBreadboardProfile('core.breadboard_400'), 'j:5')!;
    const rDef = reg.require('core.resistor');
    const rMounted: PlacedComponentV1 = {
      instanceId: 'r1',
      definitionId: 'core.resistor',
      x: hole5j.x,
      y: hole5j.y,
      rotationDeg: 0,
      parameters: { resistanceOhms: 220 },
    };

    const mounts = computePinMounts(rMounted, rDef, [bb1]);
    expect(mounts).toEqual({
      a: { boardInstanceId: 'bb1', holeId: 'j:5' },
      b: { boardInstanceId: 'bb1', holeId: 'j:9' },
    });

    // Move resistor away from breadboard -> mounts MUST be cleared cleanly
    const proj: CircuitProjectV1 = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: 'p1',
      name: 'Mount Reconcile',
      components: [bb1, { ...rMounted, x: 0, y: 0, pinMounts: mounts }],
      connections: [],
      simulationSettings: { mode: 'dc', timestepUs: 1000 },
    };
    const reconciled = reconcileProjectMounts(proj, reg);
    expect(reconciled.components[1].pinMounts).toBeUndefined();
  });
});
