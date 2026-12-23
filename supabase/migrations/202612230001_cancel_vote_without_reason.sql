begin;

-- Preserve the old two-argument RPC for existing clients while allowing the
-- admin interface to cancel with a confirmation alone.
create or replace function public.cancel_vote_election(
  p_election_id uuid, p_reason text default null
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  perform 1 from public.vote_elections
  where id = p_election_id and status in ('draft', 'open', 'closed') for update;
  if not found then
    raise exception 'Election cannot be cancelled.' using errcode = '55000';
  end if;
  update public.vote_rounds set status = 'closed', closed_at = coalesce(closed_at, now())
  where election_id = p_election_id and status = 'open';
  update public.vote_elections set status = 'cancelled', closed_at = now()
  where id = p_election_id;
  insert into public.vote_admin_events(election_id, actor_id, action, details)
  values (p_election_id, auth.uid(), 'cancel',
    case when v_reason is null then '{}'::jsonb
         else jsonb_build_object('reason', v_reason) end);
  return true;
end;
$$;

notify pgrst, 'reload schema';

commit;
