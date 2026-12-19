import { Pool } from 'pg';

/** Cada uso tiene su propio pool, así en pg_stat_activity se distingue por application_name. */
export function crearPool(nombre: string, max: number) {
  const pool = new Pool({
    host: process.env.POSTGRES_HOST || 'postgres',
    port: Number(process.env.POSTGRES_PORT || 5432),
    user: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB,
    application_name: nombre,
    max,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (e) => console.error(nombre, e.message));
  return pool;
}

const g = globalThis as unknown as { web?: Pool; monitor?: Pool };
export const poolWeb = () => (g.web ??= crearPool('boletas-web', 5));
export const poolMonitor = () => (g.monitor ??= crearPool('boletas-monitor', 1));
