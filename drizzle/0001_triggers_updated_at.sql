-- Mantiene updated_at automáticamente en cada UPDATE.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clientes', 'minas', 'servicios', 'precios_cliente', 'empleados', 'equipos', 'conduces',
    'gasoil_config', 'proveedores', 'gasoil_compras', 'gasoil_despachos', 'gasoil_conteos'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER trg_%1$s_updated_at BEFORE UPDATE ON %1$I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t
    );
  END LOOP;
END
$$;
