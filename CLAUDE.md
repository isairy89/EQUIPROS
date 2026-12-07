# EQUIPROCI — reglas del proyecto

Sistema de control de conduces, producción de equipos pesados, nómina y gasoil.
React/Vite + Express (`server.ts`) + PostgreSQL (Neon) con Drizzle ORM. Desplegado gratis en Render (plan Free) + Neon (plan Free).

## Despliegue

- App: Render, servicio `equiproci` → https://equiproci.onrender.com. Auto-deploy desde la rama `main`.
- Build: `npm ci --include=dev && npm run build`. Start: `npm start`.
- Base de datos: Neon, proyecto `equiproci`, base `equiproci`. La conexión usa el pooler (modo transacción): `BEGIN/COMMIT` y `SELECT … FOR UPDATE` funcionan.
- Nunca usar planes de pago (Railway se cayó por eso). La base de Render Free caduca a los 30 días: no usarla.
- Variables: `SQL_HOST`, `SQL_PORT`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_SSL=true`, `AUTH_USERNAME`, `AUTH_PASSWORD_HASH` (sha256 hex), `AUTH_JWT_SECRET`, `NODE_ENV=production`. Nunca subir secretos al repo.

## Migraciones

- El esquema vive en `src/db/schema.ts`; las migraciones versionadas en `drizzle/`.
- Cambio de esquema = editar `schema.ts` → `npm run db:generate` → revisar el SQL → `npm run db:migrate`.
- Lo que Drizzle no genera (secuencia de conduces, función y triggers de `updated_at`) va en una migración SQL escrita a mano dentro de `drizzle/`.
- Nunca `drizzle-kit push` contra producción. Probar antes en una rama de Neon.
- No activar `ALLOW_INITIAL_SEED` ni `ALLOW_DATA_RESET` en producción.

## Reglas del esquema (nivel producción)

1. **Tipos**
   - Dinero: `numeric(14,2)` (totales `numeric(16,2)`). Galones `numeric(12,3)`, horómetros/odómetros `numeric(12,1)`, m³ `numeric(8,2)`. Nunca `float`/`double`.
   - Fechas de negocio: `date` (se leen como `'YYYY-MM-DD'`). Horas: `time` (el repositorio las devuelve como `'HH:MM'`).
   - Marcas de tiempo: siempre `timestamptz`.
   - Estados con `ENUM`: `estado_registro` (Activo/Inactivo), `estado_equipo` (Operativo/En Mantenimiento/Fuera de Servicio), `tipo_conduce` (EQUIPO/MATERIAL), `estado_factura` (Pendiente/Proforma/Facturado/Anulado), `turno` (Mañana/Tarde/Noche).
   - Texto con longitud: `varchar(n)`. RNC 9 u 11 dígitos, cédula 11 dígitos, siempre guardados sin guiones.
2. **Integridad**
   - Toda relación es `FOREIGN KEY` real. Conduces → maestros: `ON DELETE RESTRICT`. `precios_cliente` → `CASCADE`. Referencias opcionales (`conduce_id` en despachos, `recibido_por_id`, `responsable_id`): `SET NULL`.
   - `UNIQUE` parciales (`WHERE deleted_at IS NULL`) en códigos, fichas, RNC, cédulas, placas; `UNIQUE (cliente_id, servicio_id)` en precios; `numero_conduce` único.
   - `CHECK` de no negativos, `horometro_final >= horometro_inicial`, `Facturado ⇒ numero_factura y fecha_facturacion`, `fecha_facturacion >= fecha`, conduce `EQUIPO ⇒ equipo_id`, `nivel_actual <= capacidad`.
   - `gasoil_config` tiene una sola fila (`id = 'main_tank'`).
3. **Columnas calculadas** con `GENERATED ALWAYS … STORED`: `conduces.total_monto`, `gasoil_compras.total`, `gasoil_conteos.diferencia`. El código nunca las escribe.
4. **Número de conduce**: lo genera la base con la secuencia `conduce_numero_seq` → `CON-AAAA-000001`, año en zona `America/Santo_Domingo`. Nunca `Math.random()`.
5. **Índices** en todas las FK y en las columnas de filtro (fecha, estado de facturación, cliente+fecha, chofer+fecha, equipo+fecha).
6. **Auditoría**: tablas principales con `created_at`, `updated_at` (trigger `set_updated_at`) y `deleted_at`.
7. **Fotos de datos en documentos**: `conduces` y `gasoil_despachos` guardan nombre/ficha/RNC del momento de emisión. Son copia para impresión, nunca fuente de verdad.

## Reglas del repositorio (`src/db/repository.ts`)

- Toda lectura filtra `deleted_at IS NULL`. Borrar = poner `deleted_at` (soft-delete), salvo `precios_cliente`.
- No se borra un cliente, equipo o empleado con conduces pendientes de facturar → error 409 con mensaje claro.
- Nunca insertar `''` en una FK: vacío ⇒ `null`; si la FK es obligatoria ⇒ error 400 (`ValidationError`).
- Los datos de la foto del conduce (cliente_nombre, cliente_rnc, …) se leen de la base, no del navegador.
- Nivel del tanque: solo dentro de `db.transaction` con `SELECT … FOR UPDATE` sobre `gasoil_config`, en la misma transacción que la compra/despacho/conteo. Un despacho mayor que el nivel ⇒ 409.
- Proveedores de gasoil: se buscan por nombre o se crean dentro de la transacción de la compra.
- La forma de la API (tipos de `src/types/index.ts`) no cambia sin necesidad: el repositorio traduce columnas nuevas a los nombres que espera el frontend (`rnc`, `material`, `creadoEn`, `proveedor`, `recibidoPor`, `responsable`).
- Errores de Postgres → HTTP en `server.ts`: `23503` y `23505` ⇒ 409; `23514` y `23502` ⇒ 400; mensajes en español.

## Idioma

Todo lo visible para el usuario (mensajes, errores, comentarios) en español.
