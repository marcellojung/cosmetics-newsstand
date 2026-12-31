import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const db=new PGlite()
try {
 await db.exec(`
 create role anon; create role authenticated; create role service_role;
 create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz default now());
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
 ${read('schema.sql')}
 ${read('writer.sql')}
 create schema vault; create schema extensions; create schema cron;
 create table vault.decrypted_secrets(id uuid default gen_random_uuid(),decrypted_secret text);
 create function vault.create_secret(text) returns uuid language sql as $$insert into vault.decrypted_secrets(decrypted_secret) values($1) returning id$$;
 create function vault.update_secret(uuid,text) returns void language sql as $$update vault.decrypted_secrets set decrypted_secret=$2 where id=$1$$;
 create function cron.schedule(text,text,text) returns int language sql as $$select 1$$;
 create table public.mock(method text primary key, response jsonb);
 create function extensions.http_post(varchar,varchar,varchar) returns table(status int,content text) language sql as $$
   select 200,jsonb_build_object('ok',true,'result',response)::text from public.mock where method=split_part($1,'/',5)
 $$;
 ${read('alerts.sql').replace(/^create extension.*$/gm,'')}
 insert into public.mock values ('getMe','{"username":"StandTestBot"}'),('getWebhookInfo','{"url":""}'),('getUpdates','[]'),('sendMessage','{"message_id":4}');
 insert into auth.users values ('00000000-0000-0000-0000-000000000001','owner@example.org',now()),('00000000-0000-0000-0000-000000000002','test@example.org',now()),('00000000-0000-0000-0000-000000000003','unverified@example.org',null);
 select stand_private.bootstrap('owner@example.org');
 insert into stand_private.writers values('daily',encode(sha256(convert_to('test','UTF8')),'hex'));
 set role anon;
 do $$begin
   assert not has_function_privilege('public.stand_telegram(text,text)','execute');
   begin perform public.stand_failure('invalid','12','1','{}');raise exception 'bad writer';exception when insufficient_privilege then null;end;
 end$$;
 set role authenticated; set test.uid='00000000-0000-0000-0000-000000000002';
 do $$begin
   begin perform public.stand_telegram();raise exception 'Not the owner';exception when insufficient_privilege then null;end;
 end$$;
 set test.uid='00000000-0000-0000-0000-000000000001';
 do $$begin assert public.stand_telegram('connect','bad')->>'error'='token';
   assert public.stand_telegram('connect','123456:'||repeat('x',35))->>'pairing' is not null; end$$;
 reset role;
 update public.mock set response=jsonb_build_array(jsonb_build_object('message',jsonb_build_object(
   'chat',jsonb_build_object('id',42,'type','group'),'from',jsonb_build_object('id',42,'is_bot',false),
   'text','/start '||(select pairing::text from stand_private.telegram)))) where method='getUpdates';
 select stand_private.notify_tick();
 do $$begin assert (select chat is null from stand_private.telegram); end$$;
 update public.mock set response=jsonb_set(response,'{0,message,chat,type}','"private"') where method='getUpdates';
 select stand_private.notify_tick();select stand_private.notify_tick();select stand_private.notify_tick();
 do $$begin assert (select chat=42 and pairing is null from stand_private.telegram);
   assert (select count(*) from stand_private.alerts where sent is not null)=2;
   assert not exists(select from stand_private.alerts where body like '%@example.org%');
 end$$;
 set role anon;
 select public.stand_failure('test','12','1','{kcii,sanctions}');
 select public.stand_failure('test','12','1','{unknown}');
 reset role;
 update public.mock set response=null where method='sendMessage';
 select stand_private.notify_tick();
 do $$begin assert (select count(*) from stand_private.alerts where sent is null and attempts=1 and body like '%식약처%' and body like '%연구원%')=1;end$$;
 update public.mock set response='{"message_id":5}' where method='sendMessage';
 update stand_private.alerts set retry_at=now();
 select stand_private.notify_tick();
 do $$begin assert (select count(*) from stand_private.alerts where sent is not null)=3;end$$;
 select public.stand_telegram('pause');
 do $$begin assert (select chat is null from stand_private.telegram);end$$;
 `)
 console.log('Telegram owner, pairing, pending, deduplication, retries, failures and pause passed')
} catch(e){console.error(e.message,e.position,e.where);process.exitCode=1} finally{await db.close()}
