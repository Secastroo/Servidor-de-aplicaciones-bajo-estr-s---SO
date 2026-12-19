import fs from 'node:fs';

// Dentro del contenedor, /proc muestra la CPU y la RAM de todo el Linux anfitrión.
function leerCpu() {
  const v = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number);
  return { libre: v[3] + v[4], total: v.reduce((a, b) => a + b, 0) };
}
let antes = leerCpu();

export function medirSistema() {
  const ahora = leerCpu();
  const total = ahora.total - antes.total;
  const cpu = total > 0 ? 100 * (1 - (ahora.libre - antes.libre) / total) : 0;
  antes = ahora;
  const mem = fs.readFileSync('/proc/meminfo', 'utf8');
  const kb = (c: string) => Number(mem.match(new RegExp(`^${c}:\\s+(\\d+)`, 'm'))?.[1] ?? 0);
  const ram = 100 * (1 - kb('MemAvailable') / kb('MemTotal'));
  const carga = Number(fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]);
  return { cpu: Math.round(cpu), ram: Math.round(ram), carga };
}
