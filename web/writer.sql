-- Only the digests of independent 256-bit secrets belong in this table.
begin;
create table stand_private.writers(
  purpose text primary key check(purpose in ('seed','daily')),
  digest text unique not null check(digest ~ '^[a-f0-9]{64}$')
);
alter table stand_private.writers enable row level security;
revoke all on stand_private.writers from public,anon,authenticated,service_role;

create function public.stand_sync(credential text, operation text, feeds jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare scope text; previous jsonb;
begin
  select purpose into scope from stand_private.writers
    where digest=encode(sha256(convert_to(credential,'UTF8')),'hex');
  if scope is null or (scope='seed' and operation<>'seed')
    or (scope='daily' and operation not in ('load','write')) or operation is null
    then raise insufficient_privilege; end if;
  if operation='load' then
    return (select jsonb_object_agg(kind,payload) from public.stand_feeds where kind in ('news','sanctions'));
  end if;
  if (jsonb_typeof(feeds->'news'->'items')='object' and feeds->'news'->'items'<>'{}'::jsonb
      and jsonb_typeof(feeds->'sanctions'->'records')='object' and feeds->'sanctions'->'records'<>'{}'::jsonb
      and jsonb_typeof(feeds->'sanctions'->'changes')='array') is not true
    then raise invalid_parameter_value; end if;
  if operation='seed' then
    if jsonb_typeof(feeds->'archive') is distinct from 'array' or feeds->'archive'='[]'::jsonb then
      raise invalid_parameter_value;
    end if;
    insert into public.stand_feeds(kind,payload) values
      ('news',feeds->'news'),('sanctions',feeds->'sanctions'),('archive',feeds->'archive');
    delete from stand_private.writers where purpose='seed';
    return 'true'::jsonb;
  end if;
  if feeds ? 'archive' then raise insufficient_privilege; end if;
  select payload into strict previous from public.stand_feeds where kind='sanctions' for update;
  if exists(select from jsonb_object_keys(previous->'records') as k(id)
            where not ((feeds->'sanctions'->'records') ? k.id))
     or exists(select from jsonb_array_elements(previous->'changes') with ordinality as e(item,n)
               where feeds->'sanctions'->'changes'->((n-1)::int) is distinct from item)
    then raise exception 'Existing notices and change events must be preserved'; end if;
  update public.stand_feeds set payload=feeds->kind,updated_at=now() where kind in ('news','sanctions');
  return 'true'::jsonb;
end $$;
revoke all on function public.stand_sync(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.stand_sync(text,text,jsonb) to anon;
commit;
