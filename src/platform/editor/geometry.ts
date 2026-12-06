import type {
  BreadboardPinMount,
  BreadboardProfileSpec,
  CircuitProjectV1,
  ComponentDefinition,
  PlacedComponentV1,
} from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';

/** 1 grid unit = 2.54 mm (0.1 inch) rendered at 18 SVG world pixels */
export const PITCH_PX = 18;

export const BB_RAIL_ROWS = ['T-', 'T+', 'B+', 'B-'] as const;
export const BB_TOP_ROWS = ['j', 'i', 'h', 'g', 'f'] as const;
export const BB_BOT_ROWS = ['e', 'd', 'c', 'b', 'a'] as const;
export const BB_ALL_ROWS = [
  'T-',
  'T+',
  'j',
  'i',
  'h',
  'g',
  'f',
  'e',
  'd',
  'c',
  'b',
  'a',
  'B+',
  'B-',
] as const;

export const BB_ROW_GRID_Y: Record<string, number> = {
  'T-': 1,
  'T+': 2,
  j: 4,
  i: 5,
  h: 6,
  g: 7,
  f: 8,
  // Center trench occupies grid y = 9..10 -> 3 * 2.54mm = 7.62mm IC straddle
  e: 11,
  d: 12,
  c: 13,
  b: 14,
  a: 15,
  'B+': 17,
  'B-': 18,
};

export interface BreadboardHoleInfo {
  holeId: string;
  row: string;
  col: number;
  x: number;
  y: number;
  groupId: string;
}

export function snapToGridPx(px: number): number {
  return Math.round(px / PITCH_PX) * PITCH_PX;
}

export function rotateGridOffset(
  gx: number,
  gy: number,
  rotationDeg: 0 | 90 | 180 | 270
): { dx: number; dy: number } {
  const norm = (v: number) => (v === 0 ? 0 : v);
  switch (rotationDeg) {
    case 0:
      return { dx: norm(gx), dy: norm(gy) };
    case 90:
      return { dx: norm(-gy), dy: norm(gx) };
    case 180:
      return { dx: norm(-gx), dy: norm(-gy) };
    case 270:
      return { dx: norm(gy), dy: norm(-gx) };
  }
}

export function isBreadboardDefinition(defId: string): boolean {
  return defId === 'core.breadboard_400' || defId === 'core.breadboard_830';
}

export function getDefaultBreadboardProfile(
  definitionId: string,
  railMode?: string
): BreadboardProfileSpec {
  const is830 = definitionId === 'core.breadboard_830';
  const cols = is830 ? 63 : 30;
  const mode = railMode ?? (is830 ? 'center_split' : 'continuous');

  if (mode === 'continuous') {
    return {
      columns: cols,
      railSegmentation: { kind: 'continuous' },
    };
  }
  if (mode === 'center_split') {
    return {
      columns: cols,
      railSegmentation: {
        kind: 'center_split',
        split_after_col: is830 ? 30 : 15,
      },
    };
  }
  if (mode === 'custom_segments') {
    return {
      columns: cols,
      railSegmentation: {
        kind: 'segments',
        ranges: is830
          ? [
              [1, 20],
              [21, 42],
              [43, 63],
            ]
          : [
              [1, 10],
              [11, 20],
              [21, 30],
            ],
      },
    };
  }
  return {
    columns: cols,
    railSegmentation: is830
      ? { kind: 'center_split', split_after_col: 30 }
      : { kind: 'continuous' },
  };
}

export function getEffectiveBreadboardProfile(
  board: PlacedComponentV1
): BreadboardProfileSpec {
  if (board.breadboardProfile) {
    return board.breadboardProfile;
  }
  const railMode =
    typeof board.parameters?.railMode === 'string'
      ? board.parameters.railMode
      : undefined;
  return getDefaultBreadboardProfile(board.definitionId, railMode);
}

/**
 * Mirrors Rust `breadboard_internal_group_for_profile` for exact hole-to-strip/rail mapping.
 * Never uses visual proximity.
 */
export function resolveBreadboardGroupId(
  boardId: string,
  profile: BreadboardProfileSpec,
  holeId: string
): string | null {
  const parts = holeId.split(':');
  if (parts.length !== 2) return null;
  const [row, colStr] = parts;
  if (!/^\d+$/.test(colStr)) return null;
  const col = Number(colStr);
  if (!Number.isInteger(col) || col < 1 || col > profile.columns) return null;

  let baseGroup: string | null = null;
  if (row === 'T-' || row === 'T+' || row === 'B+' || row === 'B-') {
    const seg = profile.railOverrides?.[row] ?? profile.railSegmentation;
    if (seg.kind === 'continuous') {
      baseGroup = `${boardId}:rail:${row}:all`;
    } else if (seg.kind === 'center_split') {
      const splitAfter = seg.split_after_col ?? Math.floor(profile.columns / 2);
      const half = col <= splitAfter ? 'L' : 'R';
      baseGroup = `${boardId}:rail:${row}:${half}`;
    } else if (seg.kind === 'segments' && Array.isArray(seg.ranges)) {
      const idx = seg.ranges.findIndex(([start, end]) => col >= start && col <= end);
      if (idx === -1) return null;
      baseGroup = `${boardId}:rail:${row}:S${idx}`;
    }
  } else if (row === 'j' || row === 'i' || row === 'h' || row === 'g' || row === 'f') {
    baseGroup = `${boardId}:top:${col}`;
  } else if (row === 'e' || row === 'd' || row === 'c' || row === 'b' || row === 'a') {
    baseGroup = `${boardId}:bot:${col}`;
  }

  if (!baseGroup) return null;

  // Apply custom internal groups if defined
  if (profile.customGroups && profile.customGroups.length > 0) {
    for (let gIdx = 0; gIdx < profile.customGroups.length; gIdx++) {
      if (profile.customGroups[gIdx].includes(holeId)) {
        return `${boardId}:custom:${gIdx}`;
      }
    }
  }

  return baseGroup;
}

