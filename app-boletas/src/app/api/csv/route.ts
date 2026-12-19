import { motor } from '@/lib/motor';

export const dynamic = 'force-dynamic';

/** Últimos 15 minutos de métricas, para las tablas del informe. */
export async function GET() {
  const h = motor().historial;
  const columnas = h.length ? Object.keys(h[h.length - 1]) : [];
  const csv = [columnas.join(','), ...h.map((f) => columnas.map((c) => f[c] ?? '').join(','))].join('\n');
  return new Response(csv, {
    headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="metricas.csv"' },
  });
}
