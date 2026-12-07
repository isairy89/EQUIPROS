CREATE TYPE "public"."estado_equipo" AS ENUM('Operativo', 'En Mantenimiento', 'Fuera de Servicio');--> statement-breakpoint
CREATE TYPE "public"."estado_factura" AS ENUM('Pendiente', 'Proforma', 'Facturado', 'Anulado');--> statement-breakpoint
CREATE TYPE "public"."estado_registro" AS ENUM('Activo', 'Inactivo');--> statement-breakpoint
CREATE TYPE "public"."tipo_conduce" AS ENUM('EQUIPO', 'MATERIAL');--> statement-breakpoint
CREATE TYPE "public"."turno" AS ENUM('Mañana', 'Tarde', 'Noche');--> statement-breakpoint
CREATE SEQUENCE "public"."conduce_numero_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "clientes" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" varchar(150) NOT NULL,
	"rnc" varchar(11) NOT NULL,
	"telefono" varchar(20),
	"email" varchar(254),
	"direccion" varchar(255),
	"contacto" varchar(120),
	"estado" "estado_registro" DEFAULT 'Activo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_clientes_nombre" CHECK (btrim("clientes"."nombre") <> ''),
	CONSTRAINT "ck_clientes_rnc" CHECK ("clientes"."rnc" ~ '^[0-9]{9}$|^[0-9]{11}$'),
	CONSTRAINT "ck_clientes_email" CHECK ("clientes"."email" IS NULL OR "clientes"."email" ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
--> statement-breakpoint
CREATE TABLE "conduces" (
	"id" text PRIMARY KEY NOT NULL,
	"numero_conduce" varchar(20) DEFAULT ('CON-' || to_char(now() AT TIME ZONE 'America/Santo_Domingo', 'YYYY') || '-' || lpad(nextval('conduce_numero_seq')::text, 6, '0')) NOT NULL,
	"tipo_conduce" "tipo_conduce" DEFAULT 'MATERIAL' NOT NULL,
	"fecha" date NOT NULL,
	"hora" time,
	"cliente_id" text NOT NULL,
	"servicio_id" text,
	"chofer_id" text,
	"equipo_id" text,
	"bomba_id" text,
	"mina_id" text,
	"cliente_nombre" varchar(150) NOT NULL,
	"cliente_rnc" varchar(11),
	"servicio_descripcion" varchar(200),
	"chofer_nombre" varchar(150),
	"equipo_ficha" varchar(80),
	"bomba_ficha" varchar(80),
	"mina_nombre" varchar(120),
	"placa" varchar(10),
	"obra" varchar(200) NOT NULL,
	"cantidad" numeric(12, 2) NOT NULL,
	"unidad_medida" varchar(20) NOT NULL,
	"precio_unitario" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total_monto" numeric(16, 2) GENERATED ALWAYS AS (round(cantidad * precio_unitario, 2)) STORED,
	"turno_horario" "turno",
	"hora_inicio" time,
	"hora_fin" time,
	"horas_trabajadas" numeric(6, 2),
	"horometro_inicial" numeric(12, 1),
	"horometro_final" numeric(12, 1),
	"viajes" integer,
	"capacidad_camion" numeric(8, 2),
	"sellado" boolean DEFAULT true NOT NULL,
	"estado_facturacion" "estado_factura" DEFAULT 'Pendiente' NOT NULL,
	"numero_factura" varchar(30),
	"fecha_facturacion" date,
	"comentarios" varchar(1000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_conduces_obra" CHECK (btrim("conduces"."obra") <> ''),
	CONSTRAINT "ck_conduces_cantidad" CHECK ("conduces"."cantidad" > 0),
	CONSTRAINT "ck_conduces_precio" CHECK ("conduces"."precio_unitario" >= 0),
	CONSTRAINT "ck_conduces_no_negativos" CHECK (coalesce("conduces"."horas_trabajadas", 0) >= 0 AND coalesce("conduces"."horometro_inicial", 0) >= 0
          AND coalesce("conduces"."viajes", 0) >= 0 AND coalesce("conduces"."capacidad_camion", 0) >= 0),
	CONSTRAINT "ck_horometro" CHECK ("conduces"."horometro_final" IS NULL OR "conduces"."horometro_inicial" IS NULL OR "conduces"."horometro_final" >= "conduces"."horometro_inicial"),
	CONSTRAINT "ck_facturado" CHECK ("conduces"."estado_facturacion" <> 'Facturado' OR ("conduces"."numero_factura" IS NOT NULL AND "conduces"."fecha_facturacion" IS NOT NULL)),
	CONSTRAINT "ck_fecha_fact" CHECK ("conduces"."fecha_facturacion" IS NULL OR "conduces"."fecha_facturacion" >= "conduces"."fecha"),
	CONSTRAINT "ck_equipo_tipo" CHECK ("conduces"."tipo_conduce" <> 'EQUIPO' OR "conduces"."equipo_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "empleados" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" varchar(20) NOT NULL,
	"nombre" varchar(150) NOT NULL,
	"cedula" char(11),
	"telefono" varchar(20),
	"cargo" varchar(60) NOT NULL,
	"salario_base" numeric(14, 2) DEFAULT 0 NOT NULL,
	"pago_por_viaje" numeric(14, 2) DEFAULT 0 NOT NULL,
	"pago_por_metro" numeric(14, 2) DEFAULT 0 NOT NULL,
	"pago_por_hora" numeric(14, 2) DEFAULT 0 NOT NULL,
	"estado" "estado_registro" DEFAULT 'Activo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_empleados_nombre" CHECK (btrim("empleados"."nombre") <> ''),
	CONSTRAINT "ck_empleados_cedula" CHECK ("empleados"."cedula" IS NULL OR "empleados"."cedula" ~ '^[0-9]{11}$'),
	CONSTRAINT "ck_empleados_pagos" CHECK ("empleados"."salario_base" >= 0 AND "empleados"."pago_por_viaje" >= 0 AND "empleados"."pago_por_metro" >= 0 AND "empleados"."pago_por_hora" >= 0)
);
--> statement-breakpoint
CREATE TABLE "equipos" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" varchar(20) NOT NULL,
	"ficha" varchar(80) NOT NULL,
	"tipo" varchar(60) NOT NULL,
	"marca" varchar(60),
	"modelo" varchar(60),
	"placa" varchar(10),
	"ano" smallint,
	"capacidad_m3" numeric(8, 2),
	"consumo_promedio_gasoil" numeric(8, 2),
	"ultimo_horometro" numeric(12, 1),
	"ultimo_odometro" numeric(12, 1),
	"estado" "estado_equipo" DEFAULT 'Operativo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_equipos_ano" CHECK ("equipos"."ano" IS NULL OR "equipos"."ano" BETWEEN 1950 AND 2100),
	CONSTRAINT "ck_equipos_no_negativos" CHECK (coalesce("equipos"."capacidad_m3", 0) >= 0 AND coalesce("equipos"."consumo_promedio_gasoil", 0) >= 0
          AND coalesce("equipos"."ultimo_horometro", 0) >= 0 AND coalesce("equipos"."ultimo_odometro", 0) >= 0)
);
--> statement-breakpoint
CREATE TABLE "gasoil_compras" (
	"id" text PRIMARY KEY NOT NULL,
	"fecha" date NOT NULL,
	"proveedor_id" text NOT NULL,
	"numero_factura" varchar(30),
	"galones" numeric(12, 3) NOT NULL,
	"precio_por_galon" numeric(10, 2) NOT NULL,
	"total" numeric(16, 2) GENERATED ALWAYS AS (round(galones * precio_por_galon, 2)) STORED,
	"recibido_por_id" text,
	"recibido_por_nombre" varchar(150),
	"notas" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_gcompras_galones" CHECK ("gasoil_compras"."galones" > 0),
	CONSTRAINT "ck_gcompras_precio" CHECK ("gasoil_compras"."precio_por_galon" >= 0)
);
--> statement-breakpoint
CREATE TABLE "gasoil_config" (
	"id" text PRIMARY KEY DEFAULT 'main_tank' NOT NULL,
	"capacidad_tanque_principal" numeric(12, 2) NOT NULL,
	"nivel_actual" numeric(12, 2) NOT NULL,
	"alerta_nivel_minimo" numeric(12, 2) NOT NULL,
	"precio_por_galon_defecto" numeric(10, 2) NOT NULL,
	"precio_costo_galon" numeric(10, 2),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_gasoil_config_unica" CHECK ("gasoil_config"."id" = 'main_tank'),
	CONSTRAINT "ck_gasoil_capacidad" CHECK ("gasoil_config"."capacidad_tanque_principal" > 0),
	CONSTRAINT "ck_gasoil_no_negativos" CHECK ("gasoil_config"."nivel_actual" >= 0 AND "gasoil_config"."alerta_nivel_minimo" >= 0 AND "gasoil_config"."precio_por_galon_defecto" >= 0
          AND coalesce("gasoil_config"."precio_costo_galon", 0) >= 0),
	CONSTRAINT "ck_nivel_capacidad" CHECK ("gasoil_config"."nivel_actual" <= "gasoil_config"."capacidad_tanque_principal")
);
--> statement-breakpoint
CREATE TABLE "gasoil_conteos" (
	"id" text PRIMARY KEY NOT NULL,
	"fecha" date NOT NULL,
	"hora" time,
	"galones_medidos" numeric(12, 3) NOT NULL,
	"galones_sistema" numeric(12, 3) NOT NULL,
	"diferencia" numeric(12, 3) GENERATED ALWAYS AS (galones_medidos - galones_sistema) STORED,
	"responsable_id" text,
	"responsable_nombre" varchar(150) NOT NULL,
	"observacion" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_gconteos_galones" CHECK ("gasoil_conteos"."galones_medidos" >= 0 AND "gasoil_conteos"."galones_sistema" >= 0)
);
--> statement-breakpoint
CREATE TABLE "gasoil_despachos" (
	"id" text PRIMARY KEY NOT NULL,
	"fecha" date NOT NULL,
	"hora" time,
	"equipo_id" text NOT NULL,
	"empleado_id" text,
	"conduce_id" text,
	"equipo_ficha" varchar(80) NOT NULL,
	"empleado_nombre" varchar(150),
	"galones" numeric(12, 3) NOT NULL,
	"horometro_km" numeric(12, 1),
	"notas" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_gdesp_galones" CHECK ("gasoil_despachos"."galones" > 0),
	CONSTRAINT "ck_gdesp_horometro" CHECK ("gasoil_despachos"."horometro_km" IS NULL OR "gasoil_despachos"."horometro_km" >= 0)
);
--> statement-breakpoint
CREATE TABLE "minas" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" varchar(120) NOT NULL,
	"ubicacion" varchar(255),
	"contacto" varchar(120),
	"telefono" varchar(20),
	"estado" "estado_registro" DEFAULT 'Activo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_minas_nombre" CHECK (btrim("minas"."nombre") <> '')
);
--> statement-breakpoint
CREATE TABLE "precios_cliente" (
	"id" text PRIMARY KEY NOT NULL,
	"cliente_id" text NOT NULL,
	"servicio_id" text NOT NULL,
	"precio_especial" numeric(14, 2) NOT NULL,
	"notas" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ux_precios_cliente_servicio" UNIQUE("cliente_id","servicio_id"),
	CONSTRAINT "ck_precios_precio" CHECK ("precios_cliente"."precio_especial" >= 0)
);
--> statement-breakpoint
CREATE TABLE "proveedores" (
	"id" text PRIMARY KEY NOT NULL,
	"nombre" varchar(150) NOT NULL,
	"rnc" varchar(11),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_proveedores_rnc" CHECK ("proveedores"."rnc" IS NULL OR "proveedores"."rnc" ~ '^[0-9]{9}$|^[0-9]{11}$')
);
--> statement-breakpoint
CREATE TABLE "servicios" (
	"id" text PRIMARY KEY NOT NULL,
	"codigo" varchar(20) NOT NULL,
	"descripcion" varchar(200) NOT NULL,
	"unidad_medida" varchar(20) NOT NULL,
	"precio_base" numeric(14, 2) NOT NULL,
	"categoria" varchar(60),
	"estado" "estado_registro" DEFAULT 'Activo' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_servicios_unidad" CHECK ("servicios"."unidad_medida" IN ('HORA','VIAJE','METRO','m3','tonelada','unidad')),
	CONSTRAINT "ck_servicios_precio" CHECK ("servicios"."precio_base" >= 0)
);
--> statement-breakpoint
ALTER TABLE "conduces" ADD CONSTRAINT "conduces_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conduces" ADD CONSTRAINT "conduces_servicio_id_servicios_id_fk" FOREIGN KEY ("servicio_id") REFERENCES "public"."servicios"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conduces" ADD CONSTRAINT "conduces_chofer_id_empleados_id_fk" FOREIGN KEY ("chofer_id") REFERENCES "public"."empleados"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conduces" ADD CONSTRAINT "conduces_equipo_id_equipos_id_fk" FOREIGN KEY ("equipo_id") REFERENCES "public"."equipos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conduces" ADD CONSTRAINT "conduces_bomba_id_equipos_id_fk" FOREIGN KEY ("bomba_id") REFERENCES "public"."equipos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conduces" ADD CONSTRAINT "conduces_mina_id_minas_id_fk" FOREIGN KEY ("mina_id") REFERENCES "public"."minas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gasoil_compras" ADD CONSTRAINT "gasoil_compras_proveedor_id_proveedores_id_fk" FOREIGN KEY ("proveedor_id") REFERENCES "public"."proveedores"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gasoil_compras" ADD CONSTRAINT "gasoil_compras_recibido_por_id_empleados_id_fk" FOREIGN KEY ("recibido_por_id") REFERENCES "public"."empleados"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gasoil_conteos" ADD CONSTRAINT "gasoil_conteos_responsable_id_empleados_id_fk" FOREIGN KEY ("responsable_id") REFERENCES "public"."empleados"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gasoil_despachos" ADD CONSTRAINT "gasoil_despachos_equipo_id_equipos_id_fk" FOREIGN KEY ("equipo_id") REFERENCES "public"."equipos"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gasoil_despachos" ADD CONSTRAINT "gasoil_despachos_empleado_id_empleados_id_fk" FOREIGN KEY ("empleado_id") REFERENCES "public"."empleados"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gasoil_despachos" ADD CONSTRAINT "gasoil_despachos_conduce_id_conduces_id_fk" FOREIGN KEY ("conduce_id") REFERENCES "public"."conduces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "precios_cliente" ADD CONSTRAINT "precios_cliente_cliente_id_clientes_id_fk" FOREIGN KEY ("cliente_id") REFERENCES "public"."clientes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "precios_cliente" ADD CONSTRAINT "precios_cliente_servicio_id_servicios_id_fk" FOREIGN KEY ("servicio_id") REFERENCES "public"."servicios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_clientes_rnc" ON "clientes" USING btree ("rnc") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_clientes_nombre" ON "clientes" USING btree (lower("nombre"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_conduces_numero" ON "conduces" USING btree ("numero_conduce");--> statement-breakpoint
CREATE INDEX "ix_conduces_fecha" ON "conduces" USING btree ("fecha" DESC NULLS LAST,"created_at" DESC NULLS LAST) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_conduces_cliente_fecha" ON "conduces" USING btree ("cliente_id","fecha") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_conduces_chofer_fecha" ON "conduces" USING btree ("chofer_id","fecha") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_conduces_equipo_fecha" ON "conduces" USING btree ("equipo_id","fecha") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_conduces_bomba" ON "conduces" USING btree ("bomba_id");--> statement-breakpoint
CREATE INDEX "ix_conduces_mina" ON "conduces" USING btree ("mina_id");--> statement-breakpoint
CREATE INDEX "ix_conduces_servicio" ON "conduces" USING btree ("servicio_id");--> statement-breakpoint
CREATE INDEX "ix_conduces_facturacion" ON "conduces" USING btree ("estado_facturacion","fecha") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_empleados_codigo" ON "empleados" USING btree ("codigo") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_empleados_cedula" ON "empleados" USING btree ("cedula") WHERE cedula IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_equipos_codigo" ON "equipos" USING btree ("codigo") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_equipos_ficha" ON "equipos" USING btree ("ficha") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_equipos_placa" ON "equipos" USING btree ("placa") WHERE placa IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_equipos_tipo_estado" ON "equipos" USING btree ("tipo","estado") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_gcompras_factura" ON "gasoil_compras" USING btree ("proveedor_id","numero_factura") WHERE numero_factura IS NOT NULL AND deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_gcompras_fecha" ON "gasoil_compras" USING btree ("fecha" DESC NULLS LAST) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_gcompras_proveedor" ON "gasoil_compras" USING btree ("proveedor_id");--> statement-breakpoint
CREATE INDEX "ix_gcompras_recibido" ON "gasoil_compras" USING btree ("recibido_por_id");--> statement-breakpoint
CREATE INDEX "ix_gconteos_fecha" ON "gasoil_conteos" USING btree ("fecha" DESC NULLS LAST) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_gconteos_responsable" ON "gasoil_conteos" USING btree ("responsable_id");--> statement-breakpoint
CREATE INDEX "ix_gdesp_fecha" ON "gasoil_despachos" USING btree ("fecha" DESC NULLS LAST) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_gdesp_equipo_fecha" ON "gasoil_despachos" USING btree ("equipo_id","fecha") WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_gdesp_empleado" ON "gasoil_despachos" USING btree ("empleado_id");--> statement-breakpoint
CREATE INDEX "ix_gdesp_conduce" ON "gasoil_despachos" USING btree ("conduce_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_minas_nombre" ON "minas" USING btree (lower("nombre")) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE INDEX "ix_precios_servicio" ON "precios_cliente" USING btree ("servicio_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_proveedores_nombre" ON "proveedores" USING btree (lower("nombre")) WHERE deleted_at IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_servicios_codigo" ON "servicios" USING btree ("codigo") WHERE deleted_at IS NULL;