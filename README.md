# Mini-proyecto SO: servidor de aplicaciones bajo estrés

Tema: venta de boletas para un concierto.

## Servicios
| Servicio | Qué es | Dirección |
|---|---|---|
| web | Next.js 14 + TypeScript, panel de estrés | http://localhost:3000 |
| postgres | PostgreSQL 16 | puerto 5432 |
| pgadmin | Administrador de la base | http://localhost:5050 |
| jupyter | JupyterLab con PyTorch | http://localhost:8888 |

## Instalación
1. Crear `.env` con `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `PGADMIN_EMAIL`, `PGADMIN_PASSWORD` y `JUPYTER_TOKEN`.
2. `docker compose up -d --build`
3. Abrir http://localhost:3000 y pulsar **Preparar datos** (borra y recrea el esquema `boletas`).

## Mecanismos de estrés
| Mecanismo | Qué hace | Dónde se observa |
|---|---|---|
| Fila virtual | Peticiones HTTP concurrentes; cada una calcula 2000 hashes SHA-256 | htop (`next-server`), docker stats |
| Reportes de taquilla | SELECT con 3 JOIN y agregaciones | htop (`postgres`), pg_stat_activity |
| Registro de intentos | INSERT por lotes | iostat, vmstat |
| La misma silla | `SELECT ... FOR UPDATE` sobre 3 sillas | pg_stat_activity (`wait_event_type = Lock`), pg_locks |

El generador de carga corre dentro del mismo proceso que el servidor web, así que la latencia incluye la espera en ese proceso.
