-- Run after schema.sql, writer.sql and alerts.sql. All collection RPCs are server-only.
begin;
create extension if not exists pg_net with schema extensions;

create table if not exists stand_private.seoul_config(
 singleton boolean primary key default true check(singleton),
 origin text not null check (origin ~ '^https://[a-z0-9]{20}\.supabase\.co$'),
 anon_jwt text not null, enabled boolean not null default false
);
create table if not exists stand_private.seoul_runs(
 id uuid primary key default gen_random_uuid(), started timestamptz not null default now(),
 day_kst date not null, attempt int not null, request_id bigint,
 claimed timestamptz, finished timestamptz, status text not null default 'queued',
 result jsonb, base_versions jsonb, unique(day_kst,attempt)
);
alter table stand_private.seoul_config enable row level security;
alter table stand_private.seoul_runs enable row level security;
revoke all on stand_private.seoul_config,stand_private.seoul_runs from public,anon,authenticated,service_role;

-- Bootstrap only from built-in function environment. Never copy the service key into SQL or pg_net.
create or replace function public.stand_seoul_configure(origin_url text,public_jwt text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if public_jwt not like 'eyJ%.%.%' then raise invalid_parameter_value; end if;
 insert into stand_private.seoul_config(origin,anon_jwt) values (origin_url,public_jwt)
 on conflict(singleton) do update set anon_jwt=excluded.anon_jwt
 where stand_private.seoul_config.origin=excluded.origin;
 return found;
end $$;

create or replace function stand_private.seoul_alert(rid uuid, reason text)
returns void language sql set search_path='' as $$
 insert into stand_private.alerts(event,body)
 values('run/seoul/'||rid,'화장품 뉴스 스탠드 · 수집 실패'||chr(10)||reason||chr(10)||
 to_char(now() at time zone 'Asia/Seoul','YYYY-MM-DD HH24:MI')||' (한국 시간) · Supabase 서울')
 on conflict do nothing
$$;

-- A minute tick covers missed launches and detects a worker crash or a failed invocation.
create or replace function stand_private.seoul_tick()
returns void language plpgsql set search_path='' as $$
declare cfg stand_private.seoul_config; t timestamp:=now() at time zone 'Asia/Seoul';
 r stand_private.seoul_runs; rid uuid; req bigint; a int;
begin
 if not pg_try_advisory_xact_lock(47648240) then return; end if;
 select * into cfg from stand_private.seoul_config where enabled;
 if not found then return; end if;
 for rid in update stand_private.seoul_runs set finished=now(), status='timeout'
  where finished is null and started<now()-interval '4 minutes' returning id loop
  perform stand_private.seoul_alert(rid,'수집 함수 응답 지연 또는 호출 실패');
 end loop;
 if t::time<time '06:10' or exists(select 1 from stand_private.seoul_runs where finished is null) then return; end if;
 select * into r from stand_private.seoul_runs where day_kst=t::date order by attempt desc limit 1;
 if found and (r.status='ok' or r.attempt>=2 or t::time<time '07:25'
     or now()-r.started<interval '60 minutes') then return; end if;
 a:=coalesce(r.attempt,0)+1;
 insert into stand_private.seoul_runs(day_kst,attempt) values(t::date,a) returning id into rid;
 begin
  select net.http_post(url:=cfg.origin||'/functions/v1/newsstand-seoul',
   headers:=jsonb_build_object('Content-Type','application/json','x-region','ap-northeast-2',
    'Authorization','Bearer '||cfg.anon_jwt,'apikey',cfg.anon_jwt),
   body:=jsonb_build_object('run',rid),timeout_milliseconds:=145000) into strict req;
  update stand_private.seoul_runs set request_id=req where id=rid;
 exception when others then
  update stand_private.seoul_runs set finished=now(),status='dispatch-error' where id=rid;
  perform stand_private.seoul_alert(rid,'예약 호출 실패');
 end;
end $$;

create or replace function public.stand_seoul_claim(rid uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a int; snapshot jsonb; versions jsonb;
begin
 select jsonb_object_agg(kind,payload),jsonb_object_agg(kind,updated_at)
 into snapshot,versions from public.stand_feeds where kind in ('news','sanctions');
 update stand_private.seoul_runs set claimed=now(),status='running',base_versions=versions
 where id=rid and status='queued' and started>now()-interval '3 minutes'
 and exists(select 1 from stand_private.seoul_config where enabled)
 returning attempt into a;
 if not found then return null; end if;
 return jsonb_build_object('feeds',snapshot,'retry',a>1);
end $$;

-- Only a fixed listing may use the database HTTP extension if the Edge TLS stack is incompatible.
create or replace function public.stand_seoul_beauty(rid uuid)
returns text language plpgsql security definer set search_path='' as $$
declare html text;
begin
 if not exists(select from stand_private.seoul_runs where id=rid and status='running') then raise insufficient_privilege; end if;
 select content into html from extensions.http(('GET','https://www.beautynury.com/news/lists/cat/10',
  array[extensions.http_header('User-Agent','CosmeticsNewsstand/1.0 (personal news reader)')],null,null)::extensions.http_request)
 where status=200 and octet_length(content)<5000000;
 return html;
end $$;

create or replace function public.stand_seoul_finish(rid uuid,feeds jsonb,region text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r stand_private.seoul_runs; versions jsonb; prev jsonb; older jsonb;
 n jsonb:=feeds->'news'; s jsonb:=feeds->'sanctions'; bad text; summary jsonb; pending int;
begin
 select * into strict r from stand_private.seoul_runs where id=rid for update;
 if r.status<>'running' or region is distinct from 'ap-northeast-2'
   or not exists(select from stand_private.seoul_config where enabled) then raise insufficient_privilege; end if;
 perform 1 from public.stand_feeds where kind in ('news','sanctions') order by kind for update;
 select jsonb_object_agg(kind,updated_at) into versions from public.stand_feeds where kind in ('news','sanctions');
 if versions is distinct from r.base_versions then raise exception 'Feed changed'; end if;
 select payload into strict prev from public.stand_feeds where kind='sanctions';
 select payload into strict older from public.stand_feeds where kind='news';
 if (jsonb_typeof(n->'items')='object' and n->'items'<>'{}'::jsonb and jsonb_typeof(s->'records')='object'
   and s->'records'<>'{}'::jsonb and jsonb_typeof(s->'changes')='array'
   and (n->'status') ?& array['beautynury','cosinkorea','cosmorning','geniepark','kcia','kcii','mfds']
   and (s->>'count')::int=(select count(*) from jsonb_each(s->'records') where not (value?'missing'))) is not true
 then raise exception 'Invalid snapshot'; end if;
 if exists(select from jsonb_each(prev->'records') p where not (s->'records'?p.key)
     or (s->'records'->p.key->'first') is distinct from p.value->'first'
     or not (coalesce(s->'records'->p.key->'details','[]') @> coalesce(p.value->'details','[]')))
 or exists(select from jsonb_array_elements(prev->'changes') with ordinality as e(item,i)
   where s->'changes'->((i-1)::int) is distinct from item)
 or exists(select from jsonb_object_keys(older->'items') k where not (n->'items'?k))
 or exists(select from jsonb_object_keys(older->'editions') k where not (n->'editions'?k))
 then raise exception 'History regression'; end if;
 select string_agg(label,', ' order by code) into bad from (values
 ('kcii','대한화장품산업연구원'),('kcia','대한화장품협회'),('mfds','식약처 공지'),
 ('beautynury','뷰티누리'),('cosinkorea','코스인코리아닷컴'),('geniepark','주간코스메틱'),
 ('cosmorning','코스모닝'),('sanctions','식약처 행정처분')) a(code,label)
 cross join lateral (select case when code='sanctions' then s else n->'status'->code end as v) z
 where v->>'error' is distinct from '' or left(v->>'last',10) is distinct from r.day_kst::text;
 select count(*) into pending from jsonb_each(s->'records') where not(value?'missing')
   and value->'details'->-1->>'revision' is distinct from value->>'revision';
 if pending>0 then bad:=concat_ws(', ',bad,'행정처분 상세 미수집 '||pending||'건'); end if;
 summary:=jsonb_build_object('region',region,'news',n->'status','count',s->'count','sanctions_error',s->'error',
  'pending',pending,'changes',jsonb_array_length(s->'changes')-jsonb_array_length(prev->'changes'),'failed',bad);
 update public.stand_feeds set payload=feeds->kind,updated_at=now() where kind in ('news','sanctions') and payload is distinct from feeds->kind;
 update stand_private.seoul_runs set result=summary,finished=now(),status=case when bad is null then 'ok' else 'partial' end where id=rid;
 if bad is not null then perform stand_private.seoul_alert(rid,bad); end if;
 return summary;
end $$;

revoke all on function stand_private.seoul_tick(),stand_private.seoul_alert(uuid,text),
 public.stand_seoul_configure(text,text),public.stand_seoul_claim(uuid),public.stand_seoul_finish(uuid,jsonb,text),
 public.stand_seoul_beauty(uuid) from public,anon,authenticated,service_role;
grant execute on function public.stand_seoul_configure(text,text),public.stand_seoul_claim(uuid),
 public.stand_seoul_finish(uuid,jsonb,text),public.stand_seoul_beauty(uuid) to service_role;
select cron.schedule('newsstand-seoul','* * * * *','select stand_private.seoul_tick()');
notify pgrst,'reload schema';
commit;
