import { describe, expect, it } from 'vitest';
import { defaultRegistry } from '../platform/registry';
import { compileProjectToCircuitGraph } from '../platform/editor/graphCompiler';
import {
  createPulseV4DefaultProject,
  isPulseV4Project,
} from '../platform/pulse/defaultPulseProject';
import { PULSE_GND_REF_ID } from '../platform/pulse/pulseGraphExpander';

function cloneWithParam(
  instanceId: string,
  patch: Record<string, number | string | boolean>
) {
  const proj = createPulseV4DefaultProject();
  return {
    ...proj,
    components: proj.components.map((c) =>
      c.instanceId === instanceId ? { ...c, parameters: { ...c.parameters, ...patch } } : c
    ),
  };
}

describe('PULSE v4 Graph Compilation & Fault Mapping', () => {
  it('compiles the complete 5-zone PULSE v4 default bench with zero errors', () => {
    const proj = createPulseV4DefaultProject();
    expect(isPulseV4Project(proj)).toBe(true);

    const compiled = compileProjectToCircuitGraph(proj, defaultRegistry);
    expect(compiled.ok).toBe(true);
    expect(compiled.errors).toEqual([]);
    expect(compiled.graph).not.toBeNull();

    const compMap = new Map(compiled.graph!.components.map((c) => [c.id, c]));
    expect(compMap.has(PULSE_GND_REF_ID)).toBe(true);
    expect(compMap.get('f1_bb1')?.kind.type).toBe('fuse');
    expect(compMap.get('r_lim')?.kind).toEqual({ type: 'resistor', resistance_ohms: 2.2 });
    expect(compMap.get('d1_tvs')?.kind.type).toBe('tvs_diode');
    expect(compMap.get('c1_bb1')?.kind.type).toBe('capacitor');
    expect(compMap.get('tx3w')?.kind.type).toBe('transformer');
    expect(compMap.get('ipem::__ipem_d17')?.kind.type).toBe('diode');
    expect(compMap.get('ipem::__ipem_buck')?.kind.type).toBe('buck_regulator');
    expect(compMap.get('ct1::__ct')?.kind.type).toBe('current_transformer');
    expect(compMap.get('ct2::__ct')?.kind.type).toBe('current_transformer');
    expect(compMap.get('ct3::__ct')?.kind.type).toBe('current_transformer');
    expect(compMap.get('fan1::__l_fan')?.kind.type).toBe('inductor');
  });

  it('compiles all BB1, HV switch/Tx, OLED, and Stage 3 fault modes cleanly', () => {
    const pShort = cloneWithParam('r_lim', { rLimMode: '0r_short' });
    const gShort = compileProjectToCircuitGraph(pShort, defaultRegistry);
    expect(gShort.ok).toBe(true);
    expect(gShort.graph!.components.find((c) => c.id === 'r_lim')?.kind).toEqual({
      type: 'resistor',
      resistance_ohms: 0.01,
    });

    const pBrownout = cloneWithParam('r_lim', { rLimMode: '2k2_wrong' });
    const gBrownout = compileProjectToCircuitGraph(pBrownout, defaultRegistry);
    expect(gBrownout.ok).toBe(true);
    expect(gBrownout.graph!.components.find((c) => c.id === 'r_lim')?.kind).toEqual({
      type: 'resistor',
      resistance_ohms: 2200,
    });

    const pNoTvs = cloneWithParam('d1_tvs', { tvsMode: 'missing' });
    expect(compileProjectToCircuitGraph(pNoTvs, defaultRegistry).ok).toBe(true);
    const pRevTvs = cloneWithParam('d1_tvs', { tvsMode: 'reversed' });
    const gRevTvs = compileProjectToCircuitGraph(pRevTvs, defaultRegistry);
    expect(gRevTvs.ok).toBe(true);
    expect(gRevTvs.graph!.components.some((c) => c.id === 'd1_tvs::__rev_diode')).toBe(true);

    const proj = createPulseV4DefaultProject();
    proj.components = proj.components.map((c) => {
      if (c.instanceId === 'main_sw') {
        return { ...c, parameters: { ...c.parameters, switchType: 'spst', closed: false } };
      }
      if (c.instanceId === 'wall_outlet') {
        return { ...c, parameters: { ...c.parameters, plugFlipped: true } };
      }
      return c;
    });
    const gSpst = compileProjectToCircuitGraph(proj, defaultRegistry);
    expect(gSpst.ok).toBe(true);
    expect(gSpst.graph!.components.find((c) => c.id === 'main_sw::__sw')?.kind).toEqual({
      type: 'spst_switch',
      closed: false,
      r_on_ohms: 0.02,
    });
    expect(gSpst.graph!.components.some((c) => c.id === 'main_sw::__n_bypass')).toBe(true);

    expect(
      compileProjectToCircuitGraph(cloneWithParam('tx3w', { txMode: 'wrong_dc' }), defaultRegistry)
        .ok
    ).toBe(true);
    expect(
      compileProjectToCircuitGraph(cloneWithParam('tx3w', { txMode: 'missing' }), defaultRegistry)
        .ok
    ).toBe(true);

    const gCtWrong = compileProjectToCircuitGraph(
      cloneWithParam('ct1', { ctType: 'sct_1v_wrong' }),
      defaultRegistry
    );
    expect(gCtWrong.ok).toBe(true);
    expect(gCtWrong.graph!.components.some((c) => c.id === 'ct1::__wrong_1v_burd')).toBe(true);

    const gCtLn = compileProjectToCircuitGraph(
      cloneWithParam('ct1', { clampWiring: 'l_plus_n' }),
      defaultRegistry
    );
    expect(gCtLn.ok).toBe(true);
    expect(gCtLn.graph!.components.find((c) => c.id === 'ct1::__ct')?.kind).toMatchObject({
      type: 'current_transformer',
      cancelled: true,
      polarity_sign: 1,
    });

    const gCtRev = compileProjectToCircuitGraph(
      cloneWithParam('ct1', { clampWiring: 'reversed' }),
      defaultRegistry
    );
    expect(gCtRev.ok).toBe(true);
    expect(gCtRev.graph!.components.find((c) => c.id === 'ct1::__ct')?.kind).toMatchObject({
      type: 'current_transformer',
      polarity_sign: -1,
    });

    const gCtUnplugged = compileProjectToCircuitGraph(
      cloneWithParam('ct1', { clampWiring: 'unplugged_live' }),
      defaultRegistry
    );
    expect(gCtUnplugged.ok).toBe(true);
    expect(gCtUnplugged.graph!.components.some((c) => c.id === 'ct1::__open_sp')).toBe(true);

    const gTrsShort = compileProjectToCircuitGraph(
      cloneWithParam('trs_bank', { sleevesIsolated: false }),
      defaultRegistry
    );
    expect(gTrsShort.ok).toBe(true);
    expect(gTrsShort.graph!.components.some((c) => c.id === 'trs_bank::__short_12')).toBe(true);

    const pWireDeleted = createPulseV4DefaultProject();
    pWireDeleted.connections = pWireDeleted.connections.filter((w) => w.id !== 'w-bb1-out-pos');
    const gDeleted = compileProjectToCircuitGraph(pWireDeleted, defaultRegistry);
    expect(gDeleted.ok).toBe(true);
  });
});
