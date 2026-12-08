import { ComponentRegistry } from './ComponentRegistry';
import { CORE_M1_COMPONENTS } from './packs/coreM1Pack';
import { PULSE_V4_COMPONENTS } from './packs/pulseV4Pack';
import { SEMICONDUCTORS_M2_COMPONENTS } from './packs/semiconductorsM2Pack';

export { ComponentRegistry } from './ComponentRegistry';
export type { ParameterValidationResult } from './ComponentRegistry';
export { PULSE_V4_COMPONENTS, PULSE_V4_PACK_ID } from './packs/pulseV4Pack';
export { CORE_M1_COMPONENTS, CORE_M1_PACK_ID } from './packs/coreM1Pack';
export {
  SEMICONDUCTORS_M2_COMPONENTS,
  SEMICONDUCTORS_M2_PACK_ID,
} from './packs/semiconductorsM2Pack';

export function createDefaultRegistry(): ComponentRegistry {
  const registry = new ComponentRegistry();
  registry.registerPack(PULSE_V4_COMPONENTS);
  registry.registerPack(CORE_M1_COMPONENTS);
  registry.registerPack(SEMICONDUCTORS_M2_COMPONENTS);
  return registry;
}

export const defaultRegistry = createDefaultRegistry();
