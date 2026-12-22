begin;

create table public.vote_winners (
  election_id uuid not null,
  player_id uuid not null,
  primary key (election_id, player_id),
  foreign key (election_id, player_id)
    references public.vote_election_candidates(election_id, player_id)
);

alter table public.vote_winners enable row level security;
revoke all on public.vote_winners from anon, authenticated;

-- The same leader calculation is used by the read API and both decision RPCs.
create or replace function private.vote_leaders(p_round_id uuid) returns uuid[]
language sql stable security definer set search_path = ''
as $$
  with tallies as (
    select rc.player_id, count(b.id) as votes
    from public.vote_round_candidates rc
    left join public.vote_ballots b
      on b.round_id = rc.round_id and b.candidate_player_id = rc.player_id
    where rc.round_id = p_round_id
    group by rc.player_id
  )
  select coalesce(array_agg(player_id order by player_id), '{}'::uuid[])
  from tallies where votes = (select max(votes) from tallies);
$$;
revoke all on function private.vote_leaders(uuid) from public, anon, authenticated;

create or replace function public.start_vote_runoff(p_election_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_previous public.vote_rounds%rowtype;
  v_leaders uuid[];
  v_voters integer;
  v_round_id uuid;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  perform 1 from public.vote_elections
    where id = p_election_id and status = 'closed' for update;
  if not found then
    raise exception 'Only a closed election can start a runoff.' using errcode = '55000';
  end if;
  select * into v_previous from public.vote_rounds
    where election_id = p_election_id order by round_number desc limit 1;
  if v_previous.id is null or v_previous.status <> 'closed' then
    raise exception 'No closed round.' using errcode = '55000';
  end if;
  if not exists (select 1 from public.vote_ballots where round_id = v_previous.id) then
    raise exception 'No ballots to resolve.' using errcode = '55000';
  end if;
  v_leaders := private.vote_leaders(v_previous.id);
  if cardinality(v_leaders) < 2 then
    raise exception 'There is already a single winner.' using errcode = '55000';
  end if;
  select count(*) into v_voters from public.vote_eligible_players
    where election_id = p_election_id and player_id <> all(v_leaders);
  if v_voters = 0 then
    raise exception 'No eligible runoff voters.' using errcode = '55000';
  end if;
  insert into public.vote_rounds(election_id, round_number, status, target_votes)
    values (p_election_id, v_previous.round_number + 1, 'open', v_voters)
    returning id into v_round_id;
  insert into public.vote_round_candidates(round_id, election_id, player_id)
    select v_round_id, p_election_id, unnest(v_leaders);
  update public.vote_elections set status = 'open', closed_at = null
    where id = p_election_id;
  insert into public.vote_admin_events(election_id, actor_id, action, details)
    values (p_election_id, auth.uid(), 'runoff',
      jsonb_build_object('round', v_previous.round_number + 1,
        'candidates', cardinality(v_leaders), 'eligible_voters', v_voters));
  return v_round_id;
end;
$$;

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
  if cardinality(v_leaders) = 1 and p_joint then
    raise exception 'A single winner cannot be joint.' using errcode = '22023';
  end if;
  if cardinality(v_leaders) > 1 and not p_joint then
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
      jsonb_build_object('joint', p_joint, 'winner_count', cardinality(v_leaders)));
  return true;
end;
$$;

revoke all on function public.start_vote_runoff(uuid),
  public.publish_vote_election(uuid, boolean) from public, anon, authenticated;
grant execute on function public.start_vote_runoff(uuid),
  public.publish_vote_election(uuid, boolean) to authenticated;

create or replace function public.get_vote_elections() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', e.id,
      'title', e.title,
      'status', e.status,
      'targetVotes', case when r.id is null then e.target_votes else r.target_votes end,
      'createdAt', e.created_at,
      'publishedAt', case when e.status = 'published' then e.published_at else null end,
      'roundId', r.id,
      'roundNumber', r.round_number,
      'roundStatus', r.status,
      'ballotCount', (select count(*) from public.vote_ballots b where b.round_id = r.id),
      'decision', case when (select public.is_admin()) and e.status = 'closed' then
        case
          when not exists (select 1 from public.vote_ballots b where b.round_id = r.id)
            then 'no_votes'
          when cardinality(private.vote_leaders(r.id)) = 1 then 'single_winner'
          when not exists (
            select 1 from public.vote_eligible_players v
            where v.election_id = e.id
              and v.player_id <> all(private.vote_leaders(r.id))
          ) then 'no_runoff_voters'
          when cardinality(private.vote_leaders(r.id)) = 2 then 'two_way_tie'
          else 'runoff_required'
        end else null end,
      'topCandidates', case when (select public.is_admin()) and e.status = 'closed'
        then to_jsonb(private.vote_leaders(r.id)) else '[]'::jsonb end,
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
          'playerId', v.player_id, 'name', v.player_name_snapshot,
          'claimed', v.claimed_at is not null
        ) order by v.player_name_snapshot)
        from public.vote_eligible_players v where v.election_id = e.id
      ), '[]'::jsonb),
      'winners', case when e.status = 'published' then coalesce((
        select jsonb_agg(jsonb_build_object('playerId', w.player_id, 'name', c.player_name_snapshot)
          order by c.player_name_snapshot)
        from public.vote_winners w
        join public.vote_election_candidates c
          on c.election_id = w.election_id and c.player_id = w.player_id
        where w.election_id = e.id
      ), '[]'::jsonb) else '[]'::jsonb end,
      'roundResults', case when e.status = 'published' then coalesce((
        select jsonb_agg(jsonb_build_object(
          'roundNumber', history.round_number,
          'closedAt', history.closed_at,
          'candidates', coalesce((
            select jsonb_agg(jsonb_build_object(
              'playerId', c.player_id,
              'name', c.player_name_snapshot,
              'votes', (select count(*) from public.vote_ballots b
                where b.round_id = history.id and b.candidate_player_id = c.player_id)
            ) order by (select count(*) from public.vote_ballots b
              where b.round_id = history.id and b.candidate_player_id = c.player_id) desc,
              c.player_name_snapshot)
            from public.vote_round_candidates rc
            join public.vote_election_candidates c
              on c.election_id = rc.election_id and c.player_id = rc.player_id
            where rc.round_id = history.id
          ), '[]'::jsonb)
        ) order by history.round_number)
        from public.vote_rounds history where history.election_id = e.id
      ), '[]'::jsonb) else '[]'::jsonb end,
      'events', case when (select public.is_admin()) then coalesce((
        select jsonb_agg(jsonb_build_object(
          'action', a.action, 'details', a.details, 'createdAt', a.created_at
        ) order by a.created_at desc)
        from public.vote_admin_events a where a.election_id = e.id
      ), '[]'::jsonb) else '[]'::jsonb end
    ) order by e.created_at desc), '[]'::jsonb)
  from public.vote_elections e
  left join lateral (
    select id, round_number, status, target_votes from public.vote_rounds
    where election_id = e.id order by round_number desc limit 1
  ) r on true
  where e.status in ('open', 'closed', 'published') or (select public.is_admin());
$$;

commit;
