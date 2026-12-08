import {
  PROJECT_SCHEMA_VERSION,
  validateProjectEnvelope,
  type CircuitProjectV1,
} from '../schema/types';

const STORAGE_KEY = 'pulse_studio_projects_v1';

export interface SavedProjectRecord {
  id: string;
  name: string;
  updatedAt: string;
  project: CircuitProjectV1;
}

export function createEmptyProject(name = 'Untitled Circuit'): CircuitProjectV1 {
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: `proj-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    name,
    components: [],
    connections: [],
    simulationSettings: {
      mode: 'dc',
      timestepUs: 1000,
      integrationMethod: 'trapezoidal',
    },
  };
}

function readAllRecords(): SavedProjectRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAllRecords(records: SavedProjectRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

export function listSavedProjects(): SavedProjectRecord[] {
  return readAllRecords().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveProject(project: CircuitProjectV1): SavedProjectRecord {
  const records = readAllRecords();
  const record: SavedProjectRecord = {
    id: project.id,
    name: project.name,
    updatedAt: new Date().toISOString(),
    project,
  };
  const idx = records.findIndex((r) => r.id === project.id);
  if (idx >= 0) {
    records[idx] = record;
  } else {
    records.push(record);
  }
  writeAllRecords(records);
  return record;
}

export function loadProject(id: string): CircuitProjectV1 | null {
  const found = readAllRecords().find((r) => r.id === id);
  if (!found) return null;
  const check = validateProjectEnvelope(found.project);
  return check.ok ? check.project : null;
}

export function duplicateProject(project: CircuitProjectV1): CircuitProjectV1 {
  return {
    ...JSON.parse(JSON.stringify(project)),
    id: `proj-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    name: `${project.name} (Copy)`,
  };
}

export function deleteSavedProject(id: string): void {
  const records = readAllRecords().filter((r) => r.id !== id);
  writeAllRecords(records);
}

export function exportProjectJson(project: CircuitProjectV1): string {
  return JSON.stringify(project, null, 2);
}

export function importProjectJson(
  jsonText: string
): { ok: true; project: CircuitProjectV1 } | { ok: false; errors: string[] } {
  try {
    const parsed = JSON.parse(jsonText);
    return validateProjectEnvelope(parsed);
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : 'Invalid JSON file.'],
    };
  }
}
