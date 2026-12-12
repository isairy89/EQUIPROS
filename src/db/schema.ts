import { sql } from 'drizzle-orm';
import {
  pgTable,
  pgEnum,
  pgSequence,
  text,
  varchar,
  char,
  numeric,
  boolean,
  integer,
  smallint,
  date,
  time,
  timestamp,
  index,
  uniqueIndex,
  unique,
  check,
} from 'drizzle-orm/pg-core';

// ==========================================
// ENUMS
// ==========================================
export const estadoRegistro = pgEnum('estado_registro', ['Activo', 'Inactivo']);
export const estadoEquipo = pgEnum('estado_equipo', ['Operativo', 'En Mantenimiento', 'Fuera de Servicio']);
export const tipoConduce = pgEnum('tipo_conduce', ['EQUIPO', 'MATERIAL']);
export const estadoFactura = pgEnum('estado_factura', ['Pendiente', 'Proforma', 'Facturado', 'Anulado']);
export const turno = pgEnum('turno', ['Mañana', 'Tarde', 'Noche']);

export const conduceNumeroSeq = pgSequence('conduce_numero_seq', { startWith: 1, increment: 1 });

// Columnas de auditoría comunes
const tz = { withTimezone: true } as const;
const auditoria = {
  createdAt: timestamp('created_at', tz).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', tz).defaultNow().notNull(),
  deletedAt: timestamp('deleted_at', tz),
};
const num = (name: string, precision: number, scale: number) => numeric(name, { precision, scale, mode: 'number' });
const activo = sql`deleted_at IS NULL`;

// ==========================================
// MAESTROS
// ==========================================
export const clientes = pgTable(
  'clientes',
  {
    id: text('id').primaryKey(),
    nombre: varchar('nombre', { length: 150 }).notNull(),
    rnc: varchar('rnc', { length: 11 }).notNull(),
    telefono: varchar('telefono', { length: 20 }),
    email: varchar('email', { length: 254 }),
    direccion: varchar('direccion', { length: 255 }),
    contacto: varchar('contacto', { length: 120 }),
    estado: estadoRegistro('estado').default('Activo').notNull(),
    ...auditoria,
  },
  (t) => [
    check('ck_clientes_nombre', sql`btrim(${t.nombre}) <> ''`),
    check('ck_clientes_rnc', sql`${t.rnc} ~ '^[0-9]{9}$|^[0-9]{11}$'`),
    check('ck_clientes_email', sql`${t.email} IS NULL OR ${t.email} ~* '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'`),
    uniqueIndex('ux_clientes_rnc').on(t.rnc).where(activo),
    index('ix_clientes_nombre').on(sql`lower(${t.nombre})`),
  ],
);

export const minas = pgTable(
  'minas',
  {
    id: text('id').primaryKey(),
    nombre: varchar('nombre', { length: 120 }).notNull(),
    ubicacion: varchar('ubicacion', { length: 255 }),
    contacto: varchar('contacto', { length: 120 }),
    telefono: varchar('telefono', { length: 20 }),
    estado: estadoRegistro('estado').default('Activo').notNull(),
    ...auditoria,
  },
  (t) => [
    check('ck_minas_nombre', sql`btrim(${t.nombre}) <> ''`),
    uniqueIndex('ux_minas_nombre').on(sql`lower(${t.nombre})`).where(activo),
  ],
);

export const servicios = pgTable(
  'servicios',
  {
    id: text('id').primaryKey(),
    codigo: varchar('codigo', { length: 20 }).notNull(),
    descripcion: varchar('descripcion', { length: 200 }).notNull(),
    unidadMedida: varchar('unidad_medida', { length: 20 }).notNull(),
    precioBase: num('precio_base', 14, 2).notNull(),
    categoria: varchar('categoria', { length: 60 }),
    estado: estadoRegistro('estado').default('Activo').notNull(),
    ...auditoria,
  },
  (t) => [
    check('ck_servicios_unidad', sql`${t.unidadMedida} IN ('HORA','DIA','VIAJE','METRO','m3','tonelada','unidad')`),
    check('ck_servicios_precio', sql`${t.precioBase} >= 0`),
    uniqueIndex('ux_servicios_codigo').on(t.codigo).where(activo),
  ],
);

