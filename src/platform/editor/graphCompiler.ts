import type {
  CircuitProjectV1,
  ComponentDefinition,
  PlacedComponentV1,
  WireConnectionV1,
} from '../schema/types';
import type { ComponentRegistry } from '../registry/ComponentRegistry';
import type {
  BreadboardProfileInput,
  CircuitComponentInput,
  CircuitGraphInput,
  CircuitWireInput,
  RailSegmentationInput,
} from '../sim/protocol';
import {
  getEffectiveBreadboardProfile,
  isBreadboardDefinition,
  resolveBreadboardGroupId,
} from './geometry';
import {
  PULSE_GND_REF_ID,
  expandPulseComponent,
  isPulseExpandedPrimitive,
} from '../pulse/pulseGraphExpander';

export interface GraphCompileIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  componentInstanceId?: string;
  wireId?: string;
}

export interface GraphCompileResult {
  ok: boolean;
  graph: CircuitGraphInput | null;
  errors: GraphCompileIssue[];
  warnings: GraphCompileIssue[];
}

function toRustRailSegmentation(
  seg: NonNullable<PlacedComponentV1['breadboardProfile']>['railSegmentation']
): RailSegmentationInput {
  if (seg.kind === 'continuous') return { kind: 'continuous' };
  if (seg.kind === 'center_split') {
    return { kind: 'center_split', split_after_col: seg.split_after_col ?? 15 };
  }
  return { kind: 'segments', ranges: seg.ranges ?? [] };
}

function toRustBreadboardProfile(comp: PlacedComponentV1): BreadboardProfileInput {
  const prof = getEffectiveBreadboardProfile(comp);
  const railOverrides: Record<string, RailSegmentationInput> | undefined =
    prof.railOverrides
      ? Object.fromEntries(
          Object.entries(prof.railOverrides).map(([row, seg]) => [
            row,
            toRustRailSegmentation(seg),
          ])
        )
      : undefined;
  return {
    columns: prof.columns,
    railSegmentation: toRustRailSegmentation(prof.railSegmentation),
    railOverrides,
    customGroups: prof.customGroups,
  };
}

