'use client';

import { useState } from 'react';

export type Serie = { clave: string; nombre: string; color: string; sinCeros?: boolean };
type Props = { titulo: string; unidad: string; datos: any[]; series: Serie[]; maximo?: number; referencia?: { valor: number; texto: string } };

const W = 340, H = 170, IZQ = 40, DER = 8, ARR = 10, ABA = 22;

function redondear(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v)!;
}
const fmt = (v: number) => (v >= 10000 ? `${Math.round(v / 1000)} k` : v >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));

/** Gráfica de líneas de las últimas muestras (una por segundo), con cursor y tooltip. */
export default function Grafica({ titulo, unidad, datos, series, maximo, referencia }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const valor = (f: any, s: Serie) => {
    const v = Number(f?.[s.clave]);
    return s.sinCeros && !v ? null : Number.isFinite(v) ? v : null;
  };
  const n = Math.max(datos.length, 2);
  const tope = maximo ?? redondear(Math.max(1, referencia?.valor ?? 0, ...datos.flatMap((f) => series.map((s) => valor(f, s) ?? 0))) * 1.1);
  const x = (i: number) => IZQ + (i / (n - 1)) * (W - IZQ - DER);
  const y = (v: number) => ARR + (1 - Math.min(v, tope) / tope) * (H - ARR - ABA);
  const camino = (s: Serie) => {
    let d = '', abierto = false;
    datos.forEach((f, i) => {
      const v = valor(f, s);
      if (v === null) { abierto = false; return; }
      d += `${abierto ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      abierto = true;
    });
    return d;
  };
  const mover = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - r.left) / r.width) * (W - IZQ - DER);
    setHover(Math.max(0, Math.min(datos.length - 1, Math.round((fx / (W - IZQ - DER)) * (n - 1)))));
  };
  const f = hover !== null ? datos[hover] : null;
  const ultimo = datos.at(-1);

  return (
    <div className="caja grafica">
      <div className="grafica-titulo">{titulo} <span>({unidad})</span></div>
      {series.length > 1 && (
        <div className="leyenda">
          {series.map((s) => (
            <span key={s.clave}><i style={{ background: s.color }} />{s.nombre} <b>{ultimo ? fmt(valor(ultimo, s) ?? 0) : '–'}</b></span>
          ))}
        </div>
      )}
      {series.length === 1 && <div className="leyenda"><span>Ahora: <b>{ultimo ? fmt(valor(ultimo, series[0]) ?? 0) : '–'}</b></span></div>}
      <div style={{ position: 'relative' }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${titulo}, últimos ${datos.length} segundos`}>
          {[0, 0.5, 1].map((p) => (
            <g key={p}>
              <line x1={IZQ} x2={W - DER} y1={y(tope * p)} y2={y(tope * p)} className="rejilla" />
              <text x={IZQ - 6} y={y(tope * p) + 4} className="eje" textAnchor="end">{fmt(tope * p)}</text>
            </g>
          ))}
          {referencia && referencia.valor <= tope && (
            <g>
              <line x1={IZQ} x2={W - DER} y1={y(referencia.valor)} y2={y(referencia.valor)} className="referencia" />
              <text x={W - DER} y={y(referencia.valor) - 4} className="eje" textAnchor="end">{referencia.texto}</text>
            </g>
          )}
          <text x={IZQ} y={H - 6} className="eje">−{datos.length} s</text>
          <text x={W - DER} y={H - 6} className="eje" textAnchor="end">ahora</text>
          {series.map((s) => <path key={s.clave} d={camino(s)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />)}
          {hover !== null && f && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={ARR} y2={H - ABA} className="cursor" />
              {series.map((s) => { const v = valor(f, s); return v === null ? null : <circle key={s.clave} cx={x(hover)} cy={y(v)} r={4} fill={s.color} stroke="#1e293b" strokeWidth={2} />; })}
            </g>
          )}
          <rect x={IZQ} y={ARR} width={W - IZQ - DER} height={H - ARR - ABA} fill="transparent" onMouseMove={mover} onMouseLeave={() => setHover(null)} />
        </svg>
        {hover !== null && f && (
          <div className="tooltip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <div className="tt-hora">{String(f.hora).slice(11, 19)}</div>
            {series.map((s) => <div key={s.clave}><i style={{ background: s.color }} />{s.nombre}: <b>{valor(f, s) === null ? '–' : fmt(valor(f, s)!)}</b> {unidad}</div>)}
          </div>
        )}
      </div>
    </div>
  );
}
