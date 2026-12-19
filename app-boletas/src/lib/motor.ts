import type { Pool } from 'pg';
import { crearPool, poolMonitor } from './db';
import { medirSistema } from './sistema';

/**
 * Motor de estrés. Cada mecanismo lanza N "trabajadores" que repiten una operación
 * hasta que se detiene o se cumple la duración.
 */
export const MECANISMOS = {
  fila: { conexiones: 100, maximo: 500 },      // 1. Inundación HTTP: la fila virtual
  reportes: { conexiones: 10, maximo: 30 },    // 2. SELECT pesados: reportes de taquilla
  registro: { conexiones: 5, maximo: 20 },     // 3. INSERT por lotes: registro de intentos
  silla: { conexiones: 20, maximo: 40 },       // 4. Bloqueos: todos quieren la misma silla
} as const;
export type Id = keyof typeof MECANISMOS;

type Estado = {
  activo: boolean; corrida: number; conexiones: number; lote: number; operaciones: number;
  errores: number; latencia: number; porSegundo: number; ultimoError: string;
  previas: number; suma: number; hechas: number; pool: Pool | null; reloj?: NodeJS.Timeout;
};
type Muestra = Record<string, number | string>;

const nuevo = (): Estado => ({
  activo: false, corrida: 0, conexiones: 0, lote: 0, operaciones: 0, errores: 0, latencia: 0,
  porSegundo: 0, ultimoError: '', previas: 0, suma: 0, hechas: 0, pool: null,
});

const g = globalThis as unknown as { motor?: { m: Record<Id, Estado>; historial: Muestra[] } };

export function motor() {
  if (g.motor) return g.motor;
  const nucleo = { m: { fila: nuevo(), reportes: nuevo(), registro: nuevo(), silla: nuevo() }, historial: [] as Muestra[] };
  g.motor = nucleo;
  let pg = { activas: 0, esperandoLock: 0 };
  let consultando = false;
  setInterval(() => {
    if (!consultando) {
      consultando = true;
      poolMonitor()
        .query(`SELECT count(*) FILTER (WHERE state = 'active')::int AS activas,
                       count(*) FILTER (WHERE wait_event_type = 'Lock')::int AS "esperandoLock"
                FROM pg_stat_activity WHERE application_name LIKE 'boletas-%' AND pid <> pg_backend_pid()`)
        .then((r) => { pg = r.rows[0]; })
        .catch(() => {})
        .finally(() => { consultando = false; });
    }
    const muestra: Muestra = { hora: new Date().toISOString(), ...medirSistema(), ...pg };
    for (const [id, e] of Object.entries(nucleo.m)) {
      e.porSegundo = e.operaciones - e.previas;
      e.previas = e.operaciones;
      e.latencia = e.hechas ? Math.round(e.suma / e.hechas) : 0;
      e.suma = 0;
      e.hechas = 0;
      muestra[`${id}_ops`] = e.porSegundo;
      muestra[`${id}_ms`] = e.latencia;
    }
    nucleo.historial.push(muestra);
    if (nucleo.historial.length > 900) nucleo.historial.shift();
  }, 1000);
  return nucleo;
}

const azar = (n: number) => 1 + Math.floor(Math.random() * n);
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Una operación de cada mecanismo. Devuelve cuántas unidades procesó. */
const OPERACION: Record<Id, (e: Estado) => Promise<number>> = {
  async fila() {
    const r = await fetch(`http://127.0.0.1:${process.env.PORT || 3000}/api/cartelera`, {
      cache: 'no-store', signal: AbortSignal.timeout(15000),
    });
    await r.arrayBuffer();
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return 1;
  },
  async reportes(e) {
    await e.pool!.query(`
      SELECT c.artista, s.zona, p.ciudad, count(*) AS boletas, sum(s.precio) AS recaudo,
             count(DISTINCT v.comprador_id) AS compradores
      FROM boletas.ventas v
      JOIN boletas.sillas s ON s.id = v.silla_id
      JOIN boletas.conciertos c ON c.id = s.concierto_id
      JOIN boletas.compradores p ON p.id = v.comprador_id
      GROUP BY 1, 2, 3 ORDER BY recaudo DESC LIMIT 20`);
    return 1;
  },
  async registro(e) {
    await e.pool!.query(
      `INSERT INTO boletas.intentos (comprador_id, detalle)
       SELECT 1 + floor(random() * 30000)::int, repeat(md5(random()::text), 16) FROM generate_series(1, $1)`,
      [e.lote],
    );
    return e.lote;
  },
  async silla(e) {
    const c = await e.pool!.connect();
    try {
      await c.query('BEGIN');
      // Solo 3 sillas disputadas: las demás transacciones quedan en espera
      const silla = azar(3);
      await c.query('SELECT 1 FROM boletas.sillas WHERE id = $1 FOR UPDATE', [silla]);
      await c.query('SELECT pg_sleep(0.2)'); // simula el pago
      await c.query('UPDATE boletas.sillas SET reservas = reservas + 1 WHERE id = $1', [silla]);
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      c.release();
    }
    return 1;
  },
};

async function trabajar(id: Id, e: Estado, corrida: number) {
  while (e.activo && e.corrida === corrida) {
    const t = performance.now();
    try {
      const hechas = await OPERACION[id](e); // primero esperar y luego sumar
      e.operaciones += hechas;
      e.suma += performance.now() - t;
      e.hechas++;
      if (id === 'registro') await pausa(100); // evita llenar el disco en pocos minutos
    } catch (err) {
      if (!e.activo || e.corrida !== corrida) return;
      e.errores++;
      e.ultimoError = err instanceof Error ? err.message : String(err);
      await pausa(200);
    }
  }
}

const entero = (v: unknown, min: number, max: number, def: number) =>
  Number.isFinite(Number(v)) && v !== '' && v !== undefined ? Math.min(max, Math.max(min, Math.round(Number(v)))) : def;

export async function iniciar(id: Id, p: { conexiones?: unknown; duracion?: unknown; lote?: unknown }) {
  const e = motor().m[id];
  if (e.activo || e.pool) throw new Error('Ese mecanismo ya está en marcha');
  const def = MECANISMOS[id];
  const conexiones = entero(p.conexiones, 1, def.maximo, def.conexiones);
  const duracion = entero(p.duracion, 0, 3600, 120);
  Object.assign(e, nuevo(), {
    activo: true, corrida: e.corrida + 1, conexiones, lote: entero(p.lote, 1, 20000, 2000),
    pool: id === 'fila' ? null : crearPool(`boletas-${id}`, conexiones),
  });
  if (duracion) e.reloj = setTimeout(() => void detener(id), duracion * 1000);
  for (let i = 0; i < conexiones; i++) void trabajar(id, e, e.corrida);
}

export async function detener(id: Id) {
  const e = motor().m[id];
  if (!e.activo) return;
  e.activo = false;
  clearTimeout(e.reloj);
  if (!e.pool) return;
  await poolMonitor()
    .query(`SELECT pg_cancel_backend(pid) FROM pg_stat_activity WHERE application_name = $1 AND state <> 'idle'`, [`boletas-${id}`])
    .catch(() => {});
  await e.pool.end().catch(() => {});
  e.pool = null;
}