export const preciosCliente = pgTable(
  'precios_cliente',
  {
    id: text('id').primaryKey(),
    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id, { onDelete: 'cascade' }),
    servicioId: text('servicio_id')
      .notNull()
      .references(() => servicios.id, { onDelete: 'cascade' }),
    precioEspecial: num('precio_especial', 14, 2).notNull(),
    notas: varchar('notas', { length: 500 }),
    createdAt: auditoria.createdAt,
    updatedAt: auditoria.updatedAt,
  },
  (t) => [
    check('ck_precios_precio', sql`${t.precioEspecial} >= 0`),
    unique('ux_precios_cliente_servicio').on(t.clienteId, t.servicioId),
    index('ix_precios_servicio').on(t.servicioId),
  ],
);

export const empleados = pgTable(
  'empleados',
  {
    id: text('id').primaryKey(),
    codigo: varchar('codigo', { length: 20 }).notNull(),
    nombre: varchar('nombre', { length: 150 }).notNull(),
    cedula: char('cedula', { length: 11 }),
    telefono: varchar('telefono', { length: 20 }),
    cargo: varchar('cargo', { length: 60 }).notNull(),
    salarioBase: num('salario_base', 14, 2).default(0).notNull(),
    pagoPorViaje: num('pago_por_viaje', 14, 2).default(0).notNull(),
    pagoPorMetro: num('pago_por_metro', 14, 2).default(0).notNull(),
    pagoPorHora: num('pago_por_hora', 14, 2).default(0).notNull(),
    estado: estadoRegistro('estado').default('Activo').notNull(),
    ...auditoria,
  },
  (t) => [
    check('ck_empleados_nombre', sql`btrim(${t.nombre}) <> ''`),
    check('ck_empleados_cedula', sql`${t.cedula} IS NULL OR ${t.cedula} ~ '^[0-9]{11}$'`),
    check(
      'ck_empleados_pagos',
      sql`${t.salarioBase} >= 0 AND ${t.pagoPorViaje} >= 0 AND ${t.pagoPorMetro} >= 0 AND ${t.pagoPorHora} >= 0`,
    ),
    uniqueIndex('ux_empleados_codigo').on(t.codigo).where(activo),
    uniqueIndex('ux_empleados_cedula').on(t.cedula).where(sql`cedula IS NOT NULL AND deleted_at IS NULL`),
  ],
);

export const equipos = pgTable(
  'equipos',
  {
    id: text('id').primaryKey(),
    codigo: varchar('codigo', { length: 20 }).notNull(),
    ficha: varchar('ficha', { length: 80 }).notNull(),
    tipo: varchar('tipo', { length: 60 }).notNull(),
    marca: varchar('marca', { length: 60 }),
    modelo: varchar('modelo', { length: 60 }),
    placa: varchar('placa', { length: 10 }),
    ano: smallint('ano'),
    capacidadM3: num('capacidad_m3', 8, 2),
    consumoPromedioGasoil: num('consumo_promedio_gasoil', 8, 2),
    ultimoHorometro: num('ultimo_horometro', 12, 1),
    ultimoOdometro: num('ultimo_odometro', 12, 1),
    estado: estadoEquipo('estado').default('Operativo').notNull(),
    ...auditoria,
  },
  (t) => [
    check('ck_equipos_ano', sql`${t.ano} IS NULL OR ${t.ano} BETWEEN 1950 AND 2100`),
    check(
      'ck_equipos_no_negativos',
      sql`coalesce(${t.capacidadM3}, 0) >= 0 AND coalesce(${t.consumoPromedioGasoil}, 0) >= 0
          AND coalesce(${t.ultimoHorometro}, 0) >= 0 AND coalesce(${t.ultimoOdometro}, 0) >= 0`,
    ),
    uniqueIndex('ux_equipos_codigo').on(t.codigo).where(activo),
    uniqueIndex('ux_equipos_ficha').on(t.ficha).where(activo),
    uniqueIndex('ux_equipos_placa').on(t.placa).where(sql`placa IS NOT NULL AND deleted_at IS NULL`),
    index('ix_equipos_tipo_estado').on(t.tipo, t.estado).where(activo),
  ],
);

