import type { z } from 'zod';
import type { PipelineViewOutputSchema } from '../utils/pipelineOutputSchema';

export type PipelineViewOutput = z.infer<typeof PipelineViewOutputSchema>;
