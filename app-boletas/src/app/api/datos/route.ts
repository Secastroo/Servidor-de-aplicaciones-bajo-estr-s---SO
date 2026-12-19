import { prepararDatos } from '@/lib/datos';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    await prepararDatos();
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
