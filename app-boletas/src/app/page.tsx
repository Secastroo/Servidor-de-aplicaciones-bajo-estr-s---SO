'use client';

import { useEffect, useState } from 'react';
import Grafica from './Grafica';

// Un color fijo por mecanismo en todas las gráficas (paleta validada para fondo oscuro)
const C = { fila: '#338ced', reportes: '#e76624', registro: '#00a888', silla: '#d28e05' };

const TARJETAS = [
  { id: 'fila', titulo: '1. Fila virtual', texto: 'Miles de peticiones web al tiempo (satura Node).', conexiones: 100, unidad: 'peticiones/s' },
  { id: 'reportes', titulo: '2. Reportes de taquilla', texto: 'Consultas pesadas con JOIN (satura la CPU de PostgreSQL).', conexiones: 10, unidad: 'consultas/s' },
  { id: 'registro', titulo: '3. Registro de intentos', texto: 'Inserciones por lotes (estresa el disco).', conexiones: 5, unidad: 'filas/s' },
  { id: 'silla', titulo: '4. La misma silla', texto: 'Todos compran las mismas 3 sillas (bloqueos).', conexiones: 20, unidad: 'compras/s' },
];

export default function Panel() {
  const [estado, setEstado] = useState<any>(null);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState('');
  const [tablas, setTablas] = useState<any>(null);

  useEffect(() => {
    const leer = () => fetch('/api/estado', { cache: 'no-store' }).then((r) => r.json()).then(setEstado).catch(() => {});
    leer();
    const t = setInterval(leer, 1000);
    const leerTablas = () => fetch('/api/procesos', { cache: 'no-store' }).then((r) => r.json()).then(setTablas).catch(() => {});
    leerTablas();
    const t2 = setInterval(leerTablas, 2000);
    return () => { clearInterval(t); clearInterval(t2); };
  }, []);

  async function enviar(url: string, cuerpo: object) {
    setAviso('Trabajando…');
    const r = await fetch(url, { method: 'POST', body: JSON.stringify(cuerpo) }).then((x) => x.json()).catch((e) => ({ error: String(e) }));
    setAviso(r.error ?? '');
  }

  const campo = (clave: string, etiqueta: string, def: number) => (
    <label>{etiqueta}
      <input type="number" value={valores[clave] ?? def} onChange={(e) => setValores({ ...valores, [clave]: e.target.value })} />
    </label>
  );
  const a = estado?.actual;

  return (
    <main>
      <h1>Boletas para el concierto: panel de estrés</h1>
      <p>
        <button onClick={() => enviar('/api/datos', {})}>Preparar datos</button>{' '}
        <a className="boton" href="/api/csv">Descargar CSV</a> <span className="error">{aviso}</span>
      </p>
      <div className="fila">
        {[['CPU', a ? `${a.cpu}%` : '–'], ['RAM', a ? `${a.ram}%` : '–'], ['Carga (1 min)', a?.carga ?? '–'],
          ['Conexiones activas', a?.activas ?? '–'], ['Esperando bloqueo', a?.esperandoLock ?? '–']].map(([t, v]) => (
          <div className="caja" key={t}>{t}<div className="grande">{v}</div></div>
        ))}
      </div>
      <h2>📈 Últimos 60 segundos <small>(una muestra por segundo · pasa el mouse para ver los valores)</small></h2>
      <div className="graficas">
        <Grafica titulo="CPU y RAM del sistema" unidad="%" maximo={100} datos={estado?.historial ?? []} series={[
          { clave: 'cpu', nombre: 'CPU', color: C.fila }, { clave: 'ram', nombre: 'RAM', color: C.reportes }]} />
        <Grafica titulo="Carga promedio (1 min)" unidad="procesos" datos={estado?.historial ?? []}
          referencia={{ valor: 12, texto: '12 hilos' }} series={[{ clave: 'carga', nombre: 'Carga', color: C.fila }]} />
        <Grafica titulo="Conexiones de PostgreSQL" unidad="conexiones" datos={estado?.historial ?? []} series={[
          { clave: 'activas', nombre: 'Activas', color: C.fila }, { clave: 'esperandoLock', nombre: 'Esperando bloqueo', color: C.reportes }]} />
        <Grafica titulo="Latencia por mecanismo" unidad="ms" datos={estado?.historial ?? []} series={[
          { clave: 'fila_ms', nombre: 'Fila', color: C.fila, sinCeros: true }, { clave: 'reportes_ms', nombre: 'Reportes', color: C.reportes, sinCeros: true },
          { clave: 'registro_ms', nombre: 'Registro', color: C.registro, sinCeros: true }, { clave: 'silla_ms', nombre: 'Silla', color: C.silla, sinCeros: true }]} />
        <Grafica titulo="Operaciones por segundo" unidad="op/s" datos={estado?.historial ?? []} series={[
          { clave: 'fila_ops', nombre: 'Fila', color: C.fila }, { clave: 'reportes_ops', nombre: 'Reportes', color: C.reportes },
          { clave: 'silla_ops', nombre: 'Silla', color: C.silla }]} />
        <Grafica titulo="Registro de intentos" unidad="filas/s" datos={estado?.historial ?? []}
          series={[{ clave: 'registro_ops', nombre: 'Filas insertadas', color: C.registro }]} />
      </div>

      <div className="fila">
        {TARJETAS.map((t) => {
          const m = estado?.mecanismos[t.id];
          return (
            <div className="caja" key={t.id}>
              <h3>{t.titulo} {m?.activo ? '🟢' : '⚪'}</h3>
              <p>{t.texto}</p>
              {campo(`${t.id}c`, 'Conexiones', t.conexiones)}
              {campo(`${t.id}d`, 'Duración (s)', 120)}
              {t.id === 'registro' && campo('lote', 'Tamaño del lote', 2000)}
              {m?.activo ? (
                <button className="parar" onClick={() => enviar('/api/control', { mecanismo: t.id, accion: 'detener' })}>Detener</button>
              ) : (
                <button onClick={() => enviar('/api/control', {
                  mecanismo: t.id, accion: 'iniciar', conexiones: valores[`${t.id}c`], duracion: valores[`${t.id}d`], lote: valores.lote,
                })}>Iniciar</button>
              )}
              <p>{m?.porSegundo ?? 0} {t.unidad}<br />Latencia: {m?.latencia ?? 0} ms<br />Total: {m?.operaciones ?? 0} · Errores: {m?.errores ?? 0}</p>
              {m?.ultimoError && <p className="error">{m.ultimoError}</p>}
            </div>
          );
        })}
      </div>

      <h2>🖥️ Procesos del sistema <small>(los 12 que más CPU usan · {tablas?.origen ?? '…'})</small></h2>
      <Tabla filas={tablas?.procesos} columnas={[
        ['PID', 'pid'], ['Proceso', 'nombre'], ['Contenedor', 'contenedor'], ['Estado', 'estado'],
        ['Hilos', 'hilos'], ['CPU %', 'cpu'], ['RAM MB', 'ramMB'], ['Comando', 'comando'],
      ]} />
      <p className="nota">CPU % como en htop: 100 % es un núcleo completo. Estado: R = corriendo, S = dormido, D = esperando disco.</p>

      <h2>📦 Recursos por contenedor</h2>
      <Tabla filas={tablas?.contenedores} columnas={[
        ['Contenedor', 'contenedor'], ['Procesos', 'procesos'], ['CPU %', 'cpu'], ['RAM MB', 'ramMB'],
      ]} />

      <h2>🐘 Conexiones de PostgreSQL <small>(pg_stat_activity)</small></h2>
      <Tabla filas={tablas?.conexiones} columnas={[
        ['PID', 'pid'], ['Aplicación', 'aplicacion'], ['Estado', 'estado'], ['Espera', 'espera'],
        ['Segundos', 'segundos'], ['Consulta', 'consulta'],
      ]} />

      <h2>🔒 Bloqueos <small>(pg_locks · transacciones esperando)</small></h2>
      <Tabla filas={tablas?.bloqueos} columnas={[
        ['PID que espera', 'pid'], ['Aplicación', 'aplicacion'], ['Bloqueado por', 'bloqueado_por'],
        ['Tipo', 'tipo'], ['Modo', 'modo'], ['Segundos', 'segundos'],
      ]} />
      {tablas?.error && <p className="error">PostgreSQL: {tablas.error}</p>}
    </main>
  );
}

function Tabla({ filas, columnas }: { filas?: any[]; columnas: [string, string][] }) {
  if (!filas) return <p className="nota">Cargando…</p>;
  if (!filas.length) return <p className="nota">Sin filas en este momento.</p>;
  return (
    <div className="tabla">
      <table>
        <thead><tr>{columnas.map(([t]) => <th key={t}>{t}</th>)}</tr></thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i}>{columnas.map(([t, k]) => (
              <td key={t}>{Array.isArray(f[k]) ? f[k].join(', ') || '–' : String(f[k] ?? '')}</td>
            ))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
