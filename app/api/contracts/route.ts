import { contractParamsSchema, contractService } from '@/lib/contracts/contractService';
import { toErrorResponse, ValidationError } from '@/lib/errors';
import { parseJson } from '@/lib/http/parse';
import { z } from 'zod';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const configParamSchema = z.record(z.string(), z.unknown());

export const GET = async (req: Request) => {
  try {
    const url = new URL(req.url);
    const defKey = url.searchParams.get('def') ?? '';
    const kindParam = url.searchParams.get('kind') ?? '';
    let instanceConfig: Record<string, unknown> | null = null;
    const rawConfig = url.searchParams.get('config');
    if (rawConfig) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawConfig);
      } catch {
        throw new ValidationError('invalid config JSON');
      }
      const configResult = configParamSchema.safeParse(parsed);
      if (!configResult.success) {
        throw new ValidationError('config must be a JSON object');
      }
      instanceConfig = configResult.data;
    }
    return await contractService.resolve({
      def: defKey || undefined,
      kind: kindParam || undefined,
      name: url.searchParams.get('name') ?? undefined,
      config: instanceConfig,
    });
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};

export const POST = async (req: Request) => {
  try {
    const body = await parseJson(req, contractParamsSchema);
    return await contractService.resolve(body);
  } catch (e: unknown) {
    return toErrorResponse(e);
  }
};
