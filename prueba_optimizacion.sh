#!/usr/bin/env bash
# Optimización: compara las dos cargas SIN límite y CON la CPU de un contenedor limitada (docker update --cpus).
# Uso, desde la carpeta del proyecto:
#   bash prueba_optimizacion.sh                          (limita jupyter a 2 CPU)
#   OBJETIVO=postgres LIMITE=4 bash prueba_optimizacion.sh (limita postgres a 4 CPU)
cd "$(dirname "$0")" || exit 1
FASE=${FASE:-240}; RECUPERA=${RECUPERA:-60}; LIMITE=${LIMITE:-2}; OBJETIVO=${OBJETIVO:-jupyter}; ASENTAR=${ASENTAR:-60}
API=http://localhost:3000/api
DIR=evidencias/optimizacion_$OBJETIVO; mkdir -p "$DIR"
PIDS=(); TERMINADO=0

decir() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$DIR/bitacora.txt"; }
mecanismo() { curl -s -m 30 -X POST "$API/control" -d "{\"mecanismo\":\"$1\",\"accion\":\"$2\",\"duracion\":900}" >/dev/null; }

limpiar() {
  [ "$TERMINADO" = 1 ] && return; TERMINADO=1
  mecanismo fila detener; mecanismo reportes detener
  [ ${#PIDS[@]} -gt 0 ] && kill "${PIDS[@]}" 2>/dev/null
  # Quitar el límite (0 = sin límite) y recrear Jupyter para detener el entrenamiento
  docker update --cpus 0 "$OBJETIVO" >/dev/null 2>&1
  docker compose up -d --force-recreate jupyter >/dev/null 2>&1
}
trap 'limpiar; exit 130' INT TERM

foto() {
  { echo "===== $1  $(date) ====="; uptime; free -h; docker stats --no-stream
    COLUMNS=160 top -b -n 1 -c | head -22; } > "$DIR/foto_$1.txt" 2>&1
  decir "Guardada la foto '$1'"
}
esperar() {
  local quedan=$1
  while [ "$quedan" -gt 0 ]; do
    printf '\r   %s: faltan %3s s ' "$2" "$quedan"
    sleep $(( quedan < 5 ? quedan : 5 )); quedan=$(( quedan - 5 ))
  done
  echo
}

curl -s -m 10 "$API/estado" >/dev/null || { echo "La app no responde. Corre: docker compose up -d"; exit 1; }
: > "$DIR/bitacora.txt"
decir "Preparando Jupyter"
docker compose up -d --force-recreate jupyter >/dev/null 2>&1; sleep 10
: > notebooks/batches.csv 2>/dev/null

# Copia del notebook que anota la hora de cada batch (10 épocas para que no termine antes)
docker exec -i -w /notebooks jupyter python - <<'PY' || { echo "No se pudo preparar el notebook"; exit 1; }
import json
open('batches.csv', 'w').close()
n = json.load(open('training_ajustado.ipynb'))
n['cells'] = [c for c in n['cells'] if not ''.join(c['source']).startswith('!pip')]
for c in n['cells']:
    s = ''.join(c['source'])
    if c['cell_type'] == 'code' and 'for epoch in range' in s:
        marca = "        monitor.snapshot()\n"
        assert marca in s and 'epochs = 3' in s
        s = s.replace(marca, marca + "        open('batches.csv', 'a').write(f'{time.time()},{epoch},{batch_idx}\\n')\n")
        c['source'] = s.replace('epochs = 3', 'epochs = 10').splitlines(True)
json.dump(n, open('medicion.ipynb', 'w'))
PY

vmstat -t 2 > "$DIR/vmstat.txt" & PIDS+=($!)
( while true; do date +%H:%M:%S; docker stats --no-stream; sleep 3; done ) > "$DIR/docker_stats.txt" & PIDS+=($!)

decir "Iniciando fila virtual, reportes y entrenamiento (SIN límite)"
mecanismo fila iniciar; mecanismo reportes iniciar
docker exec -w /notebooks jupyter jupyter nbconvert --to notebook --execute medicion.ipynb \
  --output medicion_salida.ipynb --ExecutePreprocessor.timeout=-1 > "$DIR/notebook.log" 2>&1 &
PIDS+=($!)
A=$(date +%s); esperar "$FASE" "Sin límite"; B=$(date +%s); foto 1_sin_limite

decir "Aplicando: docker update --cpus $LIMITE $OBJETIVO"
docker update --cpus "$LIMITE" "$OBJETIVO" >/dev/null || { decir "No se pudo aplicar el límite"; limpiar; exit 1; }
C=$(date +%s); esperar "$FASE" "$OBJETIVO con $LIMITE CPU"; D=$(date +%s); foto 2_con_limite

curl -s "$API/csv" > "$DIR/metricas_app.csv"
cp notebooks/batches.csv "$DIR/batches.csv" 2>/dev/null
decir "Deteniendo todo y quitando el límite"
limpiar
esperar "$RECUPERA" "Recuperación"
rm -f notebooks/medicion.ipynb notebooks/medicion_salida.ipynb notebooks/batches.csv

python3 - "$DIR" "$A" "$B" "$C" "$D" "$ASENTAR" "$OBJETIVO $LIMITE" <<'PY' | tee "$DIR/resumen.txt"
import sys, csv, datetime as dt
d = sys.argv[1]; a, b, c, e, s = map(int, sys.argv[2:7]); lim = sys.argv[7]
def leer(f):
    try: return open(f'{d}/{f}').read().splitlines()
    except FileNotFoundError: return []
filas = list(csv.DictReader(leer('metricas_app.csv')))
batches = [float(l.split(',')[0]) for l in leer('batches.csv')]
prom = lambda v, n=1: f'{sum(v)/len(v):.{n}f}' if v else '-'
def fase(ini, fin):
    ini += s  # se descarta el arranque de cada tramo
    R = [r for r in filas if ini <= dt.datetime.fromisoformat(r['hora'].replace('Z', '+00:00')).timestamp() < fin]
    T = [t for t in batches if ini <= t < fin]
    return [
        f'{(T[-1]-T[0])/(len(T)-1):.1f}' if len(T) > 1 else '-',
        prom([float(r['fila_ops']) for r in R]),
        prom([float(r['fila_ms']) for r in R if float(r['fila_ops']) > 0], 0),
        prom([float(r['reportes_ms']) for r in R if float(r['reportes_ops']) > 0], 0),
        prom([float(r['cpu']) for r in R], 0),
    ]
x, y = fase(a, b), fase(c, e)
print(f"{'Medida':36}{'Sin límite':>12}{lim + ' CPU':>18}")
for nombre, u, v in zip(['Entrenamiento (segundos por batch)', 'Fila virtual (peticiones/s)',
                         'Fila virtual (ms por petición)', 'Reportes (ms por consulta)', 'CPU total (%)'], x, y):
    print(f'{nombre:36}{u:>12}{v:>18}')
PY
decir "Listo. Archivos en $DIR/"