export function getBreadboardHoleXY(
  board: PlacedComponentV1,
  profile: BreadboardProfileSpec,
  holeId: string
): { x: number; y: number } | null {
  const parts = holeId.split(':');
  if (parts.length !== 2) return null;
  const [row, colStr] = parts;
  if (!/^\d+$/.test(colStr)) return null;
  const col = Number(colStr);
  if (col < 1 || col > profile.columns) return null;
  const gy = BB_ROW_GRID_Y[row];
  if (gy === undefined) return null;

  const gx = col + 1;
  const { dx, dy } = rotateGridOffset(gx, gy, board.rotationDeg);
  return {
    x: board.x + dx * PITCH_PX,
    y: board.y + dy * PITCH_PX,
  };
}

export function getBreadboardHoles(
  board: PlacedComponentV1,
  profile = getEffectiveBreadboardProfile(board)
): BreadboardHoleInfo[] {
  const holes: BreadboardHoleInfo[] = [];
  for (const row of BB_ALL_ROWS) {
    for (let col = 1; col <= profile.columns; col++) {
      const holeId = `${row}:${col}`;
      const pos = getBreadboardHoleXY(board, profile, holeId);
      const groupId = resolveBreadboardGroupId(board.instanceId, profile, holeId);
      if (pos && groupId) {
        holes.push({
          holeId,
          row,
          col,
          x: pos.x,
          y: pos.y,
          groupId,
        });
      }
    }
  }
  return holes;
}

export function getComponentPinWorldXY(
  instance: PlacedComponentV1,
  def: ComponentDefinition,
  pinId: string
): { x: number; y: number } | null {
  if (isBreadboardDefinition(def.id)) {
    const profile = getEffectiveBreadboardProfile(instance);
    return getBreadboardHoleXY(instance, profile, pinId);
  }
  const pin = def.footprint.pins.find((p) => p.id === pinId);
  if (!pin) return null;
  const { dx, dy } = rotateGridOffset(pin.x, pin.y, instance.rotationDeg);
  return {
    x: instance.x + dx * PITCH_PX,
    y: instance.y + dy * PITCH_PX,
  };
}

/**
 * Computes exact breadboard pin mounts when ALL breadboard-snappable pins of a component
 * land directly onto valid holes of a single breadboard. Returns `undefined` otherwise so
 * lifted, rotated-off-grid, or partially overlapping parts never retain stale hole mounts.
 */
export function computePinMounts(
  instance: PlacedComponentV1,
  def: ComponentDefinition,
  breadboards: PlacedComponentV1[]
): Record<string, BreadboardPinMount> | undefined {
  if (isBreadboardDefinition(def.id)) return undefined;
  const snapPins = def.footprint.pins.filter((p) => p.breadboardSnap);
  if (snapPins.length === 0) return undefined;

  for (const board of breadboards) {
    const profile = getEffectiveBreadboardProfile(board);
    const holes = getBreadboardHoles(board, profile);
    const mounts: Record<string, BreadboardPinMount> = {};
    let allMatched = true;

    for (const pin of snapPins) {
      const world = getComponentPinWorldXY(instance, def, pin.id);
      if (!world) {
        allMatched = false;
        break;
      }
      const match = holes.find(
        (h) => Math.abs(h.x - world.x) <= 2 && Math.abs(h.y - world.y) <= 2
      );
      if (!match) {
        allMatched = false;
        break;
      }
      mounts[pin.id] = {
        boardInstanceId: board.instanceId,
        holeId: match.holeId,
      };
    }

    if (allMatched) {
      return mounts;
    }
  }

  return undefined;
}

/**
 * Recomputes explicit breadboard mounts deterministically across every placed component
 * after any component or breadboard move, rotation, or deletion.
 */
export function reconcileProjectMounts(
  project: CircuitProjectV1,
  registry: ComponentRegistry
): CircuitProjectV1 {
  const breadboards = project.components.filter((c) =>
    isBreadboardDefinition(c.definitionId)
  );
  const nextComponents = project.components.map((comp) => {
    const def = registry.get(comp.definitionId);
    if (!def || isBreadboardDefinition(comp.definitionId)) {
      return comp;
    }
    const mounts = computePinMounts(comp, def, breadboards);
    return {
      ...comp,
      pinMounts: mounts,
    };
  });

  return {
    ...project,
    components: nextComponents,
  };
}
