-- Existing installations only. Safe to rerun. Keeps user IDs and approval history.
begin;
set local lock_timeout = '10s';
lock table stand_private.members in share row exclusive mode;
with changed as (
  update stand_private.members set grade='monitor' where grade='operator'
  returning uid
)
insert into stand_private.decisions(actor,subject,old_grade,new_grade)
  select null,uid,'operator','monitor' from changed;
alter table stand_private.members drop constraint if exists members_grade_check;
alter table stand_private.members add constraint members_grade_check
  check (grade in ('admin','monitor','blocked'));

create or replace function public.stand_decide(target_id uuid, expected_email text, expected_grade text, new_grade text)
returns void language plpgsql security definer set search_path = '' as $$
declare current_grade text; verified text;
begin
  if public.stand_role() <> 'admin' or auth.uid()=target_id then raise insufficient_privilege; end if;
  if new_grade is null or new_grade not in ('admin','monitor','blocked') then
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

revoke all on function public.stand_decide(uuid,text,text,text) from public, anon;
grant execute on function public.stand_decide(uuid,text,text,text) to authenticated;
alter policy stand_read on public.stand_feeds to authenticated using (
  (select public.stand_role()) in ('monitor','admin')
);
commit;

select grade,count(*) as accounts from stand_private.members group by grade order by grade;
select kind,case when kind='archive' then jsonb_array_length(payload) end as excel_records
from public.stand_feeds order by kind;
