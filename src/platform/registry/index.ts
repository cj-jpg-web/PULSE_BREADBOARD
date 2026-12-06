import { ComponentRegistry } from './ComponentRegistry';
import { CORE_M1_COMPONENTS } from './packs/coreM1Pack';

export { ComponentRegistry } from './ComponentRegistry';
export type { ParameterValidationResult } from './ComponentRegistry';
export { CORE_M1_COMPONENTS, CORE_M1_PACK_ID } from './packs/coreM1Pack';

export function createDefaultRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerPack(CORE_M1_COMPONENTS);
  return registry;
}

export const defaultRegistry = createDefaultRegistry();
