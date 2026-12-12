export interface ServerConfig {
  host: string;
  port: number;
}

/**
 * El servicio solo escucha en la máquina local por defecto: nadie de la red
 * puede enviarle eventos ni leerlos.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.AI_OFFICE_PORT ?? 4100);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`AI_OFFICE_PORT no es un puerto válido: ${env.AI_OFFICE_PORT}`);
  }
  return { host: env.AI_OFFICE_HOST ?? '127.0.0.1', port };
}
