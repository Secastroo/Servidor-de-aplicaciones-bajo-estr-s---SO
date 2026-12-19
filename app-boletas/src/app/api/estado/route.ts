import { motor } from '@/lib/motor';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { m, historial } = motor();
  const mecanismos = Object.fromEntries(Object.entries(m).map(([id, e]) => [id, {
    activo: e.activo, porSegundo: e.porSegundo, latencia: e.latencia,
    operaciones: e.operaciones, errores: e.errores, ultimoError: e.ultimoError,
  }]));
  return Response.json({ mecanismos, actual: historial.at(-1) ?? null, historial: historial.slice(-60) });
}
