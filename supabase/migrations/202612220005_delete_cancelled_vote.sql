begin;

-- Keep a minimal admin audit after the cancelled election and its ballots are removed.
create table private.vote_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null unique,
  election_title text not null,
  actor_id uuid not null references auth.users(id),
  deleted_at timestamptz not null default now()
);

alter table private.vote_deletion_audit enable row level security;
revoke all on private.vote_deletion_audit from public, anon, authenticated;

create or replace function public.delete_cancelled_vote_election(p_election_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_title text;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;

  select title into v_title from public.vote_elections
  where id = p_election_id and status = 'cancelled' for update;
  if not found then
    raise exception 'Only a cancelled election can be deleted.' using errcode = '55000';
  end if;

  insert into private.vote_deletion_audit(election_id, election_title, actor_id)
  values (p_election_id, v_title, auth.uid());
  delete from public.vote_elections where id = p_election_id;
  return true;
end;
$$;

revoke all on function public.delete_cancelled_vote_election(uuid)
from public, anon, authenticated;
grant execute on function public.delete_cancelled_vote_election(uuid)
to authenticated;

commit;