function mapComponentToRust(
  comp: PlacedComponentV1,
  def: ComponentDefinition
): CircuitComponentInput {
  const p = { ...def.parameters.reduce<Record<string, unknown>>((acc, s) => {
    acc[s.key] = s.defaultValue;
    return acc;
  }, {}), ...comp.parameters };

  switch (def.electrical.primitiveKind) {
    case 'breadboard':
      return {
        id: comp.instanceId,
        kind: {
          type: 'breadboard',
          kind: comp.definitionId === 'core.breadboard_830' ? 'bb830' : 'bb400',
          profile: toRustBreadboardProfile(comp),
        },
      };
    case 'ground':
      return { id: comp.instanceId, kind: { type: 'ground' } };
    case 'voltage_source': {
      const esr = Number(p.internalResistanceOhms ?? 0);
      return {
        id: comp.instanceId,
        kind: {
          type: 'voltage_source',
          voltage_v: Number(p.voltageV),
          internal_resistance_ohms: esr > 0 ? esr : null,
        },
      };
    }
    case 'resistor':
      return {
        id: comp.instanceId,
        kind: { type: 'resistor', resistance_ohms: Number(p.resistanceOhms) },
      };
    case 'potentiometer':
      return {
        id: comp.instanceId,
        kind: {
          type: 'potentiometer',
          total_resistance_ohms: Number(p.totalResistanceOhms),
          wiper_position: Number(p.wiperPosition),
          end_resistance_ohms: Number(p.endResistanceOhms ?? 0.001),
        },
      };
    case 'capacitor':
      return {
        id: comp.instanceId,
        kind: {
          type: 'capacitor',
          capacitance_f: Number(p.capacitanceF),
          initial_voltage_v: Number(p.initialVoltageV ?? 0),
        },
      };
    case 'diode':
    case 'zener_diode':
    case 'tvs_diode': {
      const bvRaw = p.bvV;
      const bvVal =
        bvRaw === null || bvRaw === undefined || bvRaw === ''
          ? null
          : Number(bvRaw);
      const isTvsBi =
        def.electrical.primitiveKind === 'tvs_diode' &&
        String(p.polarityMode ?? 'bidirectional') === 'bidirectional';
      return {
        id: comp.instanceId,
        kind: {
          type:
            def.electrical.primitiveKind === 'zener_diode'
              ? 'zener_diode'
              : def.electrical.primitiveKind === 'tvs_diode'
                ? 'tvs_diode'
                : 'diode',
          params: {
            isA: Number(p.isA),
            n: Number(p.n),
            vtV: Number(p.vtV),
            rsOhms: Number(p.rsOhms),
            gMin: Number(p.gMin),
            gLeakS: Number(p.gLeakS ?? 0),
            bvV: bvVal,
            ibvA: Number(p.ibvA ?? 1e-3),
            nbv: Number(p.nbv ?? 1.0),
            bidirectional: isTvsBi,
          },
        },
      };
    }
    case 'npn_bjt':
    case 'pnp_bjt':
      return {
        id: comp.instanceId,
        kind: {
          type: 'bjt',
          params: {
            polarity: def.electrical.primitiveKind === 'pnp_bjt' ? 'pnp' : 'npn',
            isA: Number(p.isA),
            betaF: Number(p.betaF),
            betaR: Number(p.betaR),
            nf: Number(p.nf ?? 1.0),
            nr: Number(p.nr ?? 1.0),
            vtV: Number(p.vtV ?? 0.02585),
            rcOhms: Number(p.rcOhms ?? 1.0),
            rbOhms: Number(p.rbOhms ?? 10.0),
            reOhms: Number(p.reOhms ?? 0.5),
            gLeakS: Number(p.gLeakS ?? 0.0),
            gMin: Number(p.gMin ?? 1e-12),
          },
        },
      };
    case 'nmos':
    case 'pmos':
      return {
        id: comp.instanceId,
        kind: {
          type: 'mosfet',
          params: {
            polarity: def.electrical.primitiveKind === 'pmos' ? 'pmos' : 'nmos',
            vthV: Number(p.vthV),
            kpAPerV2: Number(p.kpAPerV2),
            lambdaPerV: Number(p.lambdaPerV ?? 0.02),
            gammaVSqrt: Number(p.gammaVSqrt ?? 0.0),
            phiV: Number(p.phiV ?? 0.6),
            rdOhms: Number(p.rdOhms ?? 0.05),
            rsOhms: Number(p.rsOhms ?? 0.05),
            gGateLeakS: Number(p.gGateLeakS ?? 1e-12),
            gMin: Number(p.gMin ?? 1e-12),
            bodyTiedToSource: true,
            bodyDiode: {
              isA: Number(p.bdIsA ?? 1e-12),
              n: 1.5,
              vtV: 0.02585,
              rsOhms: 0.2,
              gMin: 1e-12,
              gLeakS: 1e-9,
              bvV: p.bdBvV !== undefined && p.bdBvV !== null ? Number(p.bdBvV) : 60.0,
              ibvA: 1e-3,
              nbv: 1.0,
              bidirectional: false,
            },
          },
        },
      };
    case 'led':
      return {
        id: comp.instanceId,
        kind: {
          type: 'led',
          params: {
            isA: Number(p.isA),
            n: Number(p.n),
            vtV: Number(p.vtV),
            rsOhms: Number(p.rsOhms),
            gMin: Number(p.gMin),
          },
        },
      };
    case 'spst_switch':
      return {
        id: comp.instanceId,
        kind: {
          type: 'spst_switch',
          closed: Boolean(p.closed),
          r_on_ohms: Number(p.rOnOhms ?? 0.01),
        },
      };
    case 'push_button':
      return {
        id: comp.instanceId,
        kind: {
          type: 'push_button',
          pressed: Boolean(p.pressed),
          r_on_ohms: Number(p.rOnOhms ?? 0.05),
        },
      };
    default:
      throw new Error(
        `Unsupported primitiveKind '${def.electrical.primitiveKind}' for '${comp.definitionId}'.`
      );
  }
}

