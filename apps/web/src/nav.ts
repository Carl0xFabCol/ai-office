import {
  Factory,
  BookOpen,
  Coins,
  FolderOpen,
  Layers,
  ListChecks,
  Network,
  Settings,
  UserCog,
  Workflow,
  type LucideIcon,
} from 'lucide-react';

export type View =
  | 'factory'
  | 'projects'
  | 'orchestration'
  | 'pipeline'
  | 'tasks'
  | 'roles'
  | 'sessions'
  | 'usage'
  | 'settings'
  | 'guide';

export interface NavItem {
  id: View;
  label: string;
  icon: LucideIcon;
}

/** Secciones de la barra lateral, con el icono que las identifica en toda la interfaz. */
export const NAV: NavItem[] = [
  { id: 'factory', label: 'Factoría', icon: Factory },
  { id: 'projects', label: 'Proyectos', icon: FolderOpen },
  { id: 'orchestration', label: 'Orquestación', icon: Network },
  { id: 'pipeline', label: 'Pipeline', icon: Workflow },
  { id: 'tasks', label: 'Tareas', icon: ListChecks },
  { id: 'roles', label: 'Roles', icon: UserCog },
  { id: 'sessions', label: 'Sesiones', icon: Layers },
  { id: 'usage', label: 'Consumo', icon: Coins },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

/** La guía va aparte, al pie de la barra lateral. */
export const GUIDE: NavItem = { id: 'guide', label: 'Cómo se usa', icon: BookOpen };

export const NAV_BY_ID = Object.fromEntries(
  [...NAV, GUIDE].map((item) => [item.id, item]),
) as Record<View, NavItem>;

/** Tamaño y trazo comunes de los iconos: lineales y finos. */
export const ICON = { size: 16, strokeWidth: 1.75 } as const;