// ==========================================
// CONDUCES
// ==========================================
export const conduces = pgTable(
  'conduces',
  {
    id: text('id').primaryKey(),
    numeroConduce: varchar('numero_conduce', { length: 20 })
      .notNull()
      .default(
        sql`('CON-' || to_char(now() AT TIME ZONE 'America/Santo_Domingo', 'YYYY') || '-' || lpad(nextval('conduce_numero_seq')::text, 6, '0'))`,
      ),
    tipoConduce: tipoConduce('tipo_conduce').default('MATERIAL').notNull(),
    fecha: date('fecha', { mode: 'string' }).notNull(),
    hora: time('hora'),

    clienteId: text('cliente_id')
      .notNull()
      .references(() => clientes.id, { onDelete: 'restrict' }),
    servicioId: text('servicio_id').references(() => servicios.id, { onDelete: 'restrict' }),
    choferId: text('chofer_id').references(() => empleados.id, { onDelete: 'restrict' }),
    equipoId: text('equipo_id').references(() => equipos.id, { onDelete: 'restrict' }),
    bombaId: text('bomba_id').references(() => equipos.id, { onDelete: 'restrict' }),
    minaId: text('mina_id').references(() => minas.id, { onDelete: 'restrict' }),

    // Foto de los datos al emitir el documento (lo impreso); no es la fuente de verdad.
    clienteNombre: varchar('cliente_nombre', { length: 150 }).notNull(),
    clienteRnc: varchar('cliente_rnc', { length: 11 }),
    servicioDescripcion: varchar('servicio_descripcion', { length: 200 }),
    choferNombre: varchar('chofer_nombre', { length: 150 }),
    equipoFicha: varchar('equipo_ficha', { length: 80 }),
    bombaFicha: varchar('bomba_ficha', { length: 80 }),
    minaNombre: varchar('mina_nombre', { length: 120 }),
    placa: varchar('placa', { length: 10 }),

    obra: varchar('obra', { length: 200 }).notNull(),
    cantidad: num('cantidad', 12, 2).notNull(),
    unidadMedida: varchar('unidad_medida', { length: 20 }).notNull(),
    precioUnitario: num('precio_unitario', 14, 2).default(0).notNull(),
    totalMonto: num('total_monto', 16, 2).generatedAlwaysAs(
      sql`round(cantidad * precio_unitario, 2)`,
    ),

    turnoHorario: turno('turno_horario'),
    horaInicio: time('hora_inicio'),
    horaFin: time('hora_fin'),
    horasTrabajadas: num('horas_trabajadas', 6, 2),
    horometroInicial: num('horometro_inicial', 12, 1),
    horometroFinal: num('horometro_final', 12, 1),
    viajes: integer('viajes'),
    capacidadCamion: num('capacidad_camion', 8, 2),

    sellado: boolean('sellado').default(true).notNull(),
    estadoFacturacion: estadoFactura('estado_facturacion').default('Pendiente').notNull(),
    numeroFactura: varchar('numero_factura', { length: 30 }),
    fechaFacturacion: date('fecha_facturacion', { mode: 'string' }),
    comentarios: varchar('comentarios', { length: 1000 }),
    ...auditoria,
  },
  (t) => [
    check('ck_conduces_obra', sql`btrim(${t.obra}) <> ''`),
    check('ck_conduces_cantidad', sql`${t.cantidad} > 0`),
    check('ck_conduces_precio', sql`${t.precioUnitario} >= 0`),
    check(
      'ck_conduces_no_negativos',
      sql`coalesce(${t.horasTrabajadas}, 0) >= 0 AND coalesce(${t.horometroInicial}, 0) >= 0
          AND coalesce(${t.viajes}, 0) >= 0 AND coalesce(${t.capacidadCamion}, 0) >= 0`,
    ),
    check(
      'ck_horometro',
      sql`${t.horometroFinal} IS NULL OR ${t.horometroInicial} IS NULL OR ${t.horometroFinal} >= ${t.horometroInicial}`,
    ),
    check(
      'ck_facturado',
      sql`${t.estadoFacturacion} <> 'Facturado' OR (${t.numeroFactura} IS NOT NULL AND ${t.fechaFacturacion} IS NOT NULL)`,
    ),
    check('ck_fecha_fact', sql`${t.fechaFacturacion} IS NULL OR ${t.fechaFacturacion} >= ${t.fecha}`),
    check('ck_equipo_tipo', sql`${t.tipoConduce} <> 'EQUIPO' OR ${t.equipoId} IS NOT NULL`),
    uniqueIndex('ux_conduces_numero').on(t.numeroConduce),
    index('ix_conduces_fecha').on(t.fecha.desc(), t.createdAt.desc()).where(activo),
    index('ix_conduces_cliente_fecha').on(t.clienteId, t.fecha).where(activo),
    index('ix_conduces_chofer_fecha').on(t.choferId, t.fecha).where(activo),
    index('ix_conduces_equipo_fecha').on(t.equipoId, t.fecha).where(activo),
    index('ix_conduces_bomba').on(t.bombaId),
    index('ix_conduces_mina').on(t.minaId),
    index('ix_conduces_servicio').on(t.servicioId),
    index('ix_conduces_facturacion').on(t.estadoFacturacion, t.fecha).where(activo),
  ],
);

