import type { z } from 'zod';
import type { PipelineViewOutputSchema } from '../utils/pipelineOutput';

export type PipelineViewOutput = z.infer<typeof PipelineViewOutputSchema>;
