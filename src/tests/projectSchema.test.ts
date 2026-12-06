import { describe, expect, it } from 'vitest';
import {
  PROJECT_SCHEMA_VERSION,
  validateProjectEnvelope,
} from '../platform/schema/types';

describe('CircuitProjectV1 schema validation', () => {
  it('accepts a valid v1 project with optional firmware metadata', () => {
    const res = validateProjectEnvelope({
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: 'proj-divider-01',
      name: 'Voltage Divider',
      components: [
        {
          instanceId: 'r1',
          definitionId: 'core.resistor',
          x: 100,
          y: 120,
          rotationDeg: 0,
          parameters: { resistanceOhms: 1000 },
        },
      ],
      connections: [
        {
          id: 'w1',
          from: { componentInstanceId: 'v1', pinId: 'pos' },
          to: { componentInstanceId: 'r1', pinId: 'a' },
          color: '#dc2626',
        },
      ],
      simulationSettings: {
        mode: 'transient',
        timestepUs: 100,
        stopTimeMs: 500,
        integrationMethod: 'backward_euler',
      },
      firmware: {
        targetBoard: 'arduino-uno',
        framework: 'arduino_cpp',
      },
    });

    expect(res.ok).toBe(true);
  });

  it('rejects missing or unsupported schemaVersion', () => {
    const missing = validateProjectEnvelope({
      id: 'proj-1',
      name: 'Missing Version',
      components: [],
      connections: [],
      simulationSettings: { mode: 'dc', timestepUs: 100 },
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.errors[0]).toMatch(/Missing or non-integer schemaVersion/);
    }

    const future = validateProjectEnvelope({
      schemaVersion: 42,
      id: 'proj-2',
      name: 'Future Version',
      components: [],
      connections: [],
      simulationSettings: { mode: 'dc', timestepUs: 100 },
    });
    expect(future.ok).toBe(false);
    if (!future.ok) {
      expect(future.errors[0]).toMatch(/Unsupported schemaVersion 42/);
    }
  });

  it('rejects invalid simulationSettings or empty project name', () => {
    const invalid = validateProjectEnvelope({
      schemaVersion: 1,
      id: 'proj-3',
      name: '   ',
      components: [],
      connections: [],
      simulationSettings: { mode: 'ac', timestepUs: -10 },
    });

    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.errors.length).toBeGreaterThanOrEqual(3);
    }
  });
});
