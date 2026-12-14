import { useEffect, useState } from 'react';

/** Una petición a la vez. Al volver a la ventana se consulta el estado de inmediato. */
export function pollVisible(
  load: (signal: AbortSignal) => Promise<void>,
  interval: number,
  page: Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'> = document,
) {
  let timer: ReturnType<typeof setTimeout>;
  let controller: AbortController | undefined;
  function stop() {
    clearTimeout(timer);
    controller?.abort();
  }
  function sync() {
    stop();
    if (page.hidden) return;
    controller = new AbortController();
    const { signal } = controller;
    void load(signal).finally(() => {
      if (!signal.aborted) timer = setTimeout(sync, interval);
    });
  }
  page.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    page.removeEventListener('visibilitychange', sync);
    stop();
  };
}

export function usePolling<T>(
  load: ((signal: AbortSignal) => Promise<T>) | null,
  interval: number,
  message?: string,
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  useEffect(() => {
    if (!load) return;
    return pollVisible(async (signal) => {
      try {
        const result = await load(signal);
        if (!signal.aborted) {
          setData(result);
          setError('');
        }
      } catch (e) {
        if (!signal.aborted) setError(message ?? (e as Error).message);
      }
    }, interval);
  }, [load, interval, message, tick]);
  return {
    data,
    error,
    refresh,
    update(value: T) {
      setData(value);
      refresh();
    },
  };
}