function validateEndpoint(
  endpoint: WireConnectionV1['from'],
  compMap: Map<string, PlacedComponentV1>,
  registry: ComponentRegistry
): string | null {
  const comp = compMap.get(endpoint.componentInstanceId);
  if (!comp) {
    return `Endpoint references missing component '${endpoint.componentInstanceId}'.`;
  }
  const def = registry.get(comp.definitionId);
  if (!def) {
    return `Endpoint references unknown definition '${comp.definitionId}'.`;
  }

  if (isBreadboardDefinition(comp.definitionId)) {
    const profile = getEffectiveBreadboardProfile(comp);
    if (!resolveBreadboardGroupId(comp.instanceId, profile, endpoint.pinId)) {
      return `Invalid breadboard hole '${endpoint.pinId}' on board '${comp.instanceId}'.`;
    }
    return null;
  }

  const hasPin = def.footprint.pins.some((p) => p.id === endpoint.pinId);
  if (!hasPin) {
    return `Component '${comp.instanceId}' (${comp.definitionId}) has no pin '${endpoint.pinId}'.`;
  }
  return null;
}

/**
 * Pure, deterministic translator from `CircuitProjectV1` + `ComponentRegistry` to the
 * authoritative Rust `CircuitGraphInput`. Never infers connections from visual proximity
 * and never calculates voltage/current in TypeScript.
 */
