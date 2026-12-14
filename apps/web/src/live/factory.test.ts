import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunSummary } from '@ai-office/shared';
import { filterRuns } from './factory.js';
import { pollVisible } from './usePolling.js';

const first: RunSummary = {
  id: 'delivery-1',
  project: '/proyectos/Norte',
  goal: 'Exportar información',
  flowName: 'Revisión cruzada',
  created: '2026-12-01',
  status: 'En pausa',
  done: 1,
  total: 3,
};
const second = { ...first, id: 'delivery-2', project: '/proyectos/Sur', status: 'Pendiente' };

describe('Buscar entregas', () => {
  it('combina proyecto, texto y estado sin distinguir mayúsculas ni tildes', () => {
    const runs = [first, second];
    expect(filterRuns(runs, first.project, ' INFORMACION ', 'En pausa')).toEqual([first]);
    expect(filterRuns(runs, first.project, '', 'Pendiente')).toEqual([]);
    expect(filterRuns(runs, '', 'revision', '')).toEqual(runs);
    expect(filterRuns(runs, '', 'norte', '')).toEqual([first]);
    expect(filterRuns(runs, '', 'delivery-2', '')).toEqual([second]);
  });
});

describe('Actualización en segundo plano', () => {
  afterEach(() => vi.useRealTimers());
  it('espera al resultado, cancela al ocultar y actualiza al volver', async () => {
    vi.useFakeTimers();
    const page = Object.assign(new EventTarget(), { hidden: false });
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const load = vi
      .fn<(signal: AbortSignal) => Promise<void>>()
      .mockReturnValueOnce(pending)
      .mockResolvedValue(undefined);
    const dispose = pollVisible(load, 3000, page);
    await vi.advanceTimersByTimeAsync(6000);
    expect(load).toHaveBeenCalledTimes(1);
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(load.mock.calls[0]![0].aborted).toBe(true);
    finish();
    await vi.advanceTimersByTimeAsync(6000);
    expect(load).toHaveBeenCalledTimes(1);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000);
    expect(load).toHaveBeenCalledTimes(3);
    dispose();
    page.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(6000);
    expect(load).toHaveBeenCalledTimes(3);
  });
});
