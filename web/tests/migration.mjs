import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const schema=read('../schema.sql')
const migration=read('../../supabase/merge_monitors.sql')
const db=new PGlite()
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create schema auth;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now());
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
 ${schema}
 alter table stand_private.members drop constraint members_grade_check;
 alter table stand_private.members add constraint members_grade_check check(grade in ('admin','operator','monitor','blocked'));
 alter policy stand_read on public.stand_feeds using(public.stand_role() in ('admin','operator') or (kind='news' and public.stand_role()='monitor'));
 insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid,'u'||i||'@example.org',now() from generate_series(1,5) i;
 select stand_private.bootstrap('u1@example.org');
 insert into stand_private.members select id,email,case email when 'u2@example.org' then 'operator' when 'u3@example.org' then 'monitor' else 'blocked' end
 from auth.users where email in ('u2@example.org','u3@example.org','u4@example.org');
 insert into public.stand_feeds(kind,payload) values('news','{}'),('sanctions','{}'),('archive','[{"ref":["sample"]}]');
 ${migration}
 ${migration}
 do $$begin
  assert (select count(*) from stand_private.decisions where old_grade='operator' and new_grade='monitor')=1;
  assert (select count(*) from stand_private.members where grade='monitor')=2;
  assert (select count(*) from stand_private.members where grade='blocked')=1;
  assert (select payload from public.stand_feeds where kind='archive')='[{"ref":["sample"]}]'::jsonb;
 end$$;
 set role authenticated;
 set test.uid = '00000000-0000-0000-0000-000000000001';
 do $$begin
  assert public.stand_role()='admin';
  begin
   perform public.stand_decide('00000000-0000-0000-0000-000000000005','u5@example.org','pending','operator');
   raise exception 'legacy grade accepted';
  exception when invalid_parameter_value then null; end;
 end$$;
 set test.uid = '00000000-0000-0000-0000-000000000002';
 do $$begin
  assert public.stand_role()='monitor' and (select count(*) from public.stand_feeds)=3;
  begin perform public.stand_members();raise exception 'members visible';exception when insufficient_privilege then null;end;
 end$$;
 set test.uid = '00000000-0000-0000-0000-000000000003';
 do $$begin assert public.stand_role()='monitor' and (select count(*) from public.stand_feeds)=3; end$$;
 set test.uid = '00000000-0000-0000-0000-000000000004';
 do $$begin assert public.stand_role()='blocked' and not exists(select from public.stand_feeds);end$$;
 set test.uid = '00000000-0000-0000-0000-000000000005';
 do $$begin assert public.stand_role()='pending' and not exists(select from public.stand_feeds);end$$;`)
 console.log('Idempotent permission migration, records, audit and access checks passed')
}finally{await db.close()}
