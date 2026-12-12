import { useEffect } from 'react';
import { budgetAlertKeys, type BudgetStatus } from '@ai-office/shared';
import { formatUsd, projectName } from './format.js';
import { notify } from './desktop.js';

const STORAGE = 'ai-office.budget-notified';

/** Texto de cada aviso nuevo, para la notificación del sistema. */
export function budgetMessages(status: BudgetStatus, already: Set<string>) {
  const messages: { key: string; title: string; body: string }[] = [];
  if (status.dailyExceeded && status.limits.dailyUsd !== null) {
    const key = `day:${status.day}`;
    if (!already.has(key)) {
      messages.push({
        key,
        title: 'Presupuesto diario superado',
        body: `Hoy llevas ${formatUsd(status.todayUsd)} de ${formatUsd(status.limits.dailyUsd)}. Los agentes siguen trabajando.`,
      });
    }
  }
  for (const s of status.sessionsOver) {
    const key = `session:${s.id}`;
    if (already.has(key) || status.limits.sessionUsd === null) continue;
    messages.push({
      key,
      title: 'Sesión por encima del presupuesto',
      body: `${projectName(s.project)} lleva ${formatUsd(s.usd)} (límite ${formatUsd(status.limits.sessionUsd)}).`,
    });
  }
  return messages;
}

function readNotified(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(STORAGE) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** Avisa una sola vez de cada límite superado con una notificación del sistema (escritorio). */
export function useBudgetNotifications(status: BudgetStatus) {
  useEffect(() => {
    if (budgetAlertKeys(status).length === 0) return;
    const already = readNotified();
    const fresh = budgetMessages(status, already);
    if (fresh.length === 0) return;
    for (const m of fresh) {
      already.add(m.key);
      void notify(m.title, m.body);
    }
    // Solo se guardan las claves de los últimos días para no crecer sin fin.
    localStorage.setItem(STORAGE, JSON.stringify([...already].slice(-200)));
  }, [status]);
}
