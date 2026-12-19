import { MECANISMOS, Id, iniciar, detener } from '@/lib/motor';

export const dynamic = 'force-dynamic';

/** POST { mecanismo, accion: 'iniciar' | 'detener', conexiones, duracion, lote } */
export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  if (!Object.hasOwn(MECANISMOS, b.mecanismo)) return Response.json({ error: 'Mecanismo desconocido' }, { status: 400 });
  try {
    if (b.accion === 'iniciar') await iniciar(b.mecanismo as Id, b);
    else await detener(b.mecanismo as Id);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
