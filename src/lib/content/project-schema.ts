import { z } from "zod";

import { projectMeta } from "../../content/projects/metadata";

const Summary = z.object({
  challenge: z.string().min(1),
  role: z.string().min(1),
  solution: z.string().min(1),
  outcome: z.string().min(1),
});

const Copy = z.object({
  title: z.string(),
  description: z.string(),
  relatedDescription: z.string().min(1),
  summary: Summary,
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
  related: z
    .object({
      projects: z.array(z.string()).optional(),
      articles: z.array(z.string()).optional(),
    })
    .optional(),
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
