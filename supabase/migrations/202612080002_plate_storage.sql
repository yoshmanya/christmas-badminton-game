begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('plate-private','plate-private',false,1500000,array['image/jpeg','image/png','image/webp']);
-- Restrictive policy also constrains permissive object policies already present on the project.
create policy plate_service_only on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'plate-private') with check (bucket_id <> 'plate-private');
commit;
