# Mini-proyecto SO: servidor de aplicaciones bajo estrés
David Alejandro López Álvarez (2559790), Santiago Velandia Lozano (2559822), Sebastián Castro Cárdenas (2559772)
Tema: venta de boletas para un concierto.

## Servicios
| Servicio | Qué es | Dirección |
|---|---|---|
| web | Next.js 14 + TypeScript, panel de estrés | http://localhost:3000 |
| postgres | PostgreSQL 16 | puerto 5432 |
| pgadmin | Administrador de la base | http://localhost:5050 |
| jupyter | JupyterLab con PyTorch | http://localhost:8888 |

## Instalación
1. Clonar el repositorio y entrar a la carpeta.
2. Crear `.env` con `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `PGADMIN_EMAIL`, `PGADMIN_PASSWORD` y `JUPYTER_TOKEN` (no se sube a Git).
3. `docker compose up -d --build`
4. Abrir http://localhost:3000 y pulsar **Preparar datos** (borra y recrea el esquema `boletas`).

Requisitos: Docker con Linux (probado en Ubuntu sobre WSL 2 con 9,7 GB de RAM, 4 GB de swap y 12 hilos de CPU).

## Panel (http://localhost:3000)
- Indicadores en tiempo real: CPU %, RAM %, carga promedio, conexiones activas a PostgreSQL y conexiones esperando un bloqueo.
- Una tarjeta por mecanismo para iniciarlo y detenerlo, con número de conexiones, duración (0 = sin límite) y tamaño del lote.
- Cuatro tablas, actualizadas cada 2 segundos:
  - **Procesos del sistema**: los 12 procesos que más CPU usan (PID, contenedor, estado, hilos, CPU %, RAM). Lee el `/proc` del anfitrión, montado en solo lectura en el servicio `web`.
  - **Recursos por contenedor**: suma de CPU y RAM de los procesos de cada contenedor.
  - **Conexiones de PostgreSQL**: `pg_stat_activity` (estado, espera, duración y consulta).
  - **Bloqueos**: `pg_locks` no concedidos y quién bloquea a quién (`pg_blocking_pids`).
- **Descargar CSV**: métricas segundo a segundo de los últimos 15 minutos.

## Mecanismos de estrés
| Mecanismo | Qué hace | Dónde se observa |
|---|---|---|
| Fila virtual | Peticiones HTTP concurrentes; cada una calcula 2000 hashes SHA-256 | htop (`next-server`), docker stats |
| Reportes de taquilla | SELECT con 3 JOIN y agregaciones | htop (`postgres`), pg_stat_activity |
| Registro de intentos | INSERT por lotes | iostat, vmstat |
| La misma silla | `SELECT ... FOR UPDATE` sobre 3 sillas | pg_stat_activity (`wait_event_type = Lock`), pg_locks |

El generador de carga corre dentro del mismo proceso que el servidor web, así que la latencia incluye la espera en ese proceso.

## Notebook de entrenamiento
- `notebooks/training_ai_model.ipynb`: el notebook original del profesor. Solo se ajusta `IMG_SIZE = 1500`, como indica la guía para equipos de unos 8 GB. Su modelo tiene ~1.091 millones de parámetros y necesita cerca de 17 GB para entrenar, más que la RAM y el swap del equipo, así que el OOM Killer termina el proceso.
- `notebooks/training_ajustado.ipynb`: versión reducida (pooling final 16×16, ~286 millones de parámetros, `num_workers=0`, Adam `fused=True`). Entrena 3 épocas en ~9 minutos con ~5 GB.
- El servicio `jupyter` tiene `shm_size: 2gb` porque el original usa `num_workers=2`.

## Scripts de prueba
| Script | Qué hace | Evidencias |
|---|---|---|
| `bash prueba_original.sh` | Notebook original solo hasta que termina o el OOM Killer lo mata | `evidencias/original_solo/` |
| `MODO=simultaneo bash prueba_original.sh` | Lo mismo, con la fila virtual y los reportes activos | `evidencias/original_simultaneo/` |
| `bash prueba_estres.sh` | App + notebook ajustado 6 minutos y 2 de recuperación | `evidencias/` |
| `bash prueba_optimizacion.sh` | Compara sin límite y con `docker update --cpus 2 jupyter` | `evidencias/optimizacion/` |
| `OBJETIVO=postgres LIMITE=4 bash prueba_optimizacion.sh` | Igual, limitando PostgreSQL a 4 CPU | `evidencias/optimizacion_postgres/` |

## Resultados principales
| Escenario | Resultado |
|---|---|
| App + notebook ajustado | CPU 99 %, carga hasta 16,9, sin swap; la fila virtual bajó de ~120 a 68 peticiones/s y los reportes de 3 a 4,8 s |
| Jupyter limitado a 2 CPU | Entrenamiento 52 % más lento (5,4 → 8,2 s por batch) y la app casi igual |
| PostgreSQL limitado a 4 CPU | Entrenamiento 24 % más rápido (5,9 → 4,5 s por batch), CPU total 98 → 68 %, reportes de 4,8 a 10 s |
