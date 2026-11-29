import { z } from "zod";

/** Client-safe mirror of the engine's current PipelineOutput contract. */
export const PipelineViewOutputSchema = z.object({
  pipelineId: z.number().int().positive().nullable(),
  status: z.string().min(1),
  fixes: z.number().int().nonnegative(),
  branchName: z.string().optional(),
  timedOut: z.boolean().optional(),
  watchOnly: z.boolean().optional(),
  mrState: z.string().optional(),
});

/** Missing output is a not-yet-run node; malformed output fails loudly. */
export function parsePipelineOutput(
  output: Record<string, unknown> | null | undefined,
): z.infer<typeof PipelineViewOutputSchema> | null {
  if (!output) return null;
  return PipelineViewOutputSchema.parse(output);
}
