import { describe, expect, it } from 'vitest';
import { createDefaultRegistry } from '../platform/registry';
import { compileProjectToCircuitGraph } from '../platform/editor/graphCompiler';
import type { CircuitProjectV1 } from '../platform/schema/types';

describe('M2.1 Advanced Diode Registry & Graph Compiler', () => {
  it('exposes configurable breakdown/leakage parameters on Diode, Zener, and TVS definitions', () => {
    const reg = createDefaultRegistry();

    const diode = reg.require('core.diode');
    expect(diode.parameters.some((p) => p.key === 'bvV')).toBe(true);
    expect(diode.parameters.some((p) => p.key === 'gLeakS')).toBe(true);

    const zener = reg.require('core.zener_diode');
    expect(zener.electrical.primitiveKind).toBe('zener_diode');
    expect(zener.electrical.fidelityClass).toBe('nonlinear_electrical');
    expect(zener.parameters.find((p) => p.key === 'bvV')?.defaultValue).toBe(5.1);

    const tvs = reg.require('core.tvs_diode');
    expect(tvs.electrical.primitiveKind).toBe('tvs_diode');
    expect(tvs.parameters.find((p) => p.key === 'polarityMode')?.defaultValue).toBe('bidirectional');
    expect(reg.validateParameters('core.zener_diode', { bvV: -5 }).ok).toBe(false);
    expect(reg.validateParameters('core.tvs_diode', { bvV: 16.7, polarityMode: 'unidirectional' }).ok).toBe(true);
  });

  it('compiles Zener and Unidirectional/Bidirectional TVS into exact Rust graph variants', () => {
    const reg = createDefaultRegistry();
    const project: CircuitProjectV1 = {
      schemaVersion: 1,
      id: 'm2-1-compile-test',
      name: 'M2.1 Compile Test',
      components: [
        {
          instanceId: 'gnd1',
          definitionId: 'core.ground',
          x: 0,
          y: 0,
          rotationDeg: 0,
          parameters: {},
        },
        {
          instanceId: 'v1',
          definitionId: 'core.dc_source',
          x: 0,
          y: 0,
          rotationDeg: 0,
          parameters: { voltageV: 12 },
        },
        {
          instanceId: 'dz1',
          definitionId: 'core.zener_diode',
          x: 100,
          y: 0,
          rotationDeg: 0,
          parameters: reg.createDefaultParameters('core.zener_diode'),
        },
        {
          instanceId: 'tvs1',
          definitionId: 'core.tvs_diode',
          x: 200,
          y: 0,
          rotationDeg: 0,
          parameters: {
            ...reg.createDefaultParameters('core.tvs_diode'),
            polarityMode: 'unidirectional',
            bvV: 18.0,
          },
        },
      ],
      connections: [
        {
          id: 'w0',
          from: { componentInstanceId: 'v1', pinId: 'neg' },
          to: { componentInstanceId: 'gnd1', pinId: 'gnd' },
          color: '#000',
        },
        {
          id: 'w1',
          from: { componentInstanceId: 'v1', pinId: 'pos' },
          to: { componentInstanceId: 'dz1', pinId: 'cathode' },
          color: '#f00',
        },
        {
          id: 'w2',
          from: { componentInstanceId: 'dz1', pinId: 'anode' },
          to: { componentInstanceId: 'gnd1', pinId: 'gnd' },
          color: '#000',
        },
        {
          id: 'w3',
          from: { componentInstanceId: 'v1', pinId: 'pos' },
          to: { componentInstanceId: 'tvs1', pinId: 'cathode' },
          color: '#f00',
        },
        {
          id: 'w4',
          from: { componentInstanceId: 'tvs1', pinId: 'anode' },
          to: { componentInstanceId: 'gnd1', pinId: 'gnd' },
          color: '#000',
        },
      ],
      simulationSettings: { mode: 'dc', timestepUs: 1000, integrationMethod: 'trapezoidal' },
    };

    const res = compileProjectToCircuitGraph(project, reg);
    expect(res.ok).toBe(true);
    expect(res.graph).not.toBeNull();
    const zenerComp = res.graph!.components.find((c) => c.id === 'dz1');
    expect(zenerComp?.kind.type).toBe('zener_diode');
    if (zenerComp?.kind.type === 'zener_diode') {
      expect(zenerComp.kind.params.bvV).toBe(5.1);
      expect(zenerComp.kind.params.bidirectional).toBe(false);
    }

    const tvsComp = res.graph!.components.find((c) => c.id === 'tvs1');
    expect(tvsComp?.kind.type).toBe('tvs_diode');
    if (tvsComp?.kind.type === 'tvs_diode') {
      expect(tvsComp.kind.params.bvV).toBe(18.0);
      expect(tvsComp.kind.params.bidirectional).toBe(false);
    }
  });
});
