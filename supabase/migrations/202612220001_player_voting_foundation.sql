begin;

create extension if not exists pgcrypto with schema extensions;

create table public.vote_elections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  status text not null default 'draft' check (status in ('draft', 'open', 'closed', 'published', 'cancelled')),
  target_votes integer,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  opened_at timestamptz,
  closed_at timestamptz,
  published_at timestamptz,
  check (target_votes is null or target_votes > 0)
);

create table public.vote_election_candidates (
  election_id uuid not null references public.vote_elections(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  player_name_snapshot text not null,
  primary key (election_id, player_id)
);

create table public.vote_eligible_players (
  election_id uuid not null references public.vote_elections(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete restrict,
  player_name_snapshot text not null,
  token_hash text unique,
  claimed_at timestamptz,
  primary key (election_id, player_id),
  check ((token_hash is null) = (claimed_at is null))
);

create table public.vote_rounds (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.vote_elections(id) on delete cascade,
  round_number integer not null check (round_number > 0),
  status text not null check (status in ('open', 'closed')),
  target_votes integer not null check (target_votes > 0),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (election_id, round_number),
  unique (id, election_id)
);

create table public.vote_round_candidates (
  round_id uuid not null references public.vote_rounds(id) on delete cascade,
  election_id uuid not null,
  player_id uuid not null,
  primary key (round_id, player_id),
  foreign key (round_id, election_id) references public.vote_rounds(id, election_id) on delete cascade,
  foreign key (election_id, player_id) references public.vote_election_candidates(election_id, player_id)
);

create table public.vote_consumptions (
  round_id uuid not null references public.vote_rounds(id) on delete cascade,
  election_id uuid not null,
  voter_player_id uuid not null,
  primary key (round_id, voter_player_id),
  foreign key (round_id, election_id) references public.vote_rounds(id, election_id) on delete cascade,
  foreign key (election_id, voter_player_id) references public.vote_eligible_players(election_id, player_id)
);

-- No voter column, timestamp, or shared identifier with vote_consumptions.
create table public.vote_ballots (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null,
  election_id uuid not null,
  candidate_player_id uuid not null,
  foreign key (round_id, election_id) references public.vote_rounds(id, election_id) on delete cascade,
  foreign key (round_id, candidate_player_id) references public.vote_round_candidates(round_id, player_id)
);

create table public.vote_admin_events (
  id uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.vote_elections(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('create', 'open', 'close', 'reopen', 'reset_claim', 'cancel', 'runoff', 'publish')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index vote_rounds_election_idx on public.vote_rounds(election_id, round_number desc);
create index vote_ballots_round_candidate_idx on public.vote_ballots(round_id, candidate_player_id);
create index vote_admin_events_election_idx on public.vote_admin_events(election_id, created_at);

alter table public.vote_elections enable row level security;
alter table public.vote_election_candidates enable row level security;
alter table public.vote_eligible_players enable row level security;
alter table public.vote_rounds enable row level security;
alter table public.vote_round_candidates enable row level security;
alter table public.vote_consumptions enable row level security;
alter table public.vote_ballots enable row level security;
alter table public.vote_admin_events enable row level security;

-- All reads and mutations go through narrow RPCs; raw ballots and tokens stay private.
revoke all on public.vote_elections, public.vote_election_candidates,
  public.vote_eligible_players, public.vote_rounds, public.vote_round_candidates,
  public.vote_consumptions, public.vote_ballots, public.vote_admin_events
from anon, authenticated;

create or replace function public.create_vote_election(
  p_title text,
  p_candidate_ids uuid[],
  p_target_votes integer default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_count integer;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120 then
    raise exception 'Invalid election title.' using errcode = '22023';
  end if;
  if p_target_votes is not null and p_target_votes < 1 then
    raise exception 'Invalid vote target.' using errcode = '22023';
  end if;
  select count(*) into v_count
  from public.players p
  where p.id = any(p_candidate_ids) and p.is_active;
  if p_candidate_ids is null or v_count < 2 or v_count <> cardinality(p_candidate_ids) then
    raise exception 'Select at least two distinct active candidates.' using errcode = '22023';
  end if;
  insert into public.vote_elections(title, target_votes, created_by)
  values (btrim(p_title), p_target_votes, auth.uid()) returning id into v_id;
  insert into public.vote_election_candidates(election_id, player_id, player_name_snapshot)
  select v_id, p.id, coalesce(nullif(btrim(p.nickname), ''), p.name)
  from public.players p where p.id = any(p_candidate_ids);
  insert into public.vote_admin_events(election_id, actor_id, action)
  values (v_id, auth.uid(), 'create');
  return v_id;
end;
$$;

create or replace function public.open_vote_election(p_election_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_election public.vote_elections%rowtype;
  v_round_id uuid;
  v_voter_count integer;
  v_target integer;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  select * into v_election from public.vote_elections where id = p_election_id for update;
  if not found or v_election.status <> 'draft' then
    raise exception 'Only a draft election may be opened.' using errcode = '55000';
  end if;
  -- Snapshot all active voters at opening; later changes to players do not affect this election.
  insert into public.vote_eligible_players(election_id, player_id, player_name_snapshot)
  select p_election_id, p.id, coalesce(nullif(btrim(p.nickname), ''), p.name)
  from public.players p where p.is_active;
  select count(*) into v_voter_count from public.vote_eligible_players where election_id = p_election_id;
  if v_voter_count < 2 then
    raise exception 'At least two active voters are required.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.vote_election_candidates c
    join public.players p on p.id = c.player_id
    where c.election_id = p_election_id and not p.is_active
  ) then
    raise exception 'An election candidate is no longer active.' using errcode = '22023';
  end if;
  v_target := coalesce(v_election.target_votes, v_voter_count);
  if v_target > v_voter_count then
    raise exception 'Vote target exceeds eligible voters.' using errcode = '22023';
  end if;
  insert into public.vote_rounds(election_id, round_number, status, target_votes)
  values (p_election_id, 1, 'open', v_target) returning id into v_round_id;
  insert into public.vote_round_candidates(round_id, election_id, player_id)
  select v_round_id, p_election_id, player_id
  from public.vote_election_candidates where election_id = p_election_id;
  update public.vote_elections set status = 'open', opened_at = now(), target_votes = v_target
  where id = p_election_id;
  insert into public.vote_admin_events(election_id, actor_id, action)
  values (p_election_id, auth.uid(), 'open');
  return v_round_id;
end;
$$;

create or replace function public.claim_vote_identity(p_election_id uuid, p_player_id uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_status text;
  v_token text;
begin
  select status into v_status from public.vote_elections where id = p_election_id for update;
  if v_status is distinct from 'open' then
    raise exception 'Election is not open.' using errcode = '55000';
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  update public.vote_eligible_players
  set token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex'), claimed_at = now()
  where election_id = p_election_id and player_id = p_player_id and token_hash is null;
  if not found then
    raise exception 'This identity is unavailable.' using errcode = '23505';
  end if;
  return v_token;
end;
$$;

create or replace function public.cast_vote(
  p_election_id uuid, p_round_id uuid, p_token text, p_candidate_player_id uuid
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_voter_id uuid;
  v_round public.vote_rounds%rowtype;
begin
  -- Serialize with close/reopen and competing submissions for this election.
  perform 1 from public.vote_elections where id = p_election_id and status = 'open' for update;
  if not found then
    raise exception 'Election is not open.' using errcode = '55000';
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid voting session.' using errcode = '42501';
  end if;
  select player_id into v_voter_id from public.vote_eligible_players
  where election_id = p_election_id
    and token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then
    raise exception 'Invalid voting session.' using errcode = '42501';
  end if;
  select * into v_round from public.vote_rounds
  where id = p_round_id and election_id = p_election_id and status = 'open';
  if not found then
    raise exception 'Voting round is not open.' using errcode = '55000';
  end if;
  if exists (
    select 1 from public.vote_round_candidates
    where round_id = p_round_id and player_id = v_voter_id
  ) and v_round.round_number > 1 then
    raise exception 'Runoff candidates cannot vote.' using errcode = '42501';
  end if;
  if v_voter_id = p_candidate_player_id then
    raise exception 'Self-voting is not allowed.' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.vote_round_candidates
    where round_id = p_round_id and player_id = p_candidate_player_id
  ) then
    raise exception 'Candidate is not in this round.' using errcode = '22023';
  end if;
  insert into public.vote_consumptions(round_id, election_id, voter_player_id)
  values (p_round_id, p_election_id, v_voter_id);
  insert into public.vote_ballots(round_id, election_id, candidate_player_id)
  values (p_round_id, p_election_id, p_candidate_player_id);
  return true;
end;
$$;

create or replace function public.close_vote_round(p_election_id uuid, p_reason text default null) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_round_id uuid;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  perform 1 from public.vote_elections where id = p_election_id and status = 'open' for update;
  if not found then
    raise exception 'Election is not open.' using errcode = '55000';
  end if;
  select id into v_round_id from public.vote_rounds
  where election_id = p_election_id and status = 'open'
  order by round_number desc limit 1;
  if v_round_id is null then
    raise exception 'No open round.' using errcode = '55000';
  end if;
  update public.vote_rounds set status = 'closed', closed_at = now() where id = v_round_id;
  update public.vote_elections set status = 'closed', closed_at = now() where id = p_election_id;
  insert into public.vote_admin_events(election_id, actor_id, action, details)
  values (p_election_id, auth.uid(), 'close', jsonb_build_object('reason', left(coalesce(p_reason, ''), 500)));
  return true;
end;
$$;

create or replace function public.reopen_vote_round(p_election_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_round_id uuid;
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  perform 1 from public.vote_elections where id = p_election_id and status = 'closed' for update;
  if not found then
    raise exception 'Only an unpublished closed election can be reopened.' using errcode = '55000';
  end if;
  select id into v_round_id from public.vote_rounds
  where election_id = p_election_id order by round_number desc limit 1;
  if exists (select 1 from public.vote_rounds where election_id = p_election_id and status = 'open') then
    raise exception 'A later round is already open.' using errcode = '55000';
  end if;
  update public.vote_rounds set status = 'open', closed_at = null where id = v_round_id;
  update public.vote_elections set status = 'open', closed_at = null where id = p_election_id;
  insert into public.vote_admin_events(election_id, actor_id, action)
  values (p_election_id, auth.uid(), 'reopen');
  return true;
end;
$$;

create or replace function public.reset_vote_claim(p_election_id uuid, p_player_id uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  perform 1 from public.vote_elections where id = p_election_id and status in ('open', 'closed') for update;
  if not found then
    raise exception 'Election cannot be changed.' using errcode = '55000';
  end if;
  update public.vote_eligible_players set token_hash = null, claimed_at = null
  where election_id = p_election_id and player_id = p_player_id and token_hash is not null;
  if not found then
    raise exception 'Identity has not been claimed.' using errcode = '22023';
  end if;
  insert into public.vote_admin_events(election_id, actor_id, action, details)
  values (p_election_id, auth.uid(), 'reset_claim', jsonb_build_object('player_id', p_player_id));
  return true;
end;
$$;

create or replace function public.cancel_vote_election(p_election_id uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not (select public.is_admin()) then
    raise exception 'Admin access required.' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 500 then
    raise exception 'Cancellation reason is required.' using errcode = '22023';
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
  values (p_election_id, auth.uid(), 'cancel', jsonb_build_object('reason', btrim(p_reason)));
  return true;
end;
$$;

revoke all on function public.create_vote_election(text, uuid[], integer),
  public.open_vote_election(uuid), public.claim_vote_identity(uuid, uuid),
  public.cast_vote(uuid, uuid, text, uuid), public.close_vote_round(uuid, text),
  public.reopen_vote_round(uuid), public.reset_vote_claim(uuid, uuid),
  public.cancel_vote_election(uuid, text)
from public, anon, authenticated;
grant execute on function public.create_vote_election(text, uuid[], integer),
  public.open_vote_election(uuid), public.close_vote_round(uuid, text),
  public.reopen_vote_round(uuid), public.reset_vote_claim(uuid, uuid),
  public.cancel_vote_election(uuid, text)
to authenticated;
grant execute on function public.claim_vote_identity(uuid, uuid),
  public.cast_vote(uuid, uuid, text, uuid)
to anon, authenticated;

commit;
