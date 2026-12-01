-- Solo Supabase: bucket privado para las cartas (sin políticas públicas; acceso solo con la service role desde el servidor).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('letters', 'letters', false, 12582912, array['image/jpeg'])
on conflict (id) do update set public = false;
