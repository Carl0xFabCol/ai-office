import type { Run, RunSummary } from '@ai-office/shared';
import { token } from './control.js';

export const statusLabels = {
  done: 'Completado',
  pending: 'Pendiente',
  running: 'Ejecutando',
  unknown: 'Verificar',
  skipped: 'Omitido',
  failed: 'Fallido',
};

export interface Office {
  imageTarget?: string | null;
  root: string;
  keys: string[];
  runs: RunSummary[];
  selected: Run | null;
}

export function filterRuns(runs: RunSummary[], project: string, search: string, status: string) {
  const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const query = normalize(search.trim());
  return runs.filter(
    (r) =>
      (!project || r.project === project) &&
      (!status || r.status === status) &&
      (!query || normalize([r.goal, r.project, r.flowName, r.id].join(' ')).includes(query)),
  );
}

export async function request<T>(route: string, data?: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/factory' + route, {
    ...(signal ? { signal } : {}),
    headers: {
      authorization: 'Bearer ' + (await token()),
      ...(data ? { 'content-type': 'application/json' } : {}),
    },
    ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'No se pudo completar la acción');
  return result as T;
}
