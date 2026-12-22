begin;

-- Return only public election metadata and aggregate participation. No raw ballot,
-- token hash, candidate tally, or voter-to-candidate mapping is exposed here.
create or replace function public.get_vote_elections() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'title', e.title,
      'status', e.status,
      'targetVotes', e.target_votes,
      'createdAt', e.created_at,
      'roundId', r.id,
      'roundNumber', r.round_number,
      'roundStatus', r.status,
      'ballotCount', (select count(*) from public.vote_ballots b where b.round_id = r.id),
      'candidates', coalesce((
        select jsonb_agg(jsonb_build_object('playerId', c.player_id, 'name', c.player_name_snapshot)
          order by c.player_name_snapshot)
        from public.vote_election_candidates c
        where c.election_id = e.id
          and (r.id is null or exists (
            select 1 from public.vote_round_candidates rc
            where rc.round_id = r.id and rc.player_id = c.player_id
          ))
      ), '[]'::jsonb),
      'voters', coalesce((
        select jsonb_agg(jsonb_build_object(
          'playerId', v.player_id,
          'name', v.player_name_snapshot,
          'claimed', v.claimed_at is not null
        ) order by v.player_name_snapshot)
        from public.vote_eligible_players v where v.election_id = e.id
      ), '[]'::jsonb),
      'events', case when (select public.is_admin()) then coalesce((
        select jsonb_agg(jsonb_build_object(
          'action', a.action, 'details', a.details, 'createdAt', a.created_at
        ) order by a.created_at desc)
        from public.vote_admin_events a where a.election_id = e.id
      ), '[]'::jsonb) else '[]'::jsonb end
    ) order by e.created_at desc), '[]'::jsonb)
  from public.vote_elections e
  left join lateral (
    select id, round_number, status from public.vote_rounds
    where election_id = e.id order by round_number desc limit 1
  ) r on true
  where e.status in ('open', 'closed', 'published') or (select public.is_admin());
$$;

-- A bearer token only reveals its own identity and whether its vote is consumed.
create or replace function public.get_vote_session(p_election_id uuid, p_token text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_player_id uuid;
  v_round_id uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select player_id into v_player_id from public.vote_eligible_players
  where election_id = p_election_id
    and token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if v_player_id is null then return null; end if;
  select id into v_round_id from public.vote_rounds
  where election_id = p_election_id order by round_number desc limit 1;
  return jsonb_build_object(
    'playerId', v_player_id,
    'roundId', v_round_id,
    'hasVoted', exists (
      select 1 from public.vote_consumptions
      where round_id = v_round_id and voter_player_id = v_player_id
    )
  );
end;
$$;

revoke all on function public.get_vote_elections(), public.get_vote_session(uuid, text)
from public, anon, authenticated;
grant execute on function public.get_vote_elections(), public.get_vote_session(uuid, text)
to anon, authenticated;

commit;
