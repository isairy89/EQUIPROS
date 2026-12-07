import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from './client.ts';
import * as schema from './schema.ts';
import {
  Cliente,
  Mina,
  Servicio,
  PrecioCliente,
  Empleado,
  EquipoVehiculo,
  Conduce,
  ConfiguracionGasoil,
  CompraGasoil,
  DespachoGasoil,
  ConteoGasoil,
  FullInitialState,
} from '../types/index.ts';

// ==========================================
// ERRORES DE NEGOCIO (server.ts los traduce a HTTP)
// ==========================================
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export class ValidationError extends ApiError {
  constructor(message: string) {
    super(400, message);
  }
}
export class ConflictError extends ApiError {
  constructor(message: string) {
    super(409, message);
  }
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// ==========================================
// UTILIDADES
// ==========================================
const ZONA = 'America/Santo_Domingo';

function genId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function codigoAuto(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}`;
}

function hoy(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
}

function horaActual(): string {
  return new Date().toLocaleTimeString('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' });
}

/** Campo opcional: undefined = no tocar; '' o null = null; resto = valor. */
function opt<T>(v: T | '' | null | undefined): T | null | undefined {
  if (v === undefined) return undefined;
  if (v === '' || v === null) return null;
  if (typeof v === 'string' && v.trim() === '') return null;
  return v;
}

/** Igual que opt() pero para inserciones (undefined = null). */
function val<T>(v: T | '' | null | undefined): T | null {
  return opt(v) ?? null;
}

function optNum(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ValidationError(`Valor numérico inválido: ${String(v)}`);
  return n;
}

function soloDigitos(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const d = v.replace(/\D/g, '');
  return d === '' ? null : d;
}

/** Número tolerante: acepta '128,450 km' o '3410 h' y devuelve 128450 / 3410. */
function numLibre(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const limpio = String(v).replace(/,/g, '').replace(/[^0-9.]/g, '');
  if (limpio === '') return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/** Valida longitudes máximas con el nombre del campo tal como lo ve el usuario. */
function largos(campos: Array<[string, string | null | undefined, number]>): void {
  for (const [nombre, valor, max] of campos) {
    if (valor && valor.length > max) {
      throw new ValidationError(`El campo «${nombre.replace(/^(el|la|los|las) /i, "")}» admite máximo ${max} caracteres y tiene ${valor.length}. Acórtelo.`);
    }
  }
}

/** El formulario envía `activo` (casilla); la base guarda `estado`. */
function estadoDesdeForm(estado: string | undefined | null, activo: boolean | undefined): 'Activo' | 'Inactivo' | undefined {
  // El interruptor «activo» del formulario manda sobre un estado viejo que venga en el objeto.
  if (activo === true || activo === false) return activo ? 'Activo' : 'Inactivo';
  if (estado === 'Activo' || estado === 'Inactivo') return estado;
  return undefined;
}

const conActivo = <T extends { estado?: string | null }>(r: T) => ({ ...(r as any), activo: r.estado !== 'Inactivo' });

/** RNC (9 dígitos) o cédula (11 dígitos), con mensaje que dice qué se escribió. */
function validarRnc(d: string | null | undefined, campo: string): void {
  if (!d) return;
  if (d.length !== 9 && d.length !== 11) {
    throw new ValidationError(
      `${campo} inválido: debe tener 9 dígitos (RNC) u 11 dígitos (cédula). Escribió ${d.length} dígito${d.length === 1 ? '' : 's'}.`,
    );
  }
}

function validarCedula(d: string | null | undefined): void {
  if (d && d.length !== 11) {
    throw new ValidationError(
      `Cédula inválida: debe tener 11 dígitos (ej. 001-1234567-8). Escribió ${d.length} dígito${d.length === 1 ? '' : 's'}.`,
    );
  }
}

function validarEmail(e: string | null | undefined): void {
  if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) {
    throw new ValidationError(`Correo electrónico inválido: "${e}". Ejemplo válido: compras@empresa.com`);
  }
}

/** 'HH:MM:SS' -> 'HH:MM' para el frontend. */
function hhmm(v: string | null | undefined): string | undefined {
  return v ? v.substring(0, 5) : undefined;
}

function estadoEquipo(v: string | undefined | null): 'Operativo' | 'En Mantenimiento' | 'Fuera de Servicio' | undefined {
  if (!v) return undefined;
  if (v === 'Mantenimiento') return 'En Mantenimiento';
  return v as any;
}

function turnoValido(v: string | undefined | null): 'Mañana' | 'Tarde' | 'Noche' | null | undefined {
  if (v === undefined) return undefined;
  if (v === 'Mañana' || v === 'Tarde' || v === 'Noche') return v;
  return null;
}

function requerido<T>(v: T | null | undefined, mensaje: string): T {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) throw new ValidationError(mensaje);
  return v;
}

// Mapeos de filas a la forma que espera el frontend (src/types/index.ts)
const fechaISO = (d: Date | null | undefined) => (d ? d.toISOString().split('T')[0] : undefined);

function mapCliente(r: typeof schema.clientes.$inferSelect): Cliente {
  return { ...conActivo(r), fechaCreacion: fechaISO(r.createdAt) };
}

function mapEquipo(r: typeof schema.equipos.$inferSelect): EquipoVehiculo {
  // El formulario llama "rendimiento estimado" a lo que la base guarda como consumo promedio.
  return { ...(r as any), rendimientoEstimado: r.consumoPromedioGasoil ?? undefined };
}

function mapConduce(r: typeof schema.conduces.$inferSelect): Conduce {
  return {
    ...(r as any),
    hora: hhmm(r.hora),
    horaInicio: hhmm(r.horaInicio),
    horaFin: hhmm(r.horaFin),
    rnc: r.clienteRnc ?? undefined,
    material: r.servicioDescripcion ?? undefined,
    creadoEn: r.createdAt?.toISOString(),
  };
}

function mapDespacho(r: typeof schema.gasoilDespachos.$inferSelect): DespachoGasoil {
  return { ...(r as any), hora: hhmm(r.hora) };
}

function mapConteo(r: typeof schema.gasoilConteos.$inferSelect): ConteoGasoil {
  return { ...(r as any), hora: hhmm(r.hora), responsable: r.responsableNombre };
}

const CONFIG_ID = 'main_tank';

/**
 * Ajusta el nivel del tanque dentro de una transacción, bloqueando la fila (SELECT … FOR UPDATE).
 * modo 'delta' suma/resta galones; modo 'fijar' lo pone al valor dado. Devuelve el nivel anterior.
 */
async function ajustarNivel(tx: Tx, cambio: { delta: number } | { fijar: number }, validarSuficiente = false) {
  const [config] = await tx
    .select()
    .from(schema.gasoilConfig)
    .where(eq(schema.gasoilConfig.id, CONFIG_ID))
    .for('update');
  if (!config) return null; // Sin tanque configurado no se lleva inventario.

  if ('delta' in cambio) {
    if (validarSuficiente && cambio.delta < 0 && config.nivelActual + cambio.delta < 0) {
      throw new ConflictError(
        `Nivel de gasoil insuficiente: hay ${config.nivelActual} galones y se intentan despachar ${-cambio.delta}.`,
      );
    }
    await tx
      .update(schema.gasoilConfig)
      .set({
        nivelActual: sql`LEAST(${schema.gasoilConfig.capacidadTanquePrincipal}, GREATEST(0, ${schema.gasoilConfig.nivelActual} + ${cambio.delta}))`,
      })
      .where(eq(schema.gasoilConfig.id, CONFIG_ID));
  } else {
    if (cambio.fijar > config.capacidadTanquePrincipal) {
      throw new ValidationError(
        `La medición (${cambio.fijar} gal) supera la capacidad del tanque (${config.capacidadTanquePrincipal} gal).`,
      );
    }
    await tx
      .update(schema.gasoilConfig)
      .set({ nivelActual: cambio.fijar })
      .where(eq(schema.gasoilConfig.id, CONFIG_ID));
  }
  return config.nivelActual;
}

/** Bloquea el borrado de un maestro si tiene conduces activos sin facturar. */
async function verificarSinConducesPendientes(
  columna: 'clienteId' | 'choferId' | 'equipoId',
  id: string,
  quien: string,
) {
  const pendientes = inArray(schema.conduces.estadoFacturacion, ['Pendiente', 'Proforma']);
  const filtroFk =
    columna === 'equipoId'
      ? or(eq(schema.conduces.equipoId, id), eq(schema.conduces.bombaId, id))
      : eq(schema.conduces[columna], id);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.conduces)
    .where(and(filtroFk, isNull(schema.conduces.deletedAt), pendientes));
  if (row && row.n > 0) {
    throw new ConflictError(
      `No se puede eliminar: ${quien} tiene ${row.n} conduce(s) pendiente(s) de facturar. Factúrelos o anúlelos primero.`,
    );
  }
}

async function buscarActivo<T extends { id: any; deletedAt: any }>(tabla: any, id: string): Promise<any> {
  const [row] = await db
    .select()
    .from(tabla)
    .where(and(eq(tabla.id, id), isNull(tabla.deletedAt)));
  return row;
}

// ==========================================
// REPOSITORIO
// ==========================================
export const DatabaseRepository = {
  async getFullInitialState(): Promise<FullInitialState> {
    const [
      clientes,
      minas,
      servicios,
      preciosCliente,
      empleados,
      equipos,
      conduces,
      gasoilConfig,
      gasoilCompras,
      gasoilDespachos,
      gasoilConteos,
    ] = await Promise.all([
      this.getClientes(),
      this.getMinas(),
      this.getServicios(),
      this.getPreciosCliente(),
      this.getEmpleados(),
      this.getEquiposVehiculos(),
      this.getConduces(),
      this.getConfiguracionGasoil(),
      this.getComprasGasoil(),
      this.getDespachosGasoil(),
      this.getConteosGasoil(),
    ]);
    return {
      clientes,
      minas,
      servicios,
      preciosCliente,
      empleados,
      equipos,
      conduces,
      gasoilConfig,
      gasoilCompras,
      gasoilDespachos,
      gasoilConteos,
    };
  },

  async migrateFromLocalStorage(data: any): Promise<FullInitialState> {
    if (!data) return this.getFullInitialState();
    // Orden de dependencias: maestros → precios → conduces → gasoil.
    if (Array.isArray(data.clientes)) for (const c of data.clientes) await this.saveCliente(c);
    if (Array.isArray(data.minas)) for (const m of data.minas) await this.saveMina(m);
    if (Array.isArray(data.servicios)) for (const s of data.servicios) await this.saveServicio(s);
    if (Array.isArray(data.empleados)) for (const e of data.empleados) await this.saveEmpleado(e);
    if (Array.isArray(data.equipos)) for (const eq of data.equipos) await this.saveEquipoVehiculo(eq);
    if (Array.isArray(data.preciosCliente)) for (const p of data.preciosCliente) await this.savePrecioCliente(p);
    if (Array.isArray(data.conduces)) for (const c of data.conduces) await this.saveConduce(c);
    if (data.gasoilConfig) await this.saveConfiguracionGasoil(data.gasoilConfig);
    if (Array.isArray(data.gasoilCompras)) for (const c of data.gasoilCompras) await this.saveCompraGasoil(c);
    if (Array.isArray(data.gasoilDespachos)) for (const d of data.gasoilDespachos) await this.saveDespachoGasoil(d);
    if (Array.isArray(data.gasoilConteos)) for (const c of data.gasoilConteos) await this.saveConteoGasoil(c);
    return this.getFullInitialState();
  },

  // --- Clientes ---
  async getClientes(): Promise<Cliente[]> {
    const rows = await db.select().from(schema.clientes).where(isNull(schema.clientes.deletedAt));
    return rows.map(mapCliente);
  },

  async saveCliente(cliente: Partial<Cliente>): Promise<Cliente> {
    const datos = {
      nombre: opt(cliente.nombre?.trim()),
      rnc: soloDigitos(cliente.rnc),
      telefono: opt(cliente.telefono),
      email: opt(cliente.email?.trim()),
      direccion: opt(cliente.direccion),
      contacto: opt(cliente.contacto),
      estado: estadoDesdeForm(cliente.estado, cliente.activo),
    };
    validarRnc(datos.rnc, 'RNC/cédula');
    validarEmail(datos.email);
    largos([
      ['El nombre del cliente', datos.nombre, 150],
      ['El teléfono', datos.telefono, 20],
      ['El correo', datos.email, 254],
      ['La dirección', datos.direccion, 255],
      ['El contacto', datos.contacto, 120],
    ]);
    if (cliente.id) {
      const [updated] = await db
        .update(schema.clientes)
        .set({ ...datos, nombre: datos.nombre ?? undefined, rnc: datos.rnc ?? undefined, estado: datos.estado ?? undefined })
        .where(and(eq(schema.clientes.id, cliente.id), isNull(schema.clientes.deletedAt)))
        .returning();
      if (updated) return mapCliente(updated);
    }
    const [created] = await db
      .insert(schema.clientes)
      .values({
        id: cliente.id || genId('cli'),
        nombre: requerido(datos.nombre, 'El nombre del cliente es obligatorio.'),
        rnc: requerido(datos.rnc, 'El RNC/cédula del cliente es obligatorio (9 u 11 dígitos).'),
        telefono: datos.telefono ?? null,
        email: datos.email ?? null,
        direccion: datos.direccion ?? null,
        contacto: datos.contacto ?? null,
        estado: datos.estado ?? 'Activo',
      })
      .returning();
    return mapCliente(created);
  },

  async deleteCliente(id: string): Promise<boolean> {
    await verificarSinConducesPendientes('clienteId', id, 'el cliente');
    await db.transaction(async (tx) => {
      await tx.delete(schema.preciosCliente).where(eq(schema.preciosCliente.clienteId, id));
      await tx.update(schema.clientes).set({ deletedAt: new Date() }).where(eq(schema.clientes.id, id));
    });
    return true;
  },

  // --- Minas ---
  async getMinas(): Promise<Mina[]> {
    return (await db.select().from(schema.minas).where(isNull(schema.minas.deletedAt))) as unknown as Mina[];
  },

  async saveMina(mina: Partial<Mina>): Promise<Mina> {
    const datos = {
      nombre: opt(mina.nombre?.trim()),
      ubicacion: opt(mina.ubicacion),
      contacto: opt(mina.contacto),
      telefono: opt(mina.telefono),
      estado: estadoDesdeForm(mina.estado, undefined),
    };
    largos([
      ['El nombre de la mina', datos.nombre, 120],
      ['La ubicación', datos.ubicacion, 255],
      ['El contacto', datos.contacto, 120],
      ['El teléfono', datos.telefono, 20],
    ]);
    if (mina.id) {
      const [updated] = await db
        .update(schema.minas)
        .set({ ...datos, nombre: datos.nombre ?? undefined, estado: datos.estado ?? undefined })
        .where(and(eq(schema.minas.id, mina.id), isNull(schema.minas.deletedAt)))
        .returning();
      if (updated) return updated as unknown as Mina;
    }
    const [created] = await db
      .insert(schema.minas)
      .values({
        id: mina.id || genId('mina'),
        nombre: requerido(datos.nombre, 'El nombre de la mina es obligatorio.'),
        ubicacion: datos.ubicacion ?? null,
        contacto: datos.contacto ?? null,
        telefono: datos.telefono ?? null,
        estado: datos.estado ?? 'Activo',
      })
      .returning();
    return created as unknown as Mina;
  },

  async deleteMina(id: string): Promise<boolean> {
    await db.update(schema.minas).set({ deletedAt: new Date() }).where(eq(schema.minas.id, id));
    return true;
  },

  // --- Servicios ---
  async getServicios(): Promise<Servicio[]> {
    return (await db
      .select()
      .from(schema.servicios)
      .where(isNull(schema.servicios.deletedAt))).map(conActivo) as Servicio[];
  },

  async saveServicio(servicio: Partial<Servicio>): Promise<Servicio> {
    const datos = {
      codigo: opt(servicio.codigo?.trim()),
      descripcion: opt(servicio.descripcion?.trim()),
      unidadMedida: opt(servicio.unidadMedida),
      precioBase: optNum(servicio.precioBase),
      categoria: opt(servicio.categoria),
      estado: estadoDesdeForm(servicio.estado, servicio.activo),
    };
    largos([
      ['El código del servicio', datos.codigo, 20],
      ['La descripción', datos.descripcion, 200],
      ['La categoría', datos.categoria, 60],
    ]);
    if (datos.precioBase !== undefined && datos.precioBase !== null && datos.precioBase < 0) {
      throw new ValidationError('El precio base no puede ser negativo.');
    }
    if (servicio.id) {
      const [updated] = await db
        .update(schema.servicios)
        .set({
          ...datos,
          codigo: datos.codigo ?? undefined,
          descripcion: datos.descripcion ?? undefined,
          unidadMedida: datos.unidadMedida ?? undefined,
          precioBase: datos.precioBase ?? undefined,
          estado: datos.estado ?? undefined,
        })
        .where(and(eq(schema.servicios.id, servicio.id), isNull(schema.servicios.deletedAt)))
        .returning();
      if (updated) return conActivo(updated) as Servicio;
    }
    const [created] = await db
      .insert(schema.servicios)
      .values({
        id: servicio.id || genId('srv'),
        codigo: datos.codigo ?? codigoAuto('SRV'),
        descripcion: requerido(datos.descripcion, 'La descripción del servicio es obligatoria.'),
        unidadMedida: datos.unidadMedida ?? 'm3',
        precioBase: datos.precioBase ?? 0,
        categoria: datos.categoria ?? 'Otro',
        estado: datos.estado ?? 'Activo',
      })
      .returning();
    return conActivo(created) as Servicio;
  },

  async deleteServicio(id: string): Promise<boolean> {
    await db.transaction(async (tx) => {
      await tx.delete(schema.preciosCliente).where(eq(schema.preciosCliente.servicioId, id));
      await tx.update(schema.servicios).set({ deletedAt: new Date() }).where(eq(schema.servicios.id, id));
    });
    return true;
  },

  // --- Precios Cliente ---
  async getPreciosCliente(): Promise<PrecioCliente[]> {
    const rows = await db
      .select({
        precio: schema.preciosCliente,
        clienteNombre: schema.clientes.nombre,
        servicioDescripcion: schema.servicios.descripcion,
      })
      .from(schema.preciosCliente)
      .innerJoin(schema.clientes, eq(schema.clientes.id, schema.preciosCliente.clienteId))
      .innerJoin(schema.servicios, eq(schema.servicios.id, schema.preciosCliente.servicioId))
      .where(and(isNull(schema.clientes.deletedAt), isNull(schema.servicios.deletedAt)));
    return rows.map((r) => ({
      ...(r.precio as any),
      clienteNombre: r.clienteNombre,
      servicioDescripcion: r.servicioDescripcion,
    }));
  },

  async savePrecioCliente(precio: Partial<PrecioCliente>): Promise<PrecioCliente> {
    const precioEspecial = optNum(precio.precioEspecial);
    if (precio.id) {
      const [updated] = await db
        .update(schema.preciosCliente)
        .set({
          clienteId: opt(precio.clienteId) ?? undefined,
          servicioId: opt(precio.servicioId) ?? undefined,
          precioEspecial: precioEspecial ?? undefined,
          notas: opt(precio.notas),
        })
        .where(eq(schema.preciosCliente.id, precio.id))
        .returning();
      if (updated) return updated as unknown as PrecioCliente;
    }
    const [created] = await db
      .insert(schema.preciosCliente)
      .values({
        id: precio.id || genId('pc'),
        clienteId: requerido(opt(precio.clienteId), 'Seleccione el cliente del precio especial.'),
        servicioId: requerido(opt(precio.servicioId), 'Seleccione el servicio del precio especial.'),
        precioEspecial: precioEspecial ?? 0,
        notas: val(precio.notas),
      })
      .returning();
    return created as unknown as PrecioCliente;
  },

  async deletePrecioCliente(id: string): Promise<boolean> {
    await db.delete(schema.preciosCliente).where(eq(schema.preciosCliente.id, id));
    return true;
  },

  // --- Empleados ---
  async getEmpleados(): Promise<Empleado[]> {
    return (await db
      .select()
      .from(schema.empleados)
      .where(isNull(schema.empleados.deletedAt))).map(conActivo) as Empleado[];
  },

  async saveEmpleado(empleado: Partial<Empleado>): Promise<Empleado> {
    const datos = {
      codigo: opt(empleado.codigo?.trim()),
      nombre: opt(empleado.nombre?.trim()),
      cedula: soloDigitos(empleado.cedula),
      telefono: opt(empleado.telefono),
      cargo: opt(empleado.cargo),
      salarioBase: optNum(empleado.salarioBase),
      pagoPorViaje: optNum(empleado.pagoPorViaje),
      pagoPorMetro: optNum(empleado.pagoPorMetro),
      pagoPorHora: optNum(empleado.pagoPorHora),
      estado: estadoDesdeForm(empleado.estado, empleado.activo),
    };
    validarCedula(datos.cedula);
    largos([
      ['El código del empleado', datos.codigo, 20],
      ['El nombre del empleado', datos.nombre, 150],
      ['El teléfono', datos.telefono, 20],
      ['El cargo', datos.cargo, 60],
    ]);
    for (const [campo, v] of [
      ['El salario base', datos.salarioBase],
      ['El pago por viaje', datos.pagoPorViaje],
      ['El pago por metro', datos.pagoPorMetro],
      ['El pago por hora', datos.pagoPorHora],
    ] as const) {
      if (typeof v === 'number' && v < 0) throw new ValidationError(`${campo} no puede ser negativo.`);
    }
    if (empleado.id) {
      const [updated] = await db
        .update(schema.empleados)
        .set({
          ...datos,
          codigo: datos.codigo ?? undefined,
          nombre: datos.nombre ?? undefined,
          cargo: datos.cargo ?? undefined,
          salarioBase: datos.salarioBase ?? undefined,
          pagoPorViaje: datos.pagoPorViaje ?? undefined,
          pagoPorMetro: datos.pagoPorMetro ?? undefined,
          pagoPorHora: datos.pagoPorHora ?? undefined,
          estado: datos.estado ?? undefined,
        })
        .where(and(eq(schema.empleados.id, empleado.id), isNull(schema.empleados.deletedAt)))
        .returning();
      if (updated) return conActivo(updated) as Empleado;
    }
    const [created] = await db
      .insert(schema.empleados)
      .values({
        id: empleado.id || genId('emp'),
        codigo: datos.codigo ?? codigoAuto('EMP'),
        nombre: requerido(datos.nombre, 'El nombre del empleado es obligatorio.'),
        cedula: datos.cedula ?? null,
        telefono: datos.telefono ?? null,
        cargo: datos.cargo ?? 'Chofer de Camión',
        salarioBase: datos.salarioBase ?? 0,
        pagoPorViaje: datos.pagoPorViaje ?? 0,
        pagoPorMetro: datos.pagoPorMetro ?? 0,
        pagoPorHora: datos.pagoPorHora ?? 0,
        estado: datos.estado ?? 'Activo',
      })
      .returning();
    return conActivo(created) as Empleado;
  },

  async deleteEmpleado(id: string): Promise<boolean> {
    await verificarSinConducesPendientes('choferId', id, 'el empleado');
    await db.update(schema.empleados).set({ deletedAt: new Date() }).where(eq(schema.empleados.id, id));
    return true;
  },

  // --- Equipos y Vehículos ---
  async getEquiposVehiculos(): Promise<EquipoVehiculo[]> {
    return (await db
      .select()
      .from(schema.equipos)
      .where(isNull(schema.equipos.deletedAt))).map(mapEquipo);
  },

  async saveEquipoVehiculo(equipo: Partial<EquipoVehiculo>): Promise<EquipoVehiculo> {
    const datos = {
      codigo: opt(equipo.codigo?.trim()),
      ficha: opt(equipo.ficha?.trim()),
      tipo: opt(equipo.tipo),
      marca: opt(equipo.marca),
      modelo: opt(equipo.modelo),
      placa: opt(equipo.placa?.trim().toUpperCase()),
      ano: optNum(equipo.ano),
      capacidadM3: optNum(equipo.capacidadM3),
      consumoPromedioGasoil: optNum(equipo.consumoPromedioGasoil ?? equipo.rendimientoEstimado),
      ultimoHorometro: optNum(equipo.ultimoHorometro),
      ultimoOdometro: optNum(equipo.ultimoOdometro),
      estado: estadoEquipo(equipo.estado),
    };
    largos([
      ['El código del equipo', datos.codigo, 20],
      ['La ficha', datos.ficha, 80],
      ['El tipo de equipo', datos.tipo, 60],
      ['La marca', datos.marca, 60],
      ['El modelo', datos.modelo, 60],
      ['La placa', datos.placa, 10],
    ]);
    if (datos.ano !== undefined && datos.ano !== null && (datos.ano < 1950 || datos.ano > 2100)) {
      throw new ValidationError('El año del equipo debe estar entre 1950 y 2100.');
    }
    for (const [campo, v] of [
      ['La capacidad (m³)', datos.capacidadM3],
      ['El rendimiento/consumo', datos.consumoPromedioGasoil],
      ['El horómetro', datos.ultimoHorometro],
      ['El odómetro', datos.ultimoOdometro],
    ] as const) {
      if (typeof v === 'number' && v < 0) throw new ValidationError(`${campo} no puede ser negativo.`);
    }
    if (equipo.id) {
      const [updated] = await db
        .update(schema.equipos)
        .set({
          ...datos,
          codigo: datos.codigo ?? undefined,
          ficha: datos.ficha ?? undefined,
          tipo: datos.tipo ?? undefined,
        })
        .where(and(eq(schema.equipos.id, equipo.id), isNull(schema.equipos.deletedAt)))
        .returning();
      if (updated) return mapEquipo(updated);
    }
    const codigo = datos.codigo ?? codigoAuto('EQ');
    const [created] = await db
      .insert(schema.equipos)
      .values({
        id: equipo.id || genId('eq'),
        codigo,
        ficha: datos.ficha ?? codigo,
        tipo: datos.tipo ?? 'Camión Volteo',
        marca: datos.marca ?? null,
        modelo: datos.modelo ?? null,
        placa: datos.placa ?? null,
        ano: datos.ano ?? null,
        capacidadM3: datos.capacidadM3 ?? 0,
        consumoPromedioGasoil: datos.consumoPromedioGasoil ?? 0,
        ultimoHorometro: datos.ultimoHorometro ?? 0,
        ultimoOdometro: datos.ultimoOdometro ?? 0,
        estado: datos.estado ?? 'Operativo',
      })
      .returning();
    return mapEquipo(created);
  },

  async deleteEquipoVehiculo(id: string): Promise<boolean> {
    await verificarSinConducesPendientes('equipoId', id, 'el equipo');
    await db.update(schema.equipos).set({ deletedAt: new Date() }).where(eq(schema.equipos.id, id));
    return true;
  },

  // --- Conduces ---
  async getConduces(): Promise<Conduce[]> {
    const rows = await db
      .select()
      .from(schema.conduces)
      .where(isNull(schema.conduces.deletedAt))
      .orderBy(desc(schema.conduces.createdAt));
    return rows.map(mapConduce);
  },

  async saveConduce(input: Partial<Conduce>): Promise<Conduce> {
    // En una edición se parte del registro existente para que los campos no enviados conserven su valor.
    let conduce: Partial<Conduce> = input;
    let existente: typeof schema.conduces.$inferSelect | undefined;
    if (input.id) {
      [existente] = await db
        .select()
        .from(schema.conduces)
        .where(and(eq(schema.conduces.id, input.id), isNull(schema.conduces.deletedAt)));
      if (existente) conduce = { ...mapConduce(existente), ...input };
    }

    // Integridad: el cliente es obligatorio y debe existir (nunca cliente_id = '').
    const clienteId = requerido(opt(conduce.clienteId), 'Seleccione el cliente del conduce.');
    const cliente = await buscarActivo(schema.clientes, clienteId);
    if (!cliente) throw new ValidationError('El cliente seleccionado no existe o fue eliminado.');

    const fk = {
      servicioId: val(conduce.servicioId),
      choferId: val(conduce.choferId),
      equipoId: val(conduce.equipoId),
      bombaId: val(conduce.bombaId),
      minaId: val(conduce.minaId),
    };
    const [servicio, chofer, equipo, bomba, mina] = await Promise.all([
      fk.servicioId ? buscarActivo(schema.servicios, fk.servicioId) : null,
      fk.choferId ? buscarActivo(schema.empleados, fk.choferId) : null,
      fk.equipoId ? buscarActivo(schema.equipos, fk.equipoId) : null,
      fk.bombaId ? buscarActivo(schema.equipos, fk.bombaId) : null,
      fk.minaId ? buscarActivo(schema.minas, fk.minaId) : null,
    ]);
    if (fk.servicioId && !servicio) throw new ValidationError('El servicio seleccionado no existe o fue eliminado.');
    if (fk.choferId && !chofer) throw new ValidationError('El chofer/operador seleccionado no existe o fue eliminado.');
    if (fk.equipoId && !equipo) throw new ValidationError('El equipo seleccionado no existe o fue eliminado.');
    if (fk.bombaId && !bomba) throw new ValidationError('La bomba seleccionada no existe o fue eliminada.');
    if (fk.minaId && !mina) throw new ValidationError('La mina seleccionada no existe o fue eliminada.');

    const tipo: 'EQUIPO' | 'MATERIAL' = conduce.tipoConduce === 'EQUIPO' ? 'EQUIPO' : 'MATERIAL';
    if (tipo === 'EQUIPO' && !fk.equipoId) throw new ValidationError('Un conduce de EQUIPO requiere seleccionar el equipo.');

    const cantidad = Number(conduce.cantidad);
    if (!Number.isFinite(cantidad) || cantidad <= 0) throw new ValidationError('La cantidad debe ser mayor que cero.');

    const capacidad =
      conduce.capacidadCamion !== undefined && conduce.capacidadCamion !== null
        ? optNum(conduce.capacidadCamion)
        : equipo?.capacidadM3 ?? null;

    const valores = {
      tipoConduce: tipo,
      fecha: conduce.fecha || hoy(),
      hora: conduce.hora || horaActual(),
      clienteId,
      ...fk,
      // Foto de los datos al momento de emisión, tomada de la base y no del navegador.
      clienteNombre: cliente.nombre,
      clienteRnc: cliente.rnc,
      servicioDescripcion: servicio?.descripcion ?? val(conduce.servicioDescripcion ?? conduce.material),
      choferNombre: chofer?.nombre ?? null,
      equipoFicha: equipo?.ficha ?? null,
      bombaFicha: bomba?.ficha ?? null,
      minaNombre: mina?.nombre ?? null,
      placa: equipo?.placa ?? val(conduce.placa),
      obra: requerido(opt(conduce.obra?.trim()), 'Indique la obra o proyecto de destino.'),
      cantidad,
      unidadMedida: conduce.unidadMedida || servicio?.unidadMedida || 'm3',
      precioUnitario: optNum(conduce.precioUnitario) ?? 0,
      turnoHorario: turnoValido(conduce.turnoHorario) ?? null,
      horaInicio: val(conduce.horaInicio),
      horaFin: val(conduce.horaFin),
      horasTrabajadas: optNum(conduce.horasTrabajadas) ?? null,
      horometroInicial: numLibre(conduce.horometroInicial) ?? null,
      horometroFinal: numLibre(conduce.horometroFinal) ?? null,
      viajes: conduce.viajes !== undefined && conduce.viajes !== null ? Math.round(Number(conduce.viajes)) : null,
      capacidadCamion: capacidad ?? null,
      sellado: conduce.sellado ?? true,
      estadoFacturacion: conduce.estadoFacturacion || 'Pendiente',
      numeroFactura: val(conduce.numeroFactura?.trim()),
      fechaFacturacion: val(conduce.fechaFacturacion),
      comentarios: val(conduce.comentarios),
    };
    if (!['Pendiente', 'Proforma', 'Facturado', 'Anulado'].includes(valores.estadoFacturacion)) {
      throw new ValidationError('Estado de facturación inválido.');
    }
    if (valores.estadoFacturacion === 'Facturado') {
      if (!valores.numeroFactura) {
        throw new ValidationError('Para guardar el conduce como Facturado escriba el número de factura.');
      }
      if (!valores.fechaFacturacion) valores.fechaFacturacion = hoy() < valores.fecha ? valores.fecha : hoy();
    }
    if (valores.fechaFacturacion && valores.fechaFacturacion < valores.fecha) {
      throw new ValidationError('La fecha de facturación no puede ser anterior a la fecha del conduce.');
    }
    if (
      valores.horometroInicial !== null &&
      valores.horometroFinal !== null &&
      valores.horometroFinal < valores.horometroInicial
    ) {
      throw new ValidationError('El horómetro final no puede ser menor que el horómetro inicial.');
    }
    if (valores.precioUnitario < 0) throw new ValidationError('El precio unitario no puede ser negativo.');

    // El número lo genera la base (secuencia). Solo se envía si el usuario escribió uno manual.
    const numeroManual = opt(conduce.numeroConduce?.trim());
    largos([
      ['El número de conduce', numeroManual, 20],
      ['La obra / proyecto', valores.obra, 200],
      ['El número de factura', valores.numeroFactura, 30],
      ['Los comentarios', valores.comentarios, 1000],
    ]);

    if (existente) {
      const [updated] = await db
        .update(schema.conduces)
        .set({ ...valores, ...(numeroManual ? { numeroConduce: numeroManual } : {}) })
        .where(eq(schema.conduces.id, existente.id))
        .returning();
      return mapConduce(updated);
    }
    const [created] = await db
      .insert(schema.conduces)
      .values({ id: input.id || genId('cnd'), ...valores, ...(numeroManual ? { numeroConduce: numeroManual } : {}) })
      .returning();
    return mapConduce(created);
  },

  async updateEstadoFacturacion(id: string, estado: 'Pendiente' | 'Facturado' | 'Anulado' | 'Proforma'): Promise<boolean> {
    if (!['Pendiente', 'Facturado', 'Anulado', 'Proforma'].includes(estado)) {
      throw new ValidationError('Estado de facturación inválido.');
    }
    const [current] = await db
      .select()
      .from(schema.conduces)
      .where(and(eq(schema.conduces.id, id), isNull(schema.conduces.deletedAt)));
    if (!current) return false;
    if (estado === 'Facturado' && !current.numeroFactura) {
      throw new ValidationError(
        `Para marcar el conduce ${current.numeroConduce} como Facturado, primero edítelo e indique el número de factura.`,
      );
    }
    await db
      .update(schema.conduces)
      .set({
        estadoFacturacion: estado,
        fechaFacturacion:
          estado === 'Facturado' && !current.fechaFacturacion
            ? hoy() < current.fecha
              ? current.fecha
              : hoy()
            : current.fechaFacturacion,
      })
      .where(eq(schema.conduces.id, id));
    return true;
  },

  async deleteConduce(id: string): Promise<boolean> {
    await db.update(schema.conduces).set({ deletedAt: new Date() }).where(eq(schema.conduces.id, id));
    return true;
  },

  // --- Gasoil ---
  async getConfiguracionGasoil(): Promise<ConfiguracionGasoil> {
    const [config] = await db.select().from(schema.gasoilConfig).where(eq(schema.gasoilConfig.id, CONFIG_ID));
    return (
      (config as unknown as ConfiguracionGasoil) || {
        capacidadTanquePrincipal: 0,
        nivelActual: 0,
        alertaNivelMinimo: 0,
        precioPorGalonDefecto: 0,
        precioCostoGalon: 0,
      }
    );
  },

  async saveConfiguracionGasoil(config: Partial<ConfiguracionGasoil>): Promise<ConfiguracionGasoil> {
    const [existing] = await db.select().from(schema.gasoilConfig).where(eq(schema.gasoilConfig.id, CONFIG_ID));
    const values = {
      capacidadTanquePrincipal: optNum(config.capacidadTanquePrincipal) ?? existing?.capacidadTanquePrincipal,
      nivelActual: optNum(config.nivelActual) ?? existing?.nivelActual ?? 0,
      alertaNivelMinimo: optNum(config.alertaNivelMinimo) ?? existing?.alertaNivelMinimo ?? 0,
      precioPorGalonDefecto: optNum(config.precioPorGalonDefecto) ?? existing?.precioPorGalonDefecto ?? 0,
      precioCostoGalon:
        optNum(config.precioCostoGalon) ?? existing?.precioCostoGalon ?? existing?.precioPorGalonDefecto ?? null,
    };
    const capacidad = requerido(values.capacidadTanquePrincipal, 'Indique la capacidad del tanque principal.');
    if (capacidad <= 0) throw new ValidationError('La capacidad del tanque debe ser mayor que cero.');
    if (values.nivelActual > capacidad) {
      throw new ValidationError(`El nivel actual (${values.nivelActual}) no puede superar la capacidad (${capacidad}).`);
    }
    const [saved] = await db
      .insert(schema.gasoilConfig)
      .values({ id: CONFIG_ID, ...values, capacidadTanquePrincipal: capacidad })
      .onConflictDoUpdate({
        target: schema.gasoilConfig.id,
        set: { ...values, capacidadTanquePrincipal: capacidad },
      })
      .returning();
    return saved as unknown as ConfiguracionGasoil;
  },

  async getComprasGasoil(): Promise<CompraGasoil[]> {
    const rows = await db
      .select({ compra: schema.gasoilCompras, proveedor: schema.proveedores.nombre })
      .from(schema.gasoilCompras)
      .innerJoin(schema.proveedores, eq(schema.proveedores.id, schema.gasoilCompras.proveedorId))
      .where(isNull(schema.gasoilCompras.deletedAt))
      .orderBy(desc(schema.gasoilCompras.fecha), desc(schema.gasoilCompras.createdAt));
    return rows.map((r) => ({
      ...(r.compra as any),
      proveedor: r.proveedor,
      recibidoPor: r.compra.recibidoPorNombre ?? undefined,
      totalMonto: r.compra.total ?? undefined,
    }));
  },

  async saveCompraGasoil(compra: Partial<CompraGasoil>): Promise<CompraGasoil> {
    const galones = Number(compra.galones);
    if (!Number.isFinite(galones) || galones <= 0) throw new ValidationError('Los galones comprados deben ser mayores que cero.');
    const nombreProveedor = (compra.proveedor || '').trim() || 'Distribuidora';
    largos([
      ['El nombre del proveedor', nombreProveedor, 150],
      ['El número de factura', compra.numeroFactura?.trim(), 30],
      ['Recibido por', compra.recibidoPor, 150],
      ['Las notas', compra.notas, 500],
    ]);
    if (Number(compra.precioPorGalon) < 0) throw new ValidationError('El precio por galón no puede ser negativo.');

    const creada = await db.transaction(async (tx) => {
      const [config] = await tx.select().from(schema.gasoilConfig).where(eq(schema.gasoilConfig.id, CONFIG_ID));
      const precioPorGalon =
        optNum(compra.precioPorGalon) || config?.precioCostoGalon || config?.precioPorGalonDefecto || 0;

      // Proveedor: se busca por nombre (sin distinguir mayúsculas) o se crea.
      let [proveedor] = await tx
        .select()
        .from(schema.proveedores)
        .where(and(sql`lower(${schema.proveedores.nombre}) = lower(${nombreProveedor})`, isNull(schema.proveedores.deletedAt)));
      if (!proveedor) {
        [proveedor] = await tx
          .insert(schema.proveedores)
          .values({ id: genId('prov'), nombre: nombreProveedor })
          .returning();
      }

      const [row] = await tx
        .insert(schema.gasoilCompras)
        .values({
          id: compra.id || genId('gcom'),
          fecha: compra.fecha || hoy(),
          proveedorId: proveedor.id,
          numeroFactura: val(compra.numeroFactura?.trim()),
          galones,
          precioPorGalon,
          recibidoPorNombre: val(compra.recibidoPor) ?? 'Encargado de Patio',
          notas: val(compra.notas),
        })
        .returning();

      await ajustarNivel(tx, { delta: galones });
      return { ...(row as any), proveedor: proveedor.nombre, recibidoPor: row.recibidoPorNombre, totalMonto: row.total };
    });
    return creada as CompraGasoil;
  },

  async deleteCompraGasoil(id: string): Promise<boolean> {
    await db.transaction(async (tx) => {
      const [item] = await tx
        .update(schema.gasoilCompras)
        .set({ deletedAt: new Date() })
        .where(and(eq(schema.gasoilCompras.id, id), isNull(schema.gasoilCompras.deletedAt)))
        .returning();
      if (item) await ajustarNivel(tx, { delta: -Number(item.galones) });
    });
    return true;
  },

  async getDespachosGasoil(): Promise<DespachoGasoil[]> {
    const rows = await db
      .select()
      .from(schema.gasoilDespachos)
      .where(isNull(schema.gasoilDespachos.deletedAt))
      .orderBy(desc(schema.gasoilDespachos.fecha), desc(schema.gasoilDespachos.createdAt));
    return rows.map(mapDespacho);
  },

  async saveDespachoGasoil(despacho: Partial<DespachoGasoil>): Promise<DespachoGasoil> {
    const galones = Number(despacho.galones);
    if (!Number.isFinite(galones) || galones <= 0) throw new ValidationError('Los galones despachados deben ser mayores que cero.');
    const equipoId = requerido(opt(despacho.equipoId), 'Seleccione el equipo al que se despacha gasoil.');
    largos([['Las notas', despacho.notas, 500]]);
    const horometro = numLibre(despacho.horometroKm);
    if (despacho.horometroKm && horometro === null) {
      throw new ValidationError('El horómetro/kilometraje debe ser un número (ej. 128450).');
    }
    const equipo = await buscarActivo(schema.equipos, equipoId);
    if (!equipo) throw new ValidationError('El equipo seleccionado no existe o fue eliminado.');
    const empleadoId = val(despacho.empleadoId);
    const empleado = empleadoId ? await buscarActivo(schema.empleados, empleadoId) : null;
    if (empleadoId && !empleado) throw new ValidationError('El empleado seleccionado no existe o fue eliminado.');

    const creado = await db.transaction(async (tx) => {
      // Se bloquea el tanque antes de insertar: dos despachos simultáneos se ejecutan en orden.
      await ajustarNivel(tx, { delta: -galones }, true);
      const [row] = await tx
        .insert(schema.gasoilDespachos)
        .values({
          id: despacho.id || genId('gdes'),
          fecha: despacho.fecha || hoy(),
          hora: despacho.hora || horaActual(),
          equipoId,
          empleadoId,
          conduceId: val(despacho.conduceId),
          equipoFicha: equipo.ficha,
          empleadoNombre: empleado?.nombre ?? val(despacho.empleadoNombre),
          galones,
          horometroKm: numLibre(despacho.horometroKm) ?? null,
          notas: val(despacho.notas),
        })
        .returning();
      return row;
    });
    return mapDespacho(creado);
  },

  async deleteDespachoGasoil(id: string): Promise<boolean> {
    await db.transaction(async (tx) => {
      const [item] = await tx
        .update(schema.gasoilDespachos)
        .set({ deletedAt: new Date() })
        .where(and(eq(schema.gasoilDespachos.id, id), isNull(schema.gasoilDespachos.deletedAt)))
        .returning();
      if (item) await ajustarNivel(tx, { delta: Number(item.galones) });
    });
    return true;
  },

  async getConteosGasoil(): Promise<ConteoGasoil[]> {
    const rows = await db
      .select()
      .from(schema.gasoilConteos)
      .where(isNull(schema.gasoilConteos.deletedAt))
      .orderBy(desc(schema.gasoilConteos.fecha), desc(schema.gasoilConteos.createdAt));
    return rows.map(mapConteo);
  },

  async saveConteoGasoil(conteo: Partial<ConteoGasoil>): Promise<ConteoGasoil> {
    const galonesMedidos = Number(conteo.galonesMedidos);
    if (conteo.galonesMedidos === undefined || conteo.galonesMedidos === null || String(conteo.galonesMedidos).trim() === '' || !Number.isFinite(galonesMedidos) || galonesMedidos < 0) {
      throw new ValidationError('Indique los galones medidos en el tanque (0 o más).');
    }
    largos([
      ['El responsable', conteo.responsable, 150],
      ['La observación', conteo.observacion ?? conteo.notas, 500],
    ]);

    const creado = await db.transaction(async (tx) => {
      // Bloquea el tanque, toma el nivel del sistema y lo fija a la medición física (fuente de verdad).
      const nivelSistema = await ajustarNivel(tx, { fijar: galonesMedidos });
      // El nivel del sistema se toma de la fila bloqueada, no de lo que muestra la pantalla (puede estar desactualizado).
      const galonesSistema = nivelSistema ?? optNum(conteo.galonesSistema) ?? 0;
      const [row] = await tx
        .insert(schema.gasoilConteos)
        .values({
          id: conteo.id || genId('gcnt'),
          fecha: conteo.fecha || hoy(),
          hora: conteo.hora || horaActual(),
          galonesMedidos,
          galonesSistema,
          responsableNombre: opt(conteo.responsable?.trim()) ?? 'Supervisor',
          observacion: val(conteo.observacion ?? conteo.notas),
        })
        .returning();
      return row;
    });
    return mapConteo(creado);
  },

  async deleteConteoGasoil(id: string): Promise<boolean> {
    await db.update(schema.gasoilConteos).set({ deletedAt: new Date() }).where(eq(schema.gasoilConteos.id, id));
    return true;
  },

  async isEmpty(): Promise<boolean> {
    const [row] = await db.select({ id: schema.clientes.id }).from(schema.clientes).limit(1);
    return !row;
  },

  async truncateAll(): Promise<void> {
    await db.execute(
      sql`TRUNCATE TABLE gasoil_despachos, gasoil_compras, gasoil_conteos, conduces, precios_cliente, equipos, empleados, servicios, minas, clientes, proveedores, gasoil_config RESTART IDENTITY CASCADE`,
    );
    await db.execute(sql`ALTER SEQUENCE conduce_numero_seq RESTART WITH 1`);
  },
};
