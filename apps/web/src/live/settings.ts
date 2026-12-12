import type { AppSettings, BudgetLimits, HooksChange, ImportResult } from '@ai-office/shared';
import { token } from './control.js';

/** Ajustes del servicio. En la demostración no hay servicio y no se pueden cambiar. */
export interface SettingsClient {
  enabled: boolean;
  get(): Promise<AppSettings>;
  hooks(action: 'install' | 'uninstall'): Promise<HooksChange>;
  setBudget(limits: BudgetLimits): Promise<BudgetLimits>;
  importHistory(): Promise<ImportResult>;
}

async function call<T>(method: string, url: string, body?: unknown, auth = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth) headers.authorization = `Bearer ${await token()}`;
  const response = await fetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Error ${response.status}`);
  return data;
}

export const serverSettings: SettingsClient = {
  enabled: true,
  get: () => call<AppSettings>('GET', '/api/settings'),
  hooks: (action) => call<HooksChange>('POST', '/api/settings/hooks', { action }, true),
  setBudget: (limits) => call<BudgetLimits>('PUT', '/api/settings/budget', limits),
  importHistory: () => call<ImportResult>('POST', '/api/history/import', {}, true),
};

const unavailable = () => Promise.reject(new Error('No disponible en la demostración'));

export const demoSettings: SettingsClient = {
  enabled: false,
  get: unavailable,
  hooks: unavailable,
  setBudget: unavailable,
  importHistory: unavailable,
};
