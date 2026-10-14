import { ok } from '@yomuko/contracts';

export async function GET() {
  return Response.json(ok({ status: 'ok', service: 'web' }));
}
