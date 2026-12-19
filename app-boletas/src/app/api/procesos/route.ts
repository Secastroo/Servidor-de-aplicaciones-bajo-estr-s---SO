import { leerProcesos, leerPostgres } from '@/lib/procesos';

export const dynamic = 'force-dynamic';

/** Datos de las cuatro tablas del panel. */
export async function GET() {
  const sistema = leerProcesos();
  const postgres = await leerPostgres().catch((e) => ({ conexiones: [], bloqueos: [], error: String(e.message ?? e) }));
  return Response.json({ ...sistema, ...postgres });
}
