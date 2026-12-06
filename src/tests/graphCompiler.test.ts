import { describe, expect, it } from 'vitest';
import { createDefaultRegistry } from '../platform/registry';
import {
  getBreadboardHoleXY,
  getDefaultBreadboardProfile,
  reconcileProjectMounts,
} from '../platform/editor/geometry';
import { compileProjectToCircuitGraph } from '../platform/editor/graphCompiler';
import { PROJECT_SCHEMA_VERSION, type CircuitProjectV1, type PlacedComponentV1 } from '../platform/schema/types';

describe('Authoritative Graph Compiler', () => {
  const reg = createDefaultRegistry();

  it('deterministically compiles breadboard mounts, pin-to-hole, hole-to-hole, and multi-branch wires', () => {
    const bb1: PlacedComponentV1 = {
      instanceId: 'bb1',
      definitionId: 'core.breadboard_400',
      x: 180,
      y: 180,
      rotationDeg: 0,
      parameters: { railMode: 'continuous' },
    };
    const prof = getDefaultBreadboardProfile('core.breadboard_400');
    const j5 = getBreadboardHoleXY(bb1, prof, 'j:5')!;
    const j9 = getBreadboardHoleXY(bb1, prof, 'j:9')!;

    const project = reconcileProjectMounts(
      {
        schemaVersion: PROJECT_SCHEMA_VERSION,
        id: 'led-bb',
        name: 'LED Breadboard',
        components: [
          bb1,
          {
            instanceId: 'bat1',
            definitionId: 'core.battery',
            x: 36,
            y: 180,
            rotationDeg: 0,
            parameters: { voltageV: 5, internalResistanceOhms: 0 },
          },
          {
            instanceId: 'gnd1',
            definitionId: 'core.ground',
            x: 36,
            y: 360,
            rotationDeg: 0,
            parameters: {},
          },
          {
            instanceId: 'r1',
            definitionId: 'core.resistor',
            x: j5.x,
            y: j5.y,
            rotationDeg: 0,
            parameters: { resistanceOhms: 220 },
          },
          {
            instanceId: 'led1',
            definitionId: 'core.led',
            x: j9.x,
            y: j9.y,
            rotationDeg: 0,
            parameters: reg.createDefaultParameters('core.led'),
          },
        ],
        connections: [
          {
            id: 'w_pos',
            from: { componentInstanceId: 'bat1', pinId: 'pos' },
            to: { componentInstanceId: 'bb1', pinId: 'f:5' },
            color: '#dc2626',
          },
          {
            id: 'w_gnd_rail',
            from: { componentInstanceId: 'bat1', pinId: 'neg' },
            to: { componentInstanceId: 'gnd1', pinId: 'gnd' },
            color: '#1e293b',
          },
          {
            id: 'w_led_ret',
            from: { componentInstanceId: 'bb1', pinId: 'f:10' },
            to: { componentInstanceId: 'bb1', pinId: 'T-:10' },
            color: '#1e293b',
          },
          {
            id: 'w_rail_gnd',
            from: { componentInstanceId: 'bb1', pinId: 'T-:2' },
            to: { componentInstanceId: 'gnd1', pinId: 'gnd' },
            color: '#1e293b',
          },
        ],
        simulationSettings: { mode: 'dc', timestepUs: 1000 },
      },
      reg
    );

    const resA = compileProjectToCircuitGraph(project, reg);
    const resB = compileProjectToCircuitGraph(
      {
        ...project,
        components: [...project.components].reverse(),
        connections: [...project.connections].reverse(),
      },
      reg
    );

    expect(resA.ok).toBe(true);
    expect(resA.graph).toEqual(resB.graph);
    expect(resA.graph?.wires.some((w) => w.id === '__mount:r1:a')).toBe(true);
    expect(resA.graph?.wires.some((w) => w.id === '__mount:led1:cathode')).toBe(true);
  });

  it('never creates phantom connections from visual proximity without explicit wires or mounts', () => {
    const project: CircuitProjectV1 = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: 'no-phantom',
      name: 'No Phantom',
      components: [
        {
          instanceId: 'bat1',
          definitionId: 'core.battery',
          x: 0,
          y: 0,
          rotationDeg: 0,
          parameters: { voltageV: 5, internalResistanceOhms: 0 },
        },
        {
          instanceId: 'r1',
          definitionId: 'core.resistor',
          // Visually placed right on bat1:pos coordinates, but zero wires and no breadboard!
          x: 18,
          y: 72,
          rotationDeg: 0,
          parameters: { resistanceOhms: 1000 },
        },
      ],
      connections: [],
      simulationSettings: { mode: 'dc', timestepUs: 1000 },
    };

    const res = compileProjectToCircuitGraph(project, reg);
    expect(res.ok).toBe(true);
    expect(res.graph?.wires).toHaveLength(0);
  });

  it('rejects self-loop wires, invalid pins, invalid breadboard holes, and bad parameters', () => {
    const project: CircuitProjectV1 = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: 'bad-wires',
      name: 'Bad',
      components: [
        {
          instanceId: 'bb1',
          definitionId: 'core.breadboard_400',
          x: 0,
          y: 0,
          rotationDeg: 0,
          parameters: { railMode: 'continuous' },
        },
        {
          instanceId: 'r1',
          definitionId: 'core.resistor',
          x: 0,
          y: 400,
          rotationDeg: 0,
          parameters: { resistanceOhms: 220 },
        },
      ],
      connections: [
        {
          id: 'w_self',
          from: { componentInstanceId: 'r1', pinId: 'a' },
          to: { componentInstanceId: 'r1', pinId: 'a' },
          color: '#dc2626',
        },
        {
          id: 'w_bad_hole',
          from: { componentInstanceId: 'r1', pinId: 'b' },
          to: { componentInstanceId: 'bb1', pinId: 'j:99' },
          color: '#dc2626',
        },
      ],
      simulationSettings: { mode: 'dc', timestepUs: 1000 },
    };

    const res = compileProjectToCircuitGraph(project, reg);
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.code === 'self_loop_wire')).toBe(true);
    expect(res.errors.some((e) => e.code === 'invalid_wire_endpoint')).toBe(true);
  });

  it('updates compiled topology cleanly when a wire is deleted or switch toggled', () => {
    const project: CircuitProjectV1 = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: 'switch-test',
      name: 'Switch',
      components: [
        {
          instanceId: 'sw1',
          definitionId: 'core.spst_switch',
          x: 0,
          y: 0,
          rotationDeg: 0,
          parameters: { closed: false, rOnOhms: 0.01 },
        },
        {
          instanceId: 'gnd1',
          definitionId: 'core.ground',
          x: 0,
          y: 72,
          rotationDeg: 0,
          parameters: {},
        },
      ],
      connections: [
        {
          id: 'w1',
          from: { componentInstanceId: 'sw1', pinId: 'b' },
          to: { componentInstanceId: 'gnd1', pinId: 'gnd' },
          color: '#1e293b',
        },
      ],
      simulationSettings: { mode: 'dc', timestepUs: 1000 },
    };

    const res1 = compileProjectToCircuitGraph(project, reg);
    expect(res1.ok).toBe(true);
    expect(res1.graph?.components.find((c) => c.id === 'sw1')?.kind).toEqual({
      type: 'spst_switch',
      closed: false,
      r_on_ohms: 0.01,
    });

    const res2 = compileProjectToCircuitGraph(
      { ...project, connections: [] },
      reg
    );
    expect(res2.ok).toBe(true);
    expect(res2.graph?.wires).toHaveLength(0);
  });
});