// ==========================================
// GASOIL
// ==========================================
export const gasoilConfig = pgTable(
  'gasoil_config',
  {
    id: text('id').primaryKey().default('main_tank'),
    capacidadTanquePrincipal: num('capacidad_tanque_principal', 12, 2).notNull(),
    nivelActual: num('nivel_actual', 12, 2).notNull(),
    alertaNivelMinimo: num('alerta_nivel_minimo', 12, 2).notNull(),
    precioPorGalonDefecto: num('precio_por_galon_defecto', 10, 2).notNull(),
    precioCostoGalon: num('precio_costo_galon', 10, 2),
    updatedAt: auditoria.updatedAt,
  },
  (t) => [
    check('ck_gasoil_config_unica', sql`${t.id} = 'main_tank'`),
    check('ck_gasoil_capacidad', sql`${t.capacidadTanquePrincipal} > 0`),
    check(
      'ck_gasoil_no_negativos',
      sql`${t.nivelActual} >= 0 AND ${t.alertaNivelMinimo} >= 0 AND ${t.precioPorGalonDefecto} >= 0
          AND coalesce(${t.precioCostoGalon}, 0) >= 0`,
    ),
    check('ck_nivel_capacidad', sql`${t.nivelActual} <= ${t.capacidadTanquePrincipal}`),
  ],
);

export const proveedores = pgTable(
  'proveedores',
  {
    id: text('id').primaryKey(),
    nombre: varchar('nombre', { length: 150 }).notNull(),
    rnc: varchar('rnc', { length: 11 }),
    ...auditoria,
  },
  (t) => [
    check('ck_proveedores_rnc', sql`${t.rnc} IS NULL OR ${t.rnc} ~ '^[0-9]{9}$|^[0-9]{11}$'`),
    uniqueIndex('ux_proveedores_nombre').on(sql`lower(${t.nombre})`).where(activo),
  ],
);

