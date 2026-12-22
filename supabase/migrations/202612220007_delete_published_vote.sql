begin;

alter table private.vote_deletion_audit
  add column election_status text not null default 'cancelled'
  check (election_status in ('cancelled', 'published'));

alter function public.delete_cancelled_vote_election(uuid)
  rename to delete_vote_election;

create or replace function public.delete_vote_election(p_election_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_title text;
  v_status text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select title, status into v_title, v_status from public.vote_elections
  where id = p_election_id and status in ('cancelled', 'published') for update;
  if not found then
    raise exception 'Only a cancelled or published election can be deleted.' using errcode = '55000';
  end if;

  insert into private.vote_deletion_audit(election_id, election_title, election_status, actor_id)
  values (p_election_id, v_title, v_status, auth.uid());
  delete from public.vote_winners where election_id = p_election_id;
  delete from public.vote_rounds where election_id = p_election_id;
  delete from public.vote_elections where id = p_election_id;
  return true;
end;
$$;

revoke all on function public.delete_vote_election(uuid)
from public, anon, authenticated;
grant execute on function public.delete_vote_election(uuid)
to authenticated;

commit;
