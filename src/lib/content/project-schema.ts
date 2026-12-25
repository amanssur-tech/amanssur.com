import { z } from "zod";

import { projectMeta } from "../../content/projects/metadata";

const Copy = z.object({
  title: z.string(),
  description: z.string(),
  features: z.array(z.string()),
});

const Project = z.object({
  tech: z.array(z.string()),
  liveUrl: z.url().optional(),
  liveLabel: z
    .object({ en: z.string(), de: z.string(), "fa-AF": z.string() })
    .optional(),
  repoUrl: z.url().optional(),
  heroImage: z.string(),
  hideLiveUrl: z.boolean().optional(),
  hideRepoUrl: z.boolean().optional(),
  published: z.boolean(),
  copy: z.object({
    en: Copy,
    de: Copy,
    "fa-AF": Copy,
  }),
});

const projectMetaSchema = z.record(z.string(), Project);

/**
 * Project markdown carries only bodies, so its shared metadata is validated
 * when the content config loads during a build instead of at client module
 * evaluation.
 */
export const validateProjectMetadata = (): void => {
  projectMetaSchema.parse(projectMeta);
};
