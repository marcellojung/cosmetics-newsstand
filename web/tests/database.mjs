import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
const schema = readFileSync(new URL('../schema.sql',import.meta.url),'utf8')
const writer=readFileSync(new URL('../writer.sql',import.meta.url),'utf8')
const db=new PGlite()
await db.exec(`create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now());
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
${schema}
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid,'user'||i||'@example.org',case when i<5 then now() end from generate_series(1,5) i;
select stand_private.bootstrap('user1@example.org');
${writer}
insert into stand_private.writers select k,encode(sha256(convert_to(k,'UTF8')),'hex') from unnest(array['seed','daily']) k;
set role anon;
do $$
declare data jsonb:='{"news":{"items":{"1":{}}},"sanctions":{"records":{"1":{}},"changes":[1]},"archive":[{}]}';
begin
  begin perform public.stand_sync('bad','load'); raise exception 'bad auth'; exception when insufficient_privilege then null; end;
  begin perform public.stand_sync('daily','seed',data); raise exception 'daily seed'; exception when insufficient_privilege then null; end;
  assert public.stand_sync('seed','seed',data)='true'::jsonb;
  begin perform public.stand_sync('seed','seed',data); raise exception 'seed reuse'; exception when insufficient_privilege then null; end;
  assert public.stand_sync('daily','load')=data-'archive';
  begin perform public.stand_sync('daily','write',data); raise exception 'archive write'; exception when insufficient_privilege then null; end;
  begin perform public.stand_sync('daily','write',jsonb_set(data-'archive','{sanctions,changes}','[]'));
    raise exception 'lost history'; exception when raise_exception then assert sqlerrm like 'Existing notices%'; end;
  assert public.stand_sync('daily','write',data-'archive')='true'::jsonb;
end $$;
do $$begin
  assert not has_table_privilege('public.stand_feeds','SELECT');
  assert not has_function_privilege('public.stand_members()','execute');
end$$;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000001';
do $$begin
  assert public.stand_role()='admin';
  assert (select count(*) from public.stand_members())=4;
  assert (select count(*) from public.stand_feeds)=3;
  begin perform public.stand_decide('00000000-0000-0000-0000-000000000001','user1@example.org','admin','blocked');
    raise exception 'self edit'; exception when insufficient_privilege then null; end;
  perform public.stand_decide('00000000-0000-0000-0000-000000000002','user2@example.org','pending','operator');
  perform public.stand_decide('00000000-0000-0000-0000-000000000003','user3@example.org','pending','monitor');
end$$;
set test.uid = '00000000-0000-0000-0000-000000000002';
do $$begin
  assert public.stand_role()='operator' and (select count(*) from public.stand_feeds)=3;
  begin perform public.stand_members(); raise exception 'list'; exception when insufficient_privilege then null; end;
  begin perform public.stand_decide('00000000-0000-0000-0000-000000000003','user3@example.org','monitor','admin');
    raise exception 'approve'; exception when insufficient_privilege then null; end;
  assert not has_table_privilege('public.stand_feeds','UPDATE');
  assert not has_schema_privilege('stand_private','USAGE');
end$$;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$begin
  assert public.stand_role()='monitor' and (select array_agg(kind) from public.stand_feeds)=array['news'];
  assert not exists(select from public.stand_feeds where kind in ('archive','sanctions'));
end$$;
set test.uid = '00000000-0000-0000-0000-000000000004';
do $$begin assert public.stand_role()='pending' and not exists(select from public.stand_feeds);end$$;
set test.uid = '00000000-0000-0000-0000-000000000001';
select public.stand_decide('00000000-0000-0000-0000-000000000002','user2@example.org','operator','blocked');
set test.uid = '00000000-0000-0000-0000-000000000002';
do $$begin assert public.stand_role()='blocked' and not exists(select from public.stand_feeds);end$$;
reset role;
do $$begin assert (select count(*) from stand_private.decisions)=4;end$$;
update auth.users set email='changed@example.org' where email='user3@example.org';
set role authenticated;
set test.uid = '00000000-0000-0000-0000-000000000003';
do $$begin assert public.stand_role()='pending' and not exists(select from public.stand_feeds);end$$;`)
await db.close()
console.log('Postgres role and approval checks passed')
