import { z } from 'zod';

export const imageSettings = z.object({
  provider: z.enum(['auto', 'openai', 'openrouter']),
  model: z
    .string()
    .trim()
    .max(128)
    .regex(/^[a-zA-Z0-9._:/-]*$/),
});
export type ImageSettingsValue = z.infer<typeof imageSettings>;
export const imageDefaults = {
  openai: 'gpt-image-2.5-sunburst',
  openrouter: 'black-forest-labs/flux.2-pro',
};
export interface ArtPlan {
  project: string;
  id: string;
  title: string;
  parts: { label: string; done: boolean }[];
}
export interface ArtState {
  project: string;
  plan: string;
  enabled: boolean;
  version?: string;
  model?: string;
  error?: string;
  generating?: boolean;
}
export interface ArtDashboard {
  plans: ArtPlan[];
  images: ArtState[];
  target: string | null;
  settings: ImageSettingsValue;
}
