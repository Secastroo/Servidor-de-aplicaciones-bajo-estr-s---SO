import { createHash } from 'node:crypto';
import { poolWeb } from '@/lib/db';

export const dynamic = 'force-dynamic';

/** Página que recibe la inundación: genera el turno de la fila y consulta la cartelera. */
export async function GET() {
  // Cálculo síncrono a propósito: ocupa el hilo principal de Node
  let turno = String(Math.random());
  for (let i = 0; i < 2000; i++) turno = createHash('sha256').update(turno).digest('hex');
  const r = await poolWeb().query('SELECT artista, ciudad FROM boletas.conciertos ORDER BY random() LIMIT 5');
  return Response.json({ turno: turno.slice(0, 12), cartelera: r.rows });
}
