#!/usr/bin/env bash
# Notebook ORIGINAL del profesor (solo IMG_SIZE = 1500, como indica la guía para nuestra RAM).
# Registra memoria, swap y CPU hasta que el entrenamiento termina o el sistema lo mata (OOM Killer).
# Uso, desde la carpeta del proyecto:
#   bash prueba_original.sh                 (notebook solo)
#   MODO=simultaneo bash prueba_original.sh (notebook + fila virtual + reportes)
cd "$(dirname "$0")" || exit 1
MODO=${MODO:-solo}; MAXIMO=${MAXIMO:-900}; RECUPERA=${RECUPERA:-60}
API=http://localhost:3000/api
DIR=evidencias/original_$MODO; mkdir -p "$DIR"
PIDS=(); TERMINADO=0

decir() { echo "[$(date +%H:%M:%S)] $*" | tee -a "$DIR/bitacora.txt"; }
mecanismo() { curl -s -m 30 -X POST "$API/control" -d "{\"mecanismo\":\"$1\",\"accion\":\"$2\",\"duracion\":1200}" >/dev/null; }
limpiar() {
  [ "$TERMINADO" = 1 ] && return; TERMINADO=1
  [ "$MODO" = simultaneo ] && { mecanismo fila detener; mecanismo reportes detener; }
  [ ${#PIDS[@]} -gt 0 ] && kill "${PIDS[@]}" 2>/dev/null
  docker compose up -d --force-recreate jupyter >/dev/null 2>&1
}
trap 'limpiar; exit 130' INT TERM

echo "Te pedirá tu contraseña de Ubuntu una vez (para leer el registro del OOM Killer al final)."
sudo -v || exit 1
[ "$MODO" = simultaneo ] && { curl -s -m 10 "$API/estado" >/dev/null || { echo "La app no responde. Corre: docker compose up -d"; exit 1; }; }
: > "$DIR/bitacora.txt"
decir "Modo: $MODO. Preparando Jupyter"
docker compose up -d --force-recreate jupyter >/dev/null 2>&1; sleep 10

# Copia del original con IMG_SIZE = 1500; se quita la celda del pip install (las librerías ya están)
docker exec -i -w /notebooks jupyter python - <<'PY' || { echo "No se pudo preparar el notebook"; exit 1; }
import json
n = json.load(open('training_ai_model.ipynb'))
n['cells'] = [c for c in n['cells'] if not ''.join(c['source']).startswith('!pip')]
cambios = 0
for c in n['cells']:
    s = ''.join(c['source'])
    if 'IMG_SIZE = 5000' in s:
        c['source'] = s.replace('IMG_SIZE = 5000', 'IMG_SIZE = 1500').splitlines(True); cambios += 1
assert cambios == 1
json.dump(n, open('original_1500.ipynb', 'w'))
PY

vmstat -t 1 > "$DIR/vmstat.txt" & PIDS+=($!)
( while true; do date +%H:%M:%S; free -m; sleep 2; done ) > "$DIR/free.txt" & PIDS+=($!)
( while true; do date +%H:%M:%S; docker stats --no-stream; sleep 3; done ) > "$DIR/docker_stats.txt" & PIDS+=($!)
sleep 10
if [ "$MODO" = simultaneo ]; then
  decir "Iniciando fila virtual y reportes"; mecanismo fila iniciar; mecanismo reportes iniciar; sleep 20
fi

decir "Iniciando el notebook original (IMG_SIZE = 1500). El PC puede ponerse lento."
INICIO=$(date +%s)
docker exec -w /notebooks jupyter jupyter nbconvert --to notebook --execute original_1500.ipynb \
  --output original_salida.ipynb --ExecutePreprocessor.timeout=-1 > "$DIR/notebook.log" 2>&1 &
NB=$!
while kill -0 $NB 2>/dev/null && [ $(( $(date +%s) - INICIO )) -lt "$MAXIMO" ]; do
  printf '\r   Entrenando: %4s s ' $(( $(date +%s) - INICIO )); sleep 5
done; echo
DURO=$(( $(date +%s) - INICIO ))
if kill -0 $NB 2>/dev/null; then
  decir "El notebook sigue vivo tras $DURO s; se detiene la prueba"; RESULTADO="siguió corriendo $DURO s"
elif grep -qiE 'DeadKernel|died|Killed' "$DIR/notebook.log"; then
  decir "El kernel del notebook murió a los $DURO s"; RESULTADO="el kernel murió a los $DURO s"
elif grep -q 'ENTRENAMIENTO FINALIZADO' notebooks/original_salida.ipynb 2>/dev/null; then
  decir "El notebook terminó bien en $DURO s"; RESULTADO="terminó bien en $DURO s"
else
  decir "El notebook terminó con error a los $DURO s (ver notebook.log)"; RESULTADO="error a los $DURO s"
fi

decir "Recuperación: $RECUPERA s"
[ "$MODO" = simultaneo ] && { mecanismo fila detener; mecanismo reportes detener; }
sleep "$RECUPERA"
sudo dmesg -T 2>/dev/null | grep -iE 'out of memory|oom-kill|killed process' | tail -20 > "$DIR/oom_killer.txt"
limpiar
rm -f notebooks/original_1500.ipynb notebooks/original_salida.ipynb

python3 - "$DIR" "$RESULTADO" <<'PY' | tee "$DIR/resumen.txt"
import sys, re
d, resultado = sys.argv[1], sys.argv[2]
v = [l.split() for l in open(f'{d}/vmstat.txt') if re.match(r'\s*\d', l)]
col = lambda i: [int(x[i]) for x in v] or [0]
oom = open(f'{d}/oom_killer.txt').read().strip()
print(f'Resultado:                      {resultado}')
print(f'Swap máxima usada:              {max(col(2)) // 1024} MB')
print(f'RAM libre mínima:               {min(col(3)) // 1024} MB')
print(f'Swap entrando/saliendo (máx):   {max(col(6))} / {max(col(7))} KB/s')
print(f'Procesos en cola (r, máx):      {max(col(0))}')
print(f'Procesos bloqueados (b, máx):   {max(col(1))}')
print(f'CPU esperando disco (wa, máx):  {max(col(15))} %')
print('OOM Killer:                     ' + (oom.splitlines()[-1][:110] if oom else 'no aparece en dmesg'))
PY
decir "Listo. Archivos en $DIR/"
