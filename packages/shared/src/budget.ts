import { z } from 'zod';

/**
 * Alertas de presupuesto: límites en dólares por día y por sesión. Solo avisan
 * (aviso ámbar y notificación del sistema en escritorio); nunca bloquean a los agentes.
 */

const limit = z.number().positive().max(100_000).nullable();

export const budgetLimitsSchema = z.object({
  /** Gasto máximo de todas las sesiones en un día (hora local del servicio). */
  dailyUsd: limit,
  /** Gasto máximo de una sola sesión. */
  sessionUsd: limit,
});
export type BudgetLimits = z.infer<typeof budgetLimitsSchema>;

export interface BudgetSessionOver {
  id: string;
  project: string;
  usd: number;
}

export interface BudgetStatus {
  limits: BudgetLimits;
  /** Día al que se refiere `todayUsd` (AAAA-MM-DD, hora local). */
  day: string;
  todayUsd: number;
  dailyExceeded: boolean;
  /** Sesiones con actividad hoy que superan el límite por sesión. */
  sessionsOver: BudgetSessionOver[];
}

export const NO_BUDGET: BudgetStatus = {
  limits: { dailyUsd: null, sessionUsd: null },
  day: '',
  todayUsd: 0,
  dailyExceeded: false,
  sessionsOver: [],
};

/** Claves de los avisos ya notificados: uno por día y otro por sesión, una sola vez. */
export function budgetAlertKeys(status: BudgetStatus): string[] {
  const keys: string[] = [];
  if (status.dailyExceeded) keys.push(`day:${status.day}`);
  for (const s of status.sessionsOver) keys.push(`session:${s.id}`);
  return keys;
}
