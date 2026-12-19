import fs from 'node:fs';
import { poolMonitor } from './db';

/**
 * Procesos del Linux anfitrión (WSL). docker-compose monta el /proc del anfitrión
 * en /host/proc en solo lectura; sin ese montaje solo se ven los procesos del contenedor.
 */
const RAIZ = fs.existsSync('/host/proc/1/stat') ? '/host/proc' : '/proc';
const HZ = 100;          // ticks de reloj por segundo en Linux
const PAGINA = 4096;     // tamaño de página en bytes

type Proceso = { pid: number; nombre: string; comando: string; contenedor: string; estado: string; hilos: number; cpu: number; ramMB: number };
let anterior = new Map<number, number>();
let tAnterior = 0;
const cacheContenedor = new Map<number, string>();

function leer(ruta: string) {
  try { return fs.readFileSync(ruta, 'utf8'); } catch { return ''; }
}

/** Nombre del contenedor deducido de lo que corre en el proceso. */
function deducirContenedor(pid: number, nombre: string, comando: string) {
  const cg = leer(`${RAIZ}/${pid}/cgroup`);
  // Los procesos de este mismo contenedor se ven en la raíz de su propio cgroup ("0::/")
  if (RAIZ === '/host/proc' && cg.trim() === '0::/') return 'web';
  const id = cg.match(/docker[-/]([0-9a-f]{12})/)?.[1];
  if (!id) return 'WSL (fuera de Docker)';
  const c = `${nombre} ${comando}`;
  if (/postgres/.test(c)) return 'postgres';
  if (/next-server|node server\.js/.test(c)) return 'web';
  if (/jupyter|ipykernel/.test(c)) return 'jupyter';
  if (/pgadmin|gunicorn/.test(c)) return 'pgadmin';
  return `contenedor ${id}`;
}

export function leerProcesos() {
  const ahora = Date.now();
  const dt = tAnterior ? (ahora - tAnterior) / 1000 : 0;
  const nuevos = new Map<number, number>();
  const lista: Proceso[] = [];
  for (const d of fs.readdirSync(RAIZ)) {
    if (!/^\d+$/.test(d)) continue;
    const pid = Number(d);
    const stat = leer(`${RAIZ}/${pid}/stat`);
    if (!stat) continue;
    const fin = stat.lastIndexOf(')');
    const nombre = stat.slice(stat.indexOf('(') + 1, fin);
    const c = stat.slice(fin + 2).split(' ');   // c[0] es el campo 3 (estado)
    const ticks = Number(c[11]) + Number(c[12]); // utime + stime
    nuevos.set(pid, ticks);
    const previo = anterior.get(pid);
    const cpu = dt && previo !== undefined ? ((ticks - previo) / HZ / dt) * 100 : 0;
    const comando = leer(`${RAIZ}/${pid}/cmdline`).replace(/\0/g, ' ').trim() || `[${nombre}]`;
    if (!cacheContenedor.has(pid)) cacheContenedor.set(pid, deducirContenedor(pid, nombre, comando));
    lista.push({
      pid, nombre, comando: comando.slice(0, 90), contenedor: cacheContenedor.get(pid)!,
      estado: c[0], hilos: Number(c[17]), cpu: Math.round(cpu * 10) / 10,
      ramMB: Math.round((Number(c[21]) * PAGINA) / 1048576),
    });
  }
  for (const pid of cacheContenedor.keys()) if (!nuevos.has(pid)) cacheContenedor.delete(pid);
  anterior = nuevos;
  tAnterior = ahora;

  const grupos = new Map<string, { contenedor: string; procesos: number; cpu: number; ramMB: number }>();
  for (const p of lista) {
    const g = grupos.get(p.contenedor) ?? { contenedor: p.contenedor, procesos: 0, cpu: 0, ramMB: 0 };
    g.procesos++; g.cpu += p.cpu; g.ramMB += p.ramMB;
    grupos.set(p.contenedor, g);
  }
  return {
    origen: RAIZ === '/host/proc' ? 'anfitrión' : 'solo este contenedor',
    procesos: lista.sort((a, b) => b.cpu - a.cpu || b.ramMB - a.ramMB).slice(0, 12),
    contenedores: [...grupos.values()].map((g) => ({ ...g, cpu: Math.round(g.cpu) })).sort((a, b) => b.cpu - a.cpu),
  };
}

/** Conexiones y bloqueos de PostgreSQL. */
export async function leerPostgres() {
  const db = poolMonitor();
  const [conexiones, bloqueos] = await Promise.all([
    db.query(`
      SELECT pid, application_name AS aplicacion, state AS estado,
             coalesce(wait_event_type || ': ' || wait_event, '') AS espera,
             round(extract(epoch FROM now() - query_start)::numeric, 1) AS segundos,
             left(regexp_replace(query, '\\s+', ' ', 'g'), 70) AS consulta
      FROM pg_stat_activity
      WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
      ORDER BY (state = 'active') DESC, segundos DESC NULLS LAST
      LIMIT 25`),
    db.query(`
      SELECT a.pid, a.application_name AS aplicacion, pg_blocking_pids(a.pid) AS bloqueado_por,
             l.locktype AS tipo, l.mode AS modo,
             round(extract(epoch FROM now() - a.query_start)::numeric, 1) AS segundos
      FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
      WHERE NOT l.granted
      ORDER BY segundos DESC
      LIMIT 25`),
  ]);
  return { conexiones: conexiones.rows, bloqueos: bloqueos.rows };
}
