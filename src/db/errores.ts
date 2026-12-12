/**
 * Traduce errores de PostgreSQL a mensajes que entiende el usuario.
 * Nunca se muestran códigos, nombres de tablas ni de restricciones.
 */

// Mensaje por restricción (nombre definido en src/db/schema.ts).
const MENSAJES: Record<string, string> = {
  // Clientes
  ck_clientes_nombre: 'El nombre del cliente no puede estar vacío.',
  ck_clientes_rnc: 'El RNC debe tener 9 dígitos o la cédula 11 dígitos.',
  ck_clientes_email: 'El correo electrónico no es válido. Ejemplo: compras@empresa.com',
  ux_clientes_rnc: 'Ya existe otro cliente con ese RNC/cédula.',
  // Minas
  ck_minas_nombre: 'El nombre de la mina no puede estar vacío.',
  ux_minas_nombre: 'Ya existe otra mina con ese nombre.',
  // Servicios
  ck_servicios_unidad: 'La unidad de medida del servicio no es válida (Hora, Día, Viaje, Metro, m³, Tonelada o Unidad).',
  ck_servicios_precio: 'El precio base no puede ser negativo.',
  ux_servicios_codigo: 'Ya existe otro servicio con ese código.',
  // Precios especiales
  ck_precios_precio: 'El precio especial no puede ser negativo.',
  ux_precios_cliente_servicio: 'Este cliente ya tiene un precio especial para ese servicio. Edite el existente.',
  // Empleados
  ck_empleados_nombre: 'El nombre del empleado no puede estar vacío.',
  ck_empleados_cedula: 'La cédula debe tener 11 dígitos (ej. 001-1234567-8).',
  ck_empleados_pagos: 'El salario y los pagos por viaje, metro u hora no pueden ser negativos.',
  ux_empleados_codigo: 'Ya existe otro empleado con ese código.',
  ux_empleados_cedula: 'Ya existe otro empleado con esa cédula.',
  // Equipos
  ck_equipos_ano: 'El año del equipo debe estar entre 1950 y 2100.',
  ck_equipos_no_negativos: 'La capacidad, el consumo, el horómetro y el odómetro no pueden ser negativos.',
  ux_equipos_codigo: 'Ya existe otro equipo con ese código.',
  ux_equipos_ficha: 'Ya existe otro equipo con esa ficha.',
  ux_equipos_placa: 'Ya existe otro equipo con esa placa.',
  // Conduces
  ck_conduces_obra: 'Indique la obra o proyecto de destino.',
  ck_conduces_cantidad: 'La cantidad del conduce debe ser mayor que cero.',
  ck_conduces_precio: 'El precio unitario no puede ser negativo.',
  ck_conduces_no_negativos: 'Las horas, el horómetro, los viajes y la capacidad no pueden ser negativos.',
  ck_horometro: 'El horómetro final no puede ser menor que el horómetro inicial.',
  ck_facturado: 'Para marcar el conduce como Facturado indique el número de factura.',
  ck_fecha_fact: 'La fecha de facturación no puede ser anterior a la fecha del conduce.',
  ck_equipo_tipo: 'Un conduce de equipo pesado requiere seleccionar el equipo.',
  ux_conduces_numero: 'Ya existe otro conduce con ese número. Deje el número vacío para que el sistema lo asigne.',
  // Gasoil
  ck_gasoil_capacidad: 'La capacidad del tanque debe ser mayor que cero.',
  ck_gasoil_no_negativos: 'Los niveles y precios del tanque no pueden ser negativos.',
  ck_nivel_capacidad: 'El nivel del tanque no puede superar su capacidad.',
  ck_proveedores_rnc: 'El RNC del proveedor debe tener 9 u 11 dígitos.',
  ux_proveedores_nombre: 'Ya existe otro proveedor con ese nombre.',
  ck_gcompras_galones: 'Los galones comprados deben ser mayores que cero.',
  ck_gcompras_precio: 'El precio por galón no puede ser negativo.',
  ux_gcompras_factura: 'Ya se registró una compra de este proveedor con ese número de factura.',
  ck_gdesp_galones: 'Los galones despachados deben ser mayores que cero.',
  ck_gdesp_horometro: 'El horómetro/kilometraje no puede ser negativo.',
  ck_gconteos_galones: 'Los galones medidos no pueden ser negativos.',
};

// Claves foráneas: qué significa no poder guardar/borrar por una relación.
const MENSAJES_FK: Record<string, string> = {
  cliente_id: 'El cliente seleccionado ya no existe. Recargue la página y elija otro.',
  servicio_id: 'El servicio seleccionado ya no existe. Recargue la página y elija otro.',
  chofer_id: 'El chofer u operador seleccionado ya no existe. Recargue la página y elija otro.',
  equipo_id: 'El equipo seleccionado ya no existe. Recargue la página y elija otro.',
  bomba_id: 'La bomba seleccionada ya no existe. Recargue la página y elija otra.',
  mina_id: 'La mina seleccionada ya no existe. Recargue la página y elija otra.',
  empleado_id: 'El empleado seleccionado ya no existe. Recargue la página y elija otro.',
  proveedor_id: 'El proveedor seleccionado ya no existe.',
  conduce_id: 'El conduce relacionado ya no existe.',
};

export interface ErrorUsuario {
  status: number;
  mensaje: string;
}

export function traducirErrorPostgres(err: any): ErrorUsuario | null {
  // Drizzle envuelve el error de Postgres en `cause`.
  const pg = err?.code && /^[0-9A-Z]{5}$/.test(err.code) ? err : err?.cause?.code ? err.cause : null;
  if (!pg) return null;

  const restriccion: string | undefined = pg.constraint;
  if (restriccion && MENSAJES[restriccion]) {
    return { status: pg.code === '23505' ? 409 : 400, mensaje: MENSAJES[restriccion] };
  }

  switch (pg.code) {
    case '23503': {
      if (/is still referenced/.test(pg.detail || '')) {
        return { status: 409, mensaje: 'No se puede eliminar porque tiene registros asociados (conduces, despachos o compras).' };
      }
      const col = Object.keys(MENSAJES_FK).find((c) => (restriccion || '').includes(c));
      return { status: 409, mensaje: col ? MENSAJES_FK[col] : 'Uno de los datos seleccionados ya no existe. Recargue la página.' };
    }
    case '23505':
      return { status: 409, mensaje: 'Ya existe un registro con ese mismo dato. Revise códigos, fichas, RNC, cédulas o números.' };
    case '23514':
      return { status: 400, mensaje: 'Algún dato no es válido. Revise los valores del formulario.' };
    case '23502':
      return { status: 400, mensaje: `Falta un dato obligatorio${pg.column ? ` (${pg.column.replace(/_/g, ' ')})` : ''}.` };
    case '22001':
      return { status: 400, mensaje: 'Uno de los textos es demasiado largo. Acórtelo e intente de nuevo.' };
    case '22003':
      return { status: 400, mensaje: 'Uno de los números es demasiado grande.' };
    case '22P02':
    case '22007':
    case '22008':
      return { status: 400, mensaje: 'Una fecha, hora o número tiene un formato inválido.' };
    case '40001':
    case '40P01':
      return { status: 409, mensaje: 'Otra persona estaba guardando al mismo tiempo. Intente de nuevo.' };
    default:
      return null;
  }
}
