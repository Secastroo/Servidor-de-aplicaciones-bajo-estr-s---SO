#!/usr/bin/env bash
# Prueba de estrés simultáneo (Actividad 2): monitores + app web + notebook + recuperación.
# Uso, desde la carpeta del proyecto:  bash prueba_estres.sh
cd "$(dirname "$0")" || exit 1
BASE=${BASE:-30}; CARGA=${CARGA:-360}; RECUPERA=${RECUPERA:-120}
API=http://localhost:3000/api
DIR=evidencias; mkdir -p "$DIR"
PIDS=()

decir() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$DIR/bitacora.txt"; }

mecanismo() { # $1 = fila|reportes   $2 = iniciar|detener
  curl -s -m 30 -X POST "$API/control" -d "{\"mecanismo\":\"$1\",\"accion\":\"$2\",\"duracion\":600}"; echo
}

parar_notebook() {
  docker exec jupyter python -c '
import psutil
for p in psutil.process_iter(["cmdline"]):
    if "nbconvert" in " ".join(p.info["cmdline"] or []) and p.pid != psutil.Process().pid and "-c" not in p.info["cmdline"]:
        for h in p.children(recursive=True) + [p]:
            try: h.kill()
            except psutil.NoSuchProcess: pass
' 2>/dev/null
}

limpiar() {
  mecanismo fila detener >/dev/null; mecanismo reportes detener >/dev/null
  parar_notebook
  [ ${#PIDS[@]} -gt 0 ] && kill "${PIDS[@]}" 2>/dev/null
  PIDS=()
}
trap 'limpiar; exit 130' INT TERM

foto() { # $1 = nombre del momento
  local f="$DIR/foto_$1.txt"
  { echo "===== $1  $(date) ====="
    echo "--- free -h";      free -h
    echo "--- uptime";       uptime
    echo "--- docker stats"; docker stats --no-stream
    echo "--- procesos (top)"; COLUMNS=160 top -b -n 1 -c | head -25
    echo "--- pg_stat_activity"
    docker exec -i postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT application_name, state, wait_event_type, count(*)
FROM pg_stat_activity WHERE application_name LIKE 'boletas%'
GROUP BY 1,2,3 ORDER BY 1,2;
SQL
  } > "$f" 2>&1
  decir "Guardada la foto '$1' en $f"
}

esperar() { # $1 = segundos  $2 = texto
  local quedan=$1
  while [ "$quedan" -gt 0 ]; do
    printf '\r   %s: faltan %3s s ' "$2" "$quedan"
    sleep $(( quedan < 5 ? quedan : 5 )); quedan=$(( quedan - 5 ))
  done
  echo
}

curl -s -m 10 "$API/estado" >/dev/null || { echo "La app no responde en localhost:3000. Corre: docker compose up -d"; exit 1; }
[ -f notebooks/training_ajustado.ipynb ] || { echo "Falta notebooks/training_ajustado.ipynb"; exit 1; }
: > "$DIR/bitacora.txt"

decir "Reiniciando Jupyter para liberar la memoria de la corrida anterior"
docker restart jupyter >/dev/null; sleep 10

decir "Iniciando vmstat, iostat y docker stats"
vmstat -t 2 > "$DIR/vmstat_estres.txt" & PIDS+=($!)
iostat -xz -t 2 > "$DIR/iostat_estres.txt" & PIDS+=($!)
( while true; do date +%H:%M:%S; docker stats --no-stream; sleep 3; done ) > "$DIR/docker_stats_estres.txt" & PIDS+=($!)

esperar "$BASE" "Estado inicial"
foto 1_inicial

decir "Iniciando fila virtual (HTTP) y reportes (consultas)"
mecanismo fila iniciar; mecanismo reportes iniciar
decir "Iniciando el entrenamiento del notebook"
docker exec -w /notebooks jupyter jupyter nbconvert --to notebook --execute training_ajustado.ipynb \
  --output ejecucion_estres.ipynb --ExecutePreprocessor.timeout=-1 > "$DIR/notebook.log" 2>&1 &
NB=$!; PIDS+=($NB)

esperar $(( CARGA / 2 )) "Las dos cargas activas"
kill -0 "$NB" 2>/dev/null || decir "OJO: el notebook ya no está corriendo; revisa $DIR/notebook.log"
foto 2_estres
esperar $(( CARGA - CARGA / 2 )) "Las dos cargas activas"
kill -0 "$NB" 2>/dev/null || decir "OJO: el notebook terminó o falló antes de tiempo; revisa $DIR/notebook.log"
foto 3_estres_final

decir "Deteniendo la app y el notebook"
mecanismo fila detener; mecanismo reportes detener
parar_notebook
esperar "$RECUPERA" "Recuperación"
foto 4_recuperacion
curl -s "$API/csv" > "$DIR/metricas_app.csv"
limpiar
decir "Listo. Archivos en $DIR/"
ls -lh "$DIR"
