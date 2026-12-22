begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '72000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
  'vote-results-admin@example.com', '', now(), '{}', '{}', now(), now()
);
insert into public.app_admins(user_id) values ('72000000-0000-4000-8000-000000000001');
insert into public.players(id, name, seed, primary_position, is_active) values
  ('73000000-0000-4000-8000-000000000001', 'Alpha', 1, 'GK', true),
  ('73000000-0000-4000-8000-000000000002', 'Bravo', 1, 'CB', true),
  ('73000000-0000-4000-8000-000000000003', 'Charlie', 2, 'CM', true),
  ('73000000-0000-4000-8000-000000000004', 'Delta', 2, 'ST', true),
  ('73000000-0000-4000-8000-000000000005', 'Echo', 3, 'LB', true);

select is((select has_table_privilege('anon', 'public.vote_winners', 'SELECT')), false,
  'anonymous users cannot query winners table');
select is((select relrowsecurity from pg_class where oid = 'public.vote_winners'::regclass), true,
  'winners table uses RLS');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$select public.publish_vote_election('00000000-0000-4000-8000-000000000001'::uuid, false)$$,
  '42501', 'Admin access required.', 'authenticated non-admin cannot publish');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select set_config('test.e1', public.create_vote_election('Two-way tie', array[
  '73000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000002',
  '73000000-0000-4000-8000-000000000003'
]::uuid[], null)::text, true);
select set_config('test.r1', public.open_vote_election(current_setting('test.e1')::uuid)::text, true);
reset role;

insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.r1')::uuid, current_setting('test.e1')::uuid,
    '73000000-0000-4000-8000-000000000001'),
  (current_setting('test.r1')::uuid, current_setting('test.e1')::uuid,
    '73000000-0000-4000-8000-000000000002');
set local role authenticated;
select lives_ok(
  $$select public.close_vote_round(current_setting('test.e1')::uuid, 'Round complete')$$,
  'admin can close first round');
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 'two_way_tie',
  'admin sees a two-way decision without vote totals');
select is((select jsonb_array_length(item->'roundResults') from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 0,
  'admin cannot read tallies before publication');
select throws_ok(
  $$select public.publish_vote_election(current_setting('test.e1')::uuid, false)$$,
  '55000', 'Tied candidates require a runoff or joint result.',
  'tied candidates cannot be published as a single winner');
select throws_ok(
  $$select public.publish_vote_election(current_setting('test.e1')::uuid, null)$$,
  '55000', 'Tied candidates require a runoff or joint result.',
  'null cannot bypass the explicit joint decision');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), null,
  'viewer does not see the internal decision');
select is((select jsonb_array_length(item->'topCandidates') from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 0,
  'viewer cannot see leaders before publication');
select throws_ok(
  $$select public.start_vote_runoff(current_setting('test.e1')::uuid)$$,
  '42501', 'permission denied for function start_vote_runoff',
  'viewer cannot open runoff');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select set_config('test.r2', public.start_vote_runoff(current_setting('test.e1')::uuid)::text, true);
select is((select jsonb_array_length(item->'candidates')
  from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 2,
  'runoff includes only tied leaders');
select is((select (item->>'targetVotes')::integer
  from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 3,
  'runoff target excludes both leading candidates');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select set_config('test.token_a', public.claim_vote_identity(
  current_setting('test.e1')::uuid,
  '73000000-0000-4000-8000-000000000001'::uuid), true);
select throws_ok(
  $$select public.cast_vote(current_setting('test.e1')::uuid,
    current_setting('test.r2')::uuid, current_setting('test.token_a'),
    '73000000-0000-4000-8000-000000000002'::uuid)$$,
  '42501', 'Runoff candidates cannot vote.',
  'leader cannot vote in a runoff');
reset role;

insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.r2')::uuid, current_setting('test.e1')::uuid,
    '73000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.e1')::uuid, null);
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 'single_winner',
  'runoff can resolve a unique winner');
select lives_ok(
  $$select public.publish_vote_election(current_setting('test.e1')::uuid, false)$$,
  'admin publishes the unique winner');
select throws_ok(
  $$select public.reopen_vote_round(current_setting('test.e1')::uuid)$$,
  '55000', 'Only an unpublished closed election can be reopened.',
  'published election cannot reopen');
select is((select count(*) from jsonb_array_elements(public.get_vote_elections()) item,
  jsonb_array_elements(item->'events') event
  where item->>'id' = current_setting('test.e1')
    and event->>'action' in ('runoff', 'publish')),
  2::bigint, 'runoff and publication are audited');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select jsonb_array_length(item->'roundResults') from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 2,
  'viewer sees both round results after publication');
