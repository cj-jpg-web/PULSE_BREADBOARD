import type { ComponentDefinition, ComponentParameterSpec } from '../schema/types';

export interface ParameterValidationResult {
  ok: boolean;
  errors: string[];
}

const VALID_FIDELITIES = new Set([
  'ideal',
  'simplified_behavioral',
  'nonlinear_electrical',
  'datasheet_derived',
  'manufacturer_spice',
  'unsupported',
]);

const VALID_VERIFICATIONS = new Set([
  'verified_datasheet',
  'verified_bench',
  'generic_ideal',
  'legacy_unverified',
]);

const NON_PINNED_PRIMITIVES = new Set(['breadboard', 'wire_tool']);

/**
 * Universal Component Registry storing reusable `ComponentDefinition` blueprints.
 * Strictly separates reusable definitions from placed project instances.
 */
export class ComponentRegistry {
  private readonly definitions = new Map<string, ComponentDefinition>();

  register(def: ComponentDefinition): void {
    if (!def.id || def.id.trim().length === 0) {
      throw new Error('ComponentDefinition requires a non-empty id.');
    }
    if (this.definitions.has(def.id)) {
      throw new Error(`Duplicate component definition id '${def.id}'.`);
    }
    if (!def.identity?.productName?.trim()) {
      throw new Error(`Component '${def.id}' is missing identity.productName.`);
    }
    if (!VALID_VERIFICATIONS.has(def.identity.verificationStatus)) {
      throw new Error(
        `Component '${def.id}' has invalid verificationStatus '${def.identity.verificationStatus}'.`
      );
    }
    if (!def.electrical || !VALID_FIDELITIES.has(def.electrical.fidelityClass)) {
      throw new Error(`Component '${def.id}' is missing valid electrical.fidelityClass.`);
    }
    if (!Array.isArray(def.electrical.limitations)) {
      throw new Error(`Component '${def.id}' must declare electrical.limitations[].`);
    }

    const requiresPins = !NON_PINNED_PRIMITIVES.has(def.electrical.primitiveKind);
    if (requiresPins && (!def.footprint?.pins || def.footprint.pins.length === 0)) {
      throw new Error(
        `Electrical component '${def.id}' must declare at least one physical pin in footprint.pins.`
      );
    }

    const seenPins = new Set<string>();
    for (const pin of def.footprint.pins) {
      if (!pin.id || pin.id.trim().length === 0) {
        throw new Error(`Component '${def.id}' contains a pin with empty id.`);
      }
      if (seenPins.has(pin.id)) {
        throw new Error(`Component '${def.id}' has duplicate pin id '${pin.id}'.`);
      }
      seenPins.add(pin.id);
    }

    for (const spec of def.parameters) {
      const check = validateSingleParameter(spec, spec.defaultValue);
      if (!check.ok) {
        throw new Error(
          `Component '${def.id}' has invalid default parameter '${spec.key}': ${check.errors.join(' ')}`
        );
      }
    }

    this.definitions.set(def.id, def);
  }

  registerPack(defs: ComponentDefinition[]): void {
    for (const def of defs) {
      this.register(def);
    }
  }

  has(id: string): boolean {
    return this.definitions.has(id);
  }

  get(id: string): ComponentDefinition | undefined {
    return this.definitions.get(id);
  }

  require(id: string): ComponentDefinition {
    const found = this.definitions.get(id);
    if (!found) {
      throw new Error(`Unknown component definition '${id}'.`);
    }
    return found;
  }

  list(): ComponentDefinition[] {
    return Array.from(this.definitions.values());
  }

  listCategories(): string[] {
    const cats = new Set<string>();
    for (const d of this.definitions.values()) {
      cats.add(d.category);
    }
    return Array.from(cats);
  }

  search(query: string, category?: string): ComponentDefinition[] {
    const q = query.trim().toLowerCase();
    return this.list().filter((d) => {
      if (category && category !== 'All' && d.category !== category) return false;
      if (!q) return true;
      return (
        d.identity.productName.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.identity.modelNumber?.toLowerCase().includes(q) ?? false)
      );
    });
  }

  createDefaultParameters(id: string): Record<string, number | string | boolean> {
    const def = this.require(id);
    const params: Record<string, number | string | boolean> = {};
    for (const spec of def.parameters) {
      params[spec.key] = spec.defaultValue;
    }
    return params;
  }

  validateParameters(
    id: string,
    params: Record<string, unknown>
  ): ParameterValidationResult {
    const def = this.definitions.get(id);
    if (!def) {
      return { ok: false, errors: [`Unknown component definition '${id}'.`] };
    }
    const errors: string[] = [];
    for (const spec of def.parameters) {
      const value = params[spec.key] !== undefined ? params[spec.key] : spec.defaultValue;
      const res = validateSingleParameter(spec, value);
      if (!res.ok) {
        errors.push(...res.errors);
      }
    }
    return { ok: errors.length === 0, errors };
  }
}

function validateSingleParameter(
  spec: ComponentParameterSpec,
  value: unknown
): ParameterValidationResult {
  const errors: string[] = [];
  const defaultType = typeof spec.defaultValue;

  if (defaultType === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`Parameter '${spec.label}' (${spec.key}) must be a finite number.`);
      return { ok: false, errors };
    }
    if (spec.min !== undefined && value < spec.min) {
      errors.push(`Parameter '${spec.label}' must be >= ${spec.min} ${spec.unit}.`);
    }
    if (spec.max !== undefined && value > spec.max) {
      errors.push(`Parameter '${spec.label}' must be <= ${spec.max} ${spec.unit}.`);
    }
  } else if (defaultType === 'boolean') {
    if (typeof value !== 'boolean') {
      errors.push(`Parameter '${spec.label}' (${spec.key}) must be a boolean.`);
    }
  } else if (defaultType === 'string') {
    if (typeof value !== 'string') {
      errors.push(`Parameter '${spec.label}' (${spec.key}) must be a string.`);
    } else if (
      spec.options &&
      spec.options.length > 0 &&
      !spec.options.some((o) => o.value === value)
    ) {
      errors.push(
        `Parameter '${spec.label}' value '${value}' is not in allowed options.`
      );
    }
  }

  return { ok: errors.length === 0, errors };
}