export const gasoilCompras = pgTable(
  'gasoil_compras',
  {
    id: text('id').primaryKey(),
    fecha: date('fecha', { mode: 'string' }).notNull(),
    proveedorId: text('proveedor_id')
      .notNull()
      .references(() => proveedores.id, { onDelete: 'restrict' }),
    numeroFactura: varchar('numero_factura', { length: 30 }),
    galones: num('galones', 12, 3).notNull(),
    precioPorGalon: num('precio_por_galon', 10, 2).notNull(),
    total: num('total', 16, 2).generatedAlwaysAs(sql`round(galones * precio_por_galon, 2)`),
    recibidoPorId: text('recibido_por_id').references(() => empleados.id, { onDelete: 'set null' }),
    recibidoPorNombre: varchar('recibido_por_nombre', { length: 150 }),
    notas: varchar('notas', { length: 500 }),
    ...auditoria,
  },
  (t) => [
    check('ck_gcompras_galones', sql`${t.galones} > 0`),
    check('ck_gcompras_precio', sql`${t.precioPorGalon} >= 0`),
    uniqueIndex('ux_gcompras_factura')
      .on(t.proveedorId, t.numeroFactura)
      .where(sql`numero_factura IS NOT NULL AND deleted_at IS NULL`),
    index('ix_gcompras_fecha').on(t.fecha.desc()).where(activo),
    index('ix_gcompras_proveedor').on(t.proveedorId),
    index('ix_gcompras_recibido').on(t.recibidoPorId),
  ],
);

export const gasoilDespachos = pgTable(
  'gasoil_despachos',
  {
    id: text('id').primaryKey(),
    fecha: date('fecha', { mode: 'string' }).notNull(),
    hora: time('hora'),
    equipoId: text('equipo_id')
      .notNull()
      .references(() => equipos.id, { onDelete: 'restrict' }),
    empleadoId: text('empleado_id').references(() => empleados.id, { onDelete: 'restrict' }),
    conduceId: text('conduce_id').references(() => conduces.id, { onDelete: 'set null' }),
    equipoFicha: varchar('equipo_ficha', { length: 80 }).notNull(),
    empleadoNombre: varchar('empleado_nombre', { length: 150 }),
    galones: num('galones', 12, 3).notNull(),
    horometroKm: num('horometro_km', 12, 1),
    notas: varchar('notas', { length: 500 }),
    ...auditoria,
  },
  (t) => [
    check('ck_gdesp_galones', sql`${t.galones} > 0`),
    check('ck_gdesp_horometro', sql`${t.horometroKm} IS NULL OR ${t.horometroKm} >= 0`),
    index('ix_gdesp_fecha').on(t.fecha.desc()).where(activo),
    index('ix_gdesp_equipo_fecha').on(t.equipoId, t.fecha).where(activo),
    index('ix_gdesp_empleado').on(t.empleadoId),
    index('ix_gdesp_conduce').on(t.conduceId),
  ],
);

export const gasoilConteos = pgTable(
  'gasoil_conteos',
  {
    id: text('id').primaryKey(),
    fecha: date('fecha', { mode: 'string' }).notNull(),
    hora: time('hora'),
    galonesMedidos: num('galones_medidos', 12, 3).notNull(),
    galonesSistema: num('galones_sistema', 12, 3).notNull(),
    diferencia: num('diferencia', 12, 3).generatedAlwaysAs(sql`galones_medidos - galones_sistema`),
    responsableId: text('responsable_id').references(() => empleados.id, { onDelete: 'set null' }),
    responsableNombre: varchar('responsable_nombre', { length: 150 }).notNull(),
    observacion: varchar('observacion', { length: 500 }),
    ...auditoria,
  },
  (t) => [
    check('ck_gconteos_galones', sql`${t.galonesMedidos} >= 0 AND ${t.galonesSistema} >= 0`),
    index('ix_gconteos_fecha').on(t.fecha.desc()).where(activo),
    index('ix_gconteos_responsable').on(t.responsableId),
  ],
);
