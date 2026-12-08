-- Applies only to this game's dedicated private bucket. Not applied in production yet.
update storage.buckets
set file_size_limit = 2000000, allowed_mime_types = array['image/jpeg','image/png']
where id = 'plate-private' and not public;
