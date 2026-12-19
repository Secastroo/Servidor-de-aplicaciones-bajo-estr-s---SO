import { crearPool } from './db';

/** Crea (o recrea) los datos de prueba en el esquema "boletas". */
export async function prepararDatos() {
  const pool = crearPool('boletas-datos', 1);
  try {
    await pool.query(`
      DROP SCHEMA IF EXISTS boletas CASCADE;
      CREATE SCHEMA boletas;
      CREATE TABLE boletas.conciertos (id serial PRIMARY KEY, artista text, ciudad text);
      CREATE TABLE boletas.compradores (id serial PRIMARY KEY, nombre text, ciudad text);
      CREATE TABLE boletas.sillas (id serial PRIMARY KEY, concierto_id int, zona text, precio int, reservas int DEFAULT 0);
      -- Sin índices en las llaves a propósito: los reportes deben recorrer las tablas completas
      CREATE TABLE boletas.ventas (id serial PRIMARY KEY, silla_id int, comprador_id int, fecha timestamptz);
      CREATE TABLE boletas.intentos (id bigserial PRIMARY KEY, comprador_id int, detalle text, fecha timestamptz DEFAULT now());

      INSERT INTO boletas.conciertos (artista, ciudad)
        SELECT 'Artista ' || g, (ARRAY['Tuluá','Cali','Bogotá','Medellín','Pereira'])[1 + g % 5] FROM generate_series(1, 50) g;
      INSERT INTO boletas.compradores (nombre, ciudad)
        SELECT 'Comprador ' || g, (ARRAY['Tuluá','Cali','Buga','Palmira','Cartago'])[1 + g % 5] FROM generate_series(1, 30000) g;
      INSERT INTO boletas.sillas (concierto_id, zona, precio)
        SELECT 1 + g % 50, (ARRAY['VIP','Platea','General'])[1 + g % 3], (ARRAY[450000,250000,120000])[1 + g % 3]
        FROM generate_series(1, 100000) g;
      INSERT INTO boletas.ventas (silla_id, comprador_id, fecha)
        SELECT 1 + floor(random() * 100000)::int, 1 + floor(random() * 30000)::int, now() - random() * interval '365 days'
        FROM generate_series(1, 400000) g;
      ANALYZE;
    `);
  } finally {
    await pool.end();
  }
}