select is((select item->'winners'->0->>'name' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e1')), 'Alpha',
  'viewer sees the published winner');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select set_config('test.e2', public.create_vote_election('Three-way tie', array[
  '73000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000002',
  '73000000-0000-4000-8000-000000000003'
]::uuid[], null)::text, true);
select set_config('test.r3', public.open_vote_election(current_setting('test.e2')::uuid)::text, true);
reset role;
insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.r3')::uuid, current_setting('test.e2')::uuid,
    '73000000-0000-4000-8000-000000000001'),
  (current_setting('test.r3')::uuid, current_setting('test.e2')::uuid,
    '73000000-0000-4000-8000-000000000002'),
  (current_setting('test.r3')::uuid, current_setting('test.e2')::uuid,
    '73000000-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.e2')::uuid, null);
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e2')), 'runoff_required',
  'three leaders require a runoff');
select throws_ok(
  $$select public.publish_vote_election(current_setting('test.e2')::uuid, true)$$,
  '55000', 'Three or more tied candidates require a runoff.',
  'three-way tie cannot be published while voters remain');
select set_config('test.r4', public.start_vote_runoff(current_setting('test.e2')::uuid)::text, true);
reset role;
insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.r4')::uuid, current_setting('test.e2')::uuid,
    '73000000-0000-4000-8000-000000000001'),
  (current_setting('test.r4')::uuid, current_setting('test.e2')::uuid,
    '73000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.e2')::uuid, null);
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e2')), 'two_way_tie',
  'a repeated tie resolves to the two-way choice');
select set_config('test.r6', public.start_vote_runoff(current_setting('test.e2')::uuid)::text, true);
select is((select (item->>'roundNumber')::integer
  from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e2')), 3,
  'repeated tie opens a third round');
reset role;
insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.r6')::uuid, current_setting('test.e2')::uuid,
    '73000000-0000-4000-8000-000000000001');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.e2')::uuid, null);
select lives_ok(
  $$select public.publish_vote_election(current_setting('test.e2')::uuid, false)$$,
  'third round can resolve a unique winner');
select is((select jsonb_array_length(item->'roundResults')
  from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e2')), 3,
  'all three rounds remain in result history');

select set_config('test.e5', public.create_vote_election('Joint winners', array[
  '73000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000002'
]::uuid[], null)::text, true);
select set_config('test.r7', public.open_vote_election(current_setting('test.e5')::uuid)::text, true);
reset role;
insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.r7')::uuid, current_setting('test.e5')::uuid,
    '73000000-0000-4000-8000-000000000001'),
  (current_setting('test.r7')::uuid, current_setting('test.e5')::uuid,
    '73000000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.e5')::uuid, null);
select lives_ok(
  $$select public.publish_vote_election(current_setting('test.e5')::uuid, true)$$,
  'admin can publish two joint winners');
select is((select jsonb_array_length(item->'winners')
  from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e5')), 2,
  'joint winners are stored');

select set_config('test.e3', public.create_vote_election('No votes', array[
  '73000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000002'
]::uuid[], null)::text, true);
select public.open_vote_election(current_setting('test.e3')::uuid);
select public.close_vote_round(current_setting('test.e3')::uuid, null);
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e3')), 'no_votes',
  'empty round is not treated as a tie');
select throws_ok(
  $$select public.publish_vote_election(current_setting('test.e3')::uuid, true)$$,
  '55000', 'No ballots to publish.', 'empty round cannot publish');

select set_config('test.e4', public.create_vote_election('All candidates', array[
  '73000000-0000-4000-8000-000000000001',
  '73000000-0000-4000-8000-000000000002',
  '73000000-0000-4000-8000-000000000003',
  '73000000-0000-4000-8000-000000000004',
  '73000000-0000-4000-8000-000000000005'
]::uuid[], null)::text, true);
select set_config('test.r5', public.open_vote_election(current_setting('test.e4')::uuid)::text, true);
reset role;
insert into public.vote_ballots(round_id, election_id, candidate_player_id)
  select current_setting('test.r5')::uuid, current_setting('test.e4')::uuid, player_id
  from public.vote_round_candidates where round_id = current_setting('test.r5')::uuid;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"72000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.e4')::uuid, null);
select is((select item->>'decision' from jsonb_array_elements(public.get_vote_elections()) item
  where item->>'id' = current_setting('test.e4')), 'no_runoff_voters',
  'when everyone is tied, no runoff is possible');
select lives_ok(
  $$select public.publish_vote_election(current_setting('test.e4')::uuid, true)$$,
  'admin may explicitly publish joint winners when no one can vote');

select * from finish();
rollback;
