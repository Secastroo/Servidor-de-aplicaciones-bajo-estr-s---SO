'use client';

import { useEffect, useState } from 'react';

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

  useEffect(() => {
    const leer = () => fetch('/api/estado', { cache: 'no-store' }).then((r) => r.json()).then(setEstado).catch(() => {});
    leer();
    const t = setInterval(leer, 1000);
    return () => clearInterval(t);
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
    </main>
  );
}
