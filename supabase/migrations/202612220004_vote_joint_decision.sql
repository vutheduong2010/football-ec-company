begin;

-- Require an explicit joint decision. A client can otherwise pass SQL NULL to
-- bypass a PL/pgSQL IF condition that checks `not p_joint`.
create or replace function public.publish_vote_election(
  p_election_id uuid, p_joint boolean default false
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_round_id uuid;
  v_leaders uuid[];
  v_voters integer;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  perform 1 from public.vote_elections
    where id = p_election_id and status = 'closed' for update;
  if not found then
    raise exception 'Only a closed election can be published.' using errcode = '55000';
  end if;
  select id into v_round_id from public.vote_rounds
    where election_id = p_election_id order by round_number desc limit 1;
  if not exists (select 1 from public.vote_ballots where round_id = v_round_id) then
    raise exception 'No ballots to publish.' using errcode = '55000';
  end if;
  v_leaders := private.vote_leaders(v_round_id);
  select count(*) into v_voters from public.vote_eligible_players
    where election_id = p_election_id and player_id <> all(v_leaders);
  if cardinality(v_leaders) = 1 and p_joint is true then
    raise exception 'A single winner cannot be joint.' using errcode = '22023';
  end if;
  if cardinality(v_leaders) > 1 and p_joint is distinct from true then
    raise exception 'Tied candidates require a runoff or joint result.' using errcode = '55000';
  end if;
  if cardinality(v_leaders) > 2 and v_voters > 0 then
    raise exception 'Three or more tied candidates require a runoff.' using errcode = '55000';
  end if;
  insert into public.vote_winners(election_id, player_id)
    select p_election_id, unnest(v_leaders);
  update public.vote_elections set status = 'published', published_at = now()
    where id = p_election_id;
  insert into public.vote_admin_events(election_id, actor_id, action, details)
    values (p_election_id, auth.uid(), 'publish',
      jsonb_build_object('joint', coalesce(p_joint, false), 'winner_count', cardinality(v_leaders)));
  return true;
end;
$$;

commit;
