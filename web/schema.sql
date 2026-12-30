-- Install once in a dedicated Supabase project. Never grant a browser a writer key.
begin;
create schema stand_private;
revoke all on schema stand_private from public, anon, authenticated;
create table stand_private.members(
  uid uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  grade text not null check(grade in ('admin','operator','monitor','blocked'))
);
create table stand_private.decisions(
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid, subject uuid not null, old_grade text not null, new_grade text not null
);
alter table stand_private.members enable row level security;
alter table stand_private.decisions enable row level security;
revoke all on all tables in schema stand_private from public,anon,authenticated;

-- A newly verified account has no grant. An email change requires reapproval.
create function public.stand_role() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.grade from stand_private.members m
    join auth.users u on u.id=m.uid and u.email=m.email
    where m.uid=auth.uid() and u.email_confirmed_at is not null), 'pending')
$$;
create function public.stand_members()
returns table(uid uuid, email text, grade text, joined timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.stand_role() <> 'admin' then raise insufficient_privilege; end if;
  return query select u.id,u.email::text,coalesce(m.grade,'pending'),u.created_at
    from auth.users u left join stand_private.members m on m.uid=u.id and u.email=m.email
    where u.email_confirmed_at is not null and u.email is not null
    order by (m.grade is null) desc,u.created_at desc;
end $$;
create function public.stand_decide(target_id uuid, expected_email text, expected_grade text, new_grade text)
returns void language plpgsql security definer set search_path = '' as $$
declare current_grade text; verified text;
begin
  if public.stand_role() <> 'admin' or auth.uid()=target_id then raise insufficient_privilege; end if;
  if new_grade is null or new_grade not in ('admin','operator','monitor','blocked') then
    raise invalid_parameter_value;
  end if;
  -- Serialize cross-admin changes. Check authority again after taking the lock.
  lock table stand_private.members in share row exclusive mode;
  if public.stand_role() <> 'admin' then raise insufficient_privilege; end if;
  select u.email,coalesce(m.grade,'pending') into verified,current_grade
    from auth.users u left join stand_private.members m on m.uid=u.id and m.email=u.email
    where u.id=target_id and u.email_confirmed_at is not null for share of u;
  if verified is null or verified is distinct from expected_email or current_grade is distinct from expected_grade then
    raise exception 'Reload the approval list';
  end if;
  if current_grade=new_grade then return; end if;
  insert into stand_private.members values(target_id,verified,new_grade)
    on conflict(uid) do update set grade=excluded.grade,email=excluded.email;
  insert into stand_private.decisions(actor,subject,old_grade,new_grade)
    values(auth.uid(),target_id,current_grade,new_grade);
end $$;
revoke all on function public.stand_role(), public.stand_members(), public.stand_decide(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.stand_role(), public.stand_members(), public.stand_decide(uuid,text,text,text) to authenticated;

-- Only project owners, via the SQL editor, can initialize the first administrator.
create function stand_private.bootstrap(confirmed_email text) returns void
language plpgsql set search_path = '' as $$
declare first_id uuid;
begin
  lock table stand_private.members in share row exclusive mode;
  if exists(select from stand_private.members where grade='admin') then raise exception 'Administrator already exists'; end if;
  select id into strict first_id from auth.users where email=confirmed_email and email_confirmed_at is not null;
  insert into stand_private.members values(first_id,confirmed_email,'admin');
  insert into stand_private.decisions(subject,old_grade,new_grade) values(first_id,'pending','admin');
end $$;
revoke all on function stand_private.bootstrap(text) from public,anon,authenticated;

create table public.stand_feeds(
  kind text primary key check(kind in ('news','sanctions','archive')),
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  check((kind='news' and jsonb_typeof(payload)='object'
      and not (payload ?| array['sanctions','archive','records','changes','preferences','watchlist']))
    or (kind='sanctions' and jsonb_typeof(payload)='object')
    or (kind='archive' and jsonb_typeof(payload)='array'))
);
alter table public.stand_feeds enable row level security;
revoke all on public.stand_feeds from public, anon, authenticated, service_role;
grant select on public.stand_feeds to authenticated;
grant select, insert, update on public.stand_feeds to service_role;
create policy stand_read on public.stand_feeds for select to authenticated using (
  (select public.stand_role()) in ('operator','admin')
  or (kind='news' and (select public.stand_role())='monitor')
);
commit;
