-- Install after schema.sql and writer.sql as the project owner.
begin;
create extension if not exists http with schema extensions;
create extension if not exists pg_cron;
create extension if not exists supabase_vault with schema vault;

create table stand_private.telegram(
  owner_id uuid primary key references auth.users(id) on delete cascade,
  secret_id uuid not null, username text not null,
  pairing uuid, expires timestamptz, chat bigint check(chat>0),
  last_sent timestamptz, last_error text,
  check ((pairing is null) or chat is null)
);
create table stand_private.alerts(
  event text primary key, body text not null,
  created timestamptz not null default now(), sent timestamptz,
  retry_at timestamptz not null default now(), attempts int not null default 0
);
alter table stand_private.telegram enable row level security;
alter table stand_private.alerts enable row level security;
revoke all on stand_private.telegram,stand_private.alerts from public,anon,authenticated,service_role;

-- Only the original administrator while still approved can pair a private chat.
create function stand_private.is_owner(who uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select from stand_private.decisions d
   join stand_private.members m on m.uid=d.subject
   join auth.users u on u.id=m.uid and u.email=m.email
   where d.actor is null and d.new_grade='admin' and d.subject=who
     and m.grade='admin' and u.email_confirmed_at is not null)
$$;

-- Keep the bot URL out of browser requests, scheduler commands and SQL error messages.
create function stand_private.bot(t text, method text, args jsonb) returns jsonb
language plpgsql set search_path=pg_catalog,extensions,pg_temp as $$
declare response jsonb;
begin
 if t is null or t !~ '^[0-9]{5,15}:[a-zA-Z0-9_-]{30,64}$' or
    method not in ('getMe','getWebhookInfo','getUpdates','sendMessage') then return null; end if;
 select content::jsonb into response from extensions.http_post(
   ('https://api.telegram.org/bot'||t||'/'||method)::varchar,args::text::varchar,'application/json'::varchar
 ) where status=200;
 if response->>'ok'='true' then return response->'result'; end if;
 return null;
exception when others then return null;
end $$;

