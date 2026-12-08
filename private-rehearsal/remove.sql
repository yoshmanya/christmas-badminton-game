begin;
drop function public.plate_trial_1208_access(text,text,bigint,jsonb);
drop table plate_trial_1208.passes, plate_trial_1208.control;
drop schema plate_trial_1208 restrict;
commit;