export function compileProjectToCircuitGraph(
  project: CircuitProjectV1,
  registry: ComponentRegistry
): GraphCompileResult {
  const errors: GraphCompileIssue[] = [];
  const warnings: GraphCompileIssue[] = [];

  const compMap = new Map<string, PlacedComponentV1>();
  for (const comp of project.components) {
    if (!comp.instanceId || comp.instanceId.trim().length === 0) {
      errors.push({
        severity: 'error',
        code: 'invalid_component_id',
        message: 'Placed component is missing instanceId.',
      });
      continue;
    }
    if (compMap.has(comp.instanceId)) {
      errors.push({
        severity: 'error',
        code: 'duplicate_component_id',
        message: `Duplicate component instanceId '${comp.instanceId}'.`,
        componentInstanceId: comp.instanceId,
      });
      continue;
    }
    const def = registry.get(comp.definitionId);
    if (!def) {
      errors.push({
        severity: 'error',
        code: 'unknown_definition',
        message: `Unknown component definition '${comp.definitionId}'.`,
        componentInstanceId: comp.instanceId,
      });
      continue;
    }
    if (def.electrical.primitiveKind === 'wire_tool') {
      errors.push({
        severity: 'error',
        code: 'non_placeable_tool',
        message: `'${comp.definitionId}' is a wiring tool and cannot be placed as a circuit component.`,
        componentInstanceId: comp.instanceId,
      });
      continue;
    }

    const paramCheck = registry.validateParameters(comp.definitionId, comp.parameters);
    if (!paramCheck.ok) {
      for (const msg of paramCheck.errors) {
        errors.push({
          severity: 'error',
          code: 'invalid_parameter',
          message: `${comp.instanceId}: ${msg}`,
          componentInstanceId: comp.instanceId,
        });
      }
      continue;
    }

    compMap.set(comp.instanceId, comp);
  }

  // Deterministic sorted order by instanceId
  const sortedComps = Array.from(compMap.values()).sort((a, b) =>
    a.instanceId.localeCompare(b.instanceId)
  );

  const rustComponents: CircuitComponentInput[] = [];
  const rustWires: CircuitWireInput[] = [];
  let needsPulseGndRef = false;

  for (const comp of sortedComps) {
    const def = registry.require(comp.definitionId);
    if (isPulseExpandedPrimitive(def)) {
      needsPulseGndRef = true;
      const expanded = expandPulseComponent(comp, def);
      rustComponents.push(...expanded.components);
      rustWires.push(...expanded.wires);
    } else {
      rustComponents.push(mapComponentToRust(comp, def));
    }
  }

  if (needsPulseGndRef) {
    rustComponents.push({ id: PULSE_GND_REF_ID, kind: { type: 'ground' } });
  }

  // 1. Explicit breadboard pinMounts -> deterministic ideal insertion wires
  for (const comp of sortedComps) {
    if (!comp.pinMounts) continue;
    const def = registry.require(comp.definitionId);
    const mountEntries = Object.entries(comp.pinMounts).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    for (const [pinId, mount] of mountEntries) {
      if (!def.footprint.pins.some((p) => p.id === pinId)) {
        errors.push({
          severity: 'error',
          code: 'invalid_mount_pin',
          message: `Mounted pin '${pinId}' does not exist on '${comp.instanceId}'.`,
          componentInstanceId: comp.instanceId,
        });
        continue;
      }
      const board = compMap.get(mount.boardInstanceId);
      if (!board || !isBreadboardDefinition(board.definitionId)) {
        errors.push({
          severity: 'error',
          code: 'invalid_mount_board',
          message: `Mount on '${comp.instanceId}:${pinId}' references missing breadboard '${mount.boardInstanceId}'.`,
          componentInstanceId: comp.instanceId,
        });
        continue;
      }
      const profile = getEffectiveBreadboardProfile(board);
      if (!resolveBreadboardGroupId(board.instanceId, profile, mount.holeId)) {
        errors.push({
          severity: 'error',
          code: 'invalid_mount_hole',
          message: `Mount hole '${mount.holeId}' is invalid on breadboard '${board.instanceId}'.`,
          componentInstanceId: comp.instanceId,
        });
        continue;
      }

      rustWires.push({
        id: `__mount:${comp.instanceId}:${pinId}`,
        from: { componentId: comp.instanceId, pinId },
        to: { componentId: mount.boardInstanceId, pinId: mount.holeId },
        kind: { kind: 'ideal' },
      });
    }
  }

  // 2. Explicit user wire connections (sorted deterministically by wire id)
  const seenWireIds = new Set<string>();
  const sortedWires = [...project.connections].sort((a, b) => a.id.localeCompare(b.id));

  for (const w of sortedWires) {
    if (!w.id || seenWireIds.has(w.id)) {
      errors.push({
        severity: 'error',
        code: 'invalid_wire_id',
        message: `Wire has missing or duplicate id '${w.id}'.`,
        wireId: w.id,
      });
      continue;
    }
    seenWireIds.add(w.id);

    const fromErr = validateEndpoint(w.from, compMap, registry);
    if (fromErr) {
      errors.push({
        severity: 'error',
        code: 'invalid_wire_endpoint',
        message: `Wire '${w.id}' from: ${fromErr}`,
        wireId: w.id,
      });
      continue;
    }

    const toErr = validateEndpoint(w.to, compMap, registry);
    if (toErr) {
      errors.push({
        severity: 'error',
        code: 'invalid_wire_endpoint',
        message: `Wire '${w.id}' to: ${toErr}`,
        wireId: w.id,
      });
      continue;
    }

    if (
      w.from.componentInstanceId === w.to.componentInstanceId &&
      w.from.pinId === w.to.pinId
    ) {
      errors.push({
        severity: 'error',
        code: 'self_loop_wire',
        message: `Wire '${w.id}' connects a terminal to itself (${w.from.componentInstanceId}:${w.from.pinId}).`,
        wireId: w.id,
      });
      continue;
    }

    const kind = w.wireKind ?? 'ideal';
    if (kind === 'resistive') {
      const rWire = w.resistanceOhms ?? 0.05;
      if (!Number.isFinite(rWire) || rWire <= 0) {
        errors.push({
          severity: 'error',
          code: 'invalid_wire_resistance',
          message: `Resistive wire '${w.id}' requires resistanceOhms > 0.`,
          wireId: w.id,
        });
        continue;
      }
      rustWires.push({
        id: w.id,
        from: { componentId: w.from.componentInstanceId, pinId: w.from.pinId },
        to: { componentId: w.to.componentInstanceId, pinId: w.to.pinId },
        kind: { kind: 'resistive', resistance_ohms: rWire },
      });
    } else if (kind === 'current_probe') {
      rustWires.push({
        id: w.id,
        from: { componentId: w.from.componentInstanceId, pinId: w.from.pinId },
        to: { componentId: w.to.componentInstanceId, pinId: w.to.pinId },
        kind: { kind: 'current_probe' },
      });
    } else {
      rustWires.push({
        id: w.id,
        from: { componentId: w.from.componentInstanceId, pinId: w.from.pinId },
        to: { componentId: w.to.componentInstanceId, pinId: w.to.pinId },
        kind: { kind: 'ideal' },
      });
    }
  }

  return {
    ok: errors.length === 0,
    graph: errors.length === 0 ? { components: rustComponents, wires: rustWires } : null,
    errors,
    warnings,
  };
}