create function public.stand_telegram(action text default 'status', bot_token text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid:=auth.uid(); cfg stand_private.telegram; bot_name text; new_code uuid;
begin
 if not stand_private.is_owner(who) then raise insufficient_privilege; end if;
 if action is null or action not in ('status','connect','pause','resume') then raise invalid_parameter_value; end if;
 if action<>'status' then lock table stand_private.telegram in share row exclusive mode; end if;
 select * into cfg from stand_private.telegram where owner_id=who;
 if action='pause' then
   update stand_private.telegram set chat=null,pairing=null,expires=null,last_error=null where owner_id=who;
 elsif action in ('connect','resume') then
   if cfg.chat is not null then raise exception 'Pause notifications first'; end if;
   if action='connect' then
     bot_name:=stand_private.bot(bot_token,'getMe','{}')->>'username';
     if bot_name is null or bot_name !~ '^[A-Za-z0-9_]{5,32}$' then return '{"error":"token"}'; end if;
     if stand_private.bot(bot_token,'getWebhookInfo','{}')->>'url' is distinct from '' then
       return '{"error":"webhook"}';
     end if;
     if cfg.secret_id is null then
       cfg.secret_id:=vault.create_secret(bot_token);
     else
       perform vault.update_secret(cfg.secret_id,bot_token);
     end if;
   else
     if cfg.secret_id is null then raise invalid_parameter_value; end if;
     bot_name:=cfg.username;
   end if;
   new_code:=gen_random_uuid();
   insert into stand_private.telegram(owner_id,secret_id,username,pairing,expires)
   values(who,cfg.secret_id,bot_name,new_code,now()+interval '10 minutes')
   on conflict(owner_id) do update set username=excluded.username,pairing=excluded.pairing,
     expires=excluded.expires,last_error=null;
 end if;
 select * into cfg from stand_private.telegram where owner_id=who;
 return jsonb_build_object('configured',cfg.secret_id is not null,'connected',cfg.chat is not null,
   'username',cfg.username,'error',cfg.last_error,'last_sent',cfg.last_sent,
   'pairing',case when cfg.expires>now() then cfg.pairing end);
end $$;

-- Only the daily collector can report a failure. Never accept a message or URL from a runner.
create function public.stand_failure(credential text, run_id text, attempt text, sources text[])
returns void language plpgsql security definer set search_path='' as $$
declare names text;
begin
 if not exists(select from stand_private.writers where purpose='daily' and
   digest=encode(sha256(convert_to(credential,'UTF8')),'hex')) then raise insufficient_privilege; end if;
 if run_id is null or run_id !~ '^[0-9]{1,20}$' or attempt is null or attempt !~ '^[0-9]{1,6}$'
   then raise invalid_parameter_value; end if;
 select string_agg(label,', ' order by code) into names from (values
   ('sanctions','식약처 행정처분'),('kcii','대한화장품산업연구원'),('mfds','식약처 공지'),('kcia','대한화장품협회'),
   ('beautynury','뷰티누리'),('cosinkorea','코스인코리아닷컴'),('geniepark','주간코스메틱'),('cosmorning','코스모닝')
 ) as s(code,label) where code=any(sources);
 insert into stand_private.alerts(event,body) values('run/'||run_id||'/'||attempt,
   '화장품 뉴스 스탠드 · 수집 실패'||chr(10)||coalesce(names,'실행 환경 또는 데이터 연결을 확인하세요.')||
   chr(10)||to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI')||' (한국 시간)'||
   chr(10)||'https://github.com/marcellojung/cosmetics-newsstand/actions/runs/'||run_id||'/attempts/'||attempt)
 on conflict do nothing;
end $$;

-- Poll outside the auth transaction. Never let Telegram availability affect login.
create function stand_private.notify_tick() returns void
language plpgsql set search_path='' as $$
declare cfg stand_private.telegram; token text; dest bigint; msg stand_private.alerts; delivered jsonb;
begin
 if not pg_try_advisory_xact_lock(46628190) then return; end if;
 select * into cfg from stand_private.telegram where stand_private.is_owner(owner_id)
  and (chat is not null or expires>now()) for update;
 if not found then return; end if;
 select decrypted_secret into token from vault.decrypted_secrets where id=cfg.secret_id;
 if cfg.chat is null then
   select (u#>>'{message,chat,id}')::bigint into dest
   from jsonb_array_elements(stand_private.bot(token,'getUpdates','{"timeout":0,"limit":100}')) as updates(u)
   where u#>>'{message,chat,type}'='private' and u#>>'{message,from,is_bot}'='false'
     and u#>>'{message,from,id}'=u#>>'{message,chat,id}'
     and u#>>'{message,text}'='/start '||cfg.pairing::text limit 1;
   if dest is null then return; end if;
   update stand_private.telegram set chat=dest,pairing=null,expires=null where owner_id=cfg.owner_id;
   cfg.chat:=dest;
   insert into stand_private.alerts(event,body) values('linked/'||gen_random_uuid(),
     '화장품 뉴스 스탠드 알림이 연결됐습니다. 가입 신청과 수집 실패를 이 채팅으로 알려드립니다.');
 end if;
 insert into stand_private.alerts(event,body)
 select 'signup/'||u.id||'/'||md5(u.email),
   '화장품 뉴스 스탠드 · 새 가입 신청'||chr(10)||'관리자 화면에서 이메일을 확인하고 등급을 선택하세요.'||
   chr(10)||'https://marcellojung.github.io/cosmetics-newsstand/#approvals'
 from auth.users u where u.email_confirmed_at is not null and u.email is not null
 and not exists(select from stand_private.members m where m.uid=u.id and m.email=u.email)
 on conflict do nothing;
 select * into msg from stand_private.alerts a where sent is null and retry_at<=now()
   and (a.event not like 'run/%' or a.created>now()-interval '24 hours')
   and (a.event not like 'signup/%' or exists(select from auth.users u where u.email_confirmed_at is not null
     and a.event='signup/'||u.id||'/'||md5(u.email)
     and not exists(select from stand_private.members m where m.uid=u.id and m.email=u.email)))
 order by (event like 'linked/%') desc,created,event limit 1 for update;
 if not found then return; end if;
 delivered:=stand_private.bot(token,'sendMessage',jsonb_build_object('chat_id',cfg.chat,'text',msg.body,
   'link_preview_options',jsonb_build_object('is_disabled',true)));
 if delivered->>'message_id' is not null then
   update stand_private.alerts set sent=now() where event=msg.event;
   update stand_private.telegram set last_sent=now(),last_error=null where owner_id=cfg.owner_id;
 else
   update stand_private.alerts set attempts=attempts+1,
     retry_at=now()+make_interval(mins=>least(60,1<<least(attempts,6))) where event=msg.event;
   update stand_private.telegram set last_error='delivery' where owner_id=cfg.owner_id;
 end if;
end $$;
revoke all on function stand_private.is_owner(uuid), stand_private.bot(text,text,jsonb),
  stand_private.notify_tick(),public.stand_telegram(text,text),public.stand_failure(text,text,text,text[])
  from public,anon,authenticated,service_role;
grant execute on function public.stand_telegram(text,text) to authenticated;
grant execute on function public.stand_failure(text,text,text,text[]) to anon;
select cron.schedule('newsstand-alerts','* * * * *','select stand_private.notify_tick()');
commit;
