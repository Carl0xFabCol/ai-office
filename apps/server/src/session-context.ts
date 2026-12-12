import { CONDITION_LABELS, type PhaseView, type Role } from '@ai-office/shared';

/**
 * Texto que se añade al contexto de una sesión al empezar: su rol y la fase actual
 * del proyecto. Sin rol ni pipeline no se añade nada, para no alterar sesiones ajenas.
 */
export function sessionContext(
  role: Role | undefined,
  phase: PhaseView | undefined,
): string | null {
  if (!role && !phase) return null;
  const lines = ['AI Office observa esta sesión.'];
  if (role) {
    lines.push(`Tu rol es ${role.name} (${role.id}): ${role.description}`);
  }
  if (phase) {
    lines.push(`Fase actual del proyecto: ${phase.name}.`);
    if (phase.goal) lines.push(`Objetivo de la fase: ${phase.goal}`);
    if (phase.progress.length > 0) {
      const conditions = phase.progress
        .map((p) => `${CONDITION_LABELS[p.type]} (${p.detail})`)
        .join('; ');
      lines.push(`Condiciones de salida: ${conditions}.`);
    }
    lines.push(
      'Registra el trabajo como tareas para que el pipeline pueda seguir su avance. ' +
        'Si la fase necesita aprobación, la da una persona desde AI Office.',
    );
  }
  return lines.join('\n');
}
