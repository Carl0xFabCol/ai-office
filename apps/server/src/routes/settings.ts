import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  budgetLimitsSchema,
  type AppSettings,
  type HooksChange,
  type ImportResult,
} from '@ai-office/shared';
import { importHistory } from '../adapters/claude-code/import.js';
import {
  claudeSettingsPath,
  readClaudeSettings,
  writeClaudeSettings,
} from '../cli/settings-file.js';
import { hooksStatus, installSettings, uninstallSettings } from '../cli/settings.js';
import { getBudgetLimits, setBudgetLimits } from '../budget.js';
import type { Db } from '../db/client.js';
import { hasLiveEvents, storeEvents } from '../store.js';
import { isAuthorized } from '../token.js';

/**
 * Ajustes de la app: datos del servicio, hooks de Claude Code, límites de presupuesto e
 * importación del historial. Cambiar los hooks escribe fuera de AI Office, así que, como
 * lanzar sesiones, exige el token local además de las defensas de origen de `app.ts`.
 */

export interface SettingsDeps {
  db: Db;
  workspace: string;
  now: () => Date;
  token: string;
  port: number;
  home: string;
  dbPath: string;
  claudeDir: string;
  onBudgetChanged: () => void;
  onImported: (result: ImportResult) => void;
}

const hooksSchema = z.object({
  action: z.enum(['install', 'uninstall']),
  force: z.boolean().optional(),
});

export function registerSettingsRoutes(app: FastifyInstance, deps: SettingsDeps): void {
  const settingsPath = claudeSettingsPath(deps.claudeDir);

  const requireToken = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!isAuthorized(request.headers.authorization, deps.token)) {
      return reply.code(401).send({ error: 'Token no válido' });
    }
  };

  const fail = (reply: FastifyReply, error: unknown) =>
    reply.code(400).send({
      error:
        error instanceof z.ZodError
          ? error.issues.map((i) => `${i.path.join('.') || 'cuerpo'}: ${i.message}`).join('; ')
          : (error as Error).message,
    });

  app.get('/api/settings', async (_request, reply): Promise<AppSettings | FastifyReply> => {
    let status: { installed: boolean; outdated: boolean };
    try {
      status = hooksStatus(readClaudeSettings(settingsPath), deps.port, deps.token);
    } catch (error) {
      return reply
        .code(500)
        .send({ error: `No se puede leer ${settingsPath}: ${(error as Error).message}` });
    }
    return {
      port: deps.port,
      home: deps.home,
      dbPath: deps.dbPath,
      claudeDir: deps.claudeDir,
      claudeSettingsPath: settingsPath,
      hooksInstalled: status.installed,
      hooksOutdated: status.outdated,
      budget: getBudgetLimits(deps.db, deps.workspace),
    };
  });

  app.post('/api/settings/hooks', { onRequest: requireToken }, async (request, reply) => {
    const parsed = hooksSchema.safeParse(request.body);
    if (!parsed.success) return fail(reply, parsed.error);
    try {
      const current = readClaudeSettings(settingsPath);
      let conflicts: string[] = [];
      let next = current;
      if (parsed.data.action === 'install') {
        const result = installSettings(current, {
          port: deps.port,
          token: deps.token,
          force: parsed.data.force ?? false,
        });
        next = result.settings;
        conflicts = result.conflicts;
      } else {
        next = uninstallSettings(current);
      }
      const backup = writeClaudeSettings(settingsPath, next, deps.now());
      const change: HooksChange = {
        installed: hooksStatus(next, deps.port, deps.token).installed,
        backup,
        conflicts,
      };
      return change;
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/api/settings/budget', async () => getBudgetLimits(deps.db, deps.workspace));

  app.put('/api/settings/budget', async (request, reply) => {
    const parsed = budgetLimitsSchema.safeParse(request.body);
    if (!parsed.success) return fail(reply, parsed.error);
    const limits = setBudgetLimits(deps.db, deps.workspace, parsed.data, deps.now());
    deps.onBudgetChanged();
    return limits;
  });

  app.post('/api/history/import', { onRequest: requireToken }, async () => {
    const result = importHistory({
      claudeDir: deps.claudeDir,
      workspace: deps.workspace,
      isLive: (session) => hasLiveEvents(deps.db, deps.workspace, session),
      store: (events) => storeEvents(deps.db, events),
    });
    deps.onImported(result);
    return result;
  });
}
