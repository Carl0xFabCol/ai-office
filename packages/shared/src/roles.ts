import { z } from 'zod';

/**
 * Un rol es un agente con nombre: se guarda en la base de datos y se escribe como
 * archivo de agente en el proyecto observado. `id` es también el nombre del agente.
 */

export const ROLE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const roleInputSchema = z.object({
  id: z.string().regex(ROLE_ID, 'Usa minúsculas, números y guiones (máximo 40)'),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(300),
  /** Herramientas permitidas; null hereda todas las del agente principal. */
  tools: z.array(z.string().trim().min(1).max(80)).max(40).nullable(),
  /** Alias o id de modelo; null hereda el de la sesión. */
  model: z.string().trim().min(1).max(60).nullable(),
  instructions: z.string().max(20_000),
});

export type RoleInput = z.infer<typeof roleInputSchema>;

export interface Role extends RoleInput {
  /** Agente asignado (id de la biblioteca de agentes) o null. */
  agent: string | null;
  position: number;
  updatedAt: string;
}

/** Roles mínimos de una agencia de desarrollo web3. Se crean si no hay ninguno. */
export const DEFAULT_ROLES: RoleInput[] = [
  {
    id: 'coordinador',
    name: 'Coordinador',
    description:
      'Coordina el proyecto: reparte tareas entre los roles, sigue el pipeline y pide aprobación al cerrar cada fase.',
    tools: null,
    model: null,
    instructions:
      'Eres el coordinador del proyecto. Divide el trabajo en tareas pequeñas, asígnalas al rol adecuado ' +
      'lanzando su subagente y comprueba el resultado. Sigue el objetivo de la fase actual y no avances ' +
      'de fase sin que se cumplan sus condiciones de salida.',
  },
  {
    id: 'arquitecto',
    name: 'Arquitecto',
    description:
      'Define la arquitectura: contratos, interfaces, flujo de datos on-chain y off-chain y decisiones técnicas.',
    tools: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'WebSearch', 'WebFetch'],
    model: 'opus',
    instructions:
      'Eres el arquitecto. Documenta las decisiones en docs/arquitectura.md: contratos y sus responsabilidades, ' +
      'interfaces públicas, eventos, almacenamiento y dependencias. Señala riesgos y alternativas.',
  },
  {
    id: 'dev-contratos',
    name: 'Dev de smart contracts',
    description:
      'Implementa y prueba los smart contracts (Solidity), con pruebas unitarias y de integración.',
    tools: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash'],
    model: 'sonnet',
    instructions:
      'Eres el desarrollador de smart contracts. Escribe código Solidity claro y seguro (checks-effects-interactions, ' +
      'sin reentradas, eventos para cada cambio de estado) y acompaña cada cambio con pruebas.',
  },
  {
    id: 'dev-dapp',
    name: 'Dev de dApp',
    description: 'Construye la interfaz de la dApp y su integración con wallets y contratos.',
    tools: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash'],
    model: 'sonnet',
    instructions:
      'Eres el desarrollador de la dApp. Integra los contratos desde el frontend, gestiona estados de transacción ' +
      'y errores de wallet, y cubre los flujos principales con pruebas.',
  },
  {
    id: 'qa',
    name: 'QA',
    description: 'Diseña y ejecuta pruebas; informa de fallos con pasos para reproducirlos.',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    model: 'sonnet',
    instructions:
      'Eres QA. Ejecuta la batería de pruebas, añade casos que falten y resume los fallos con pasos para ' +
      'reproducirlos. No corrijas el código de producción: informa al coordinador.',
  },
  {
    id: 'auditor',
    name: 'Auditor de seguridad',
    description:
      'Revisa contratos y despliegues buscando vulnerabilidades y emite un informe por severidad.',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    model: 'opus',
    instructions:
      'Eres el auditor de seguridad. Revisa reentradas, control de acceso, oráculos, aritmética, front-running ' +
      'y gestión de claves. Clasifica cada hallazgo por severidad y propone la corrección.',
  },
  {
    id: 'devops',
    name: 'DevOps',
    description:
      'Prepara CI, scripts de despliegue y verificación de contratos en testnet y mainnet.',
    tools: ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'Bash'],
    model: 'sonnet',
    instructions:
      'Eres DevOps. Mantén el CI, los scripts de despliegue y la verificación de contratos. Nunca despliegues ' +
      'en mainnet sin aprobación explícita y nunca escribas claves privadas en archivos del repositorio.',
  },
];
