-- Run against these two synthetic fixture namespaces only.
begin read only;
select bucket_id,split_part(name,'/',2) as kind,count(*) as objects,
       sum((metadata->>'size')::integer) as bytes,
       count(*) filter(where trim(both '"' from coalesce(metadata->>'eTag',metadata->>'etag')) =
         case split_part(name,'/',2)
           when 'gift.png' then '482430c56d2d1361790a563456bb9bed'
           when 'original.png' then '351034bb2fda1c60cb37c72305af6c27'
           when 'redacted.png' then '830c495cef0be7c03b544579082728d0'
         end) as matching_fixture_etags
from storage.objects where bucket_id in ('plate-media-1209','plate-ui-1209')
group by 1,2 order by 1,2;

select 'media' as fixture,enabled,expires from plate_media_1209.control
union all select 'ui',enabled,expires from plate_ui_1209.control;

set local role authenticated;
select count(*) as visible_objects from storage.objects
where bucket_id in ('plate-media-1209','plate-ui-1209');
select scope,
       has_schema_privilege(current_user,scope,'usage') as can_use_schema,
       has_function_privilege(current_user,'public.'||scope||'_access(text,text,bigint,jsonb)','execute') as can_call_rpc
from unnest(array['plate_media_1209','plate_ui_1209']) as scope;
rollback;
