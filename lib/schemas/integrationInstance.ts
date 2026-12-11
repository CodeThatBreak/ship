import 'server-only';

import { z } from 'zod';

import { TaskFieldMappingConfigSchema } from '@/modules/taskMapping/schemas';

const httpsBaseUrl = z
  .string()
  .trim()
  .min(1)
  .superRefine((value, ctx) => {
    try {
      const url = new URL(value.includes('://') ? value : `https://${value}`);
      if (url.protocol !== 'https:') {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'baseUrl must use https' });
      }
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'baseUrl must be a valid https URL' });
    }
  });

const hasBaseUrl = (body: { baseUrl?: string }): boolean => Boolean((body.baseUrl ?? '').trim());

/**
 * Instance-level default MR labels: trimmed, empties dropped, deduped at the
 * boundary so the stored list is always clean.
 */
const instanceLabels = z.array(z.string()).transform(labels => [
  ...new Set(labels.map(label => label.trim()).filter(Boolean)),
]);

export const gitHostInstanceCreateBodySchema = z
  .object({
    name: z.string().nullable().optional(),
    baseUrl: httpsBaseUrl.optional(),
    token: z.string().min(1),
    labels: instanceLabels.optional(),
  })
  .refine(hasBaseUrl, { message: 'baseUrl and token are required', path: ['baseUrl'] })
  .transform(body => ({
    name: body.name ?? null,
    baseUrl: (body.baseUrl ?? '').trim(),
    token: body.token,
    labels: body.labels,
  }));

export type GitHostInstanceCreateBody = z.infer<typeof gitHostInstanceCreateBodySchema>;

export const gitHostInstancePatchBodySchema = z.object({
    name: z.string().nullable().optional(),
  baseUrl: httpsBaseUrl.optional(),
  token: z.string().optional(),
  /** absent = keep the stored labels; an array (possibly empty) replaces them */
  labels: instanceLabels.nullable().optional(),
});

export const gitHostInstanceTestBodySchema = z.object({
  baseUrl: httpsBaseUrl.optional(),
  token: z.string().optional(),
});

export const taskInstanceCreateBodySchema = z
  .object({
    name: z.string().nullable().optional(),
    baseUrl: httpsBaseUrl.optional(),
    email: z.string().min(1),
    token: z.string().min(1),
  })
  .refine(hasBaseUrl, { message: 'baseUrl and token are required', path: ['baseUrl'] })
  .transform(body => ({
    name: body.name ?? null,
    baseUrl: (body.baseUrl ?? '').trim(),
    email: body.email.trim(),
    token: body.token,
  }));

export type TaskInstanceCreateBody = z.infer<typeof taskInstanceCreateBodySchema>;

export const taskInstancePatchBodySchema = z.object({
  name: z.string().nullable().optional(),
  baseUrl: httpsBaseUrl.optional(),
  email: z.string().optional(),
  token: z.string().optional(),
  /**
   * Per-instance task field-mapping rules (docs/canonical-task-fields-plan.md)
   * — validated against the shared schema; nullable to allow clearing the
   * rules back to defaults-only. Only providers with a mapping surface
   * consume it.
   */
  fieldMappings: TaskFieldMappingConfigSchema.nullable().optional(),
});

export const taskInstanceTestBodySchema = z.object({
  baseUrl: httpsBaseUrl.optional(),
  email: z.string().optional(),
  token: z.string().optional(),
});
