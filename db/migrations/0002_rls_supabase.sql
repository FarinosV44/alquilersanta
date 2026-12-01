-- En Supabase el esquema public se expone por la API REST (PostgREST) a los roles anon/authenticated.
-- Activamos RLS sin políticas en todas las tablas: nadie puede leerlas con la clave pública.
-- La aplicación conecta por PostgreSQL con el rol propietario (DATABASE_URL), que no está sujeto a RLS.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;
