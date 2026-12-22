begin;

create extension if not exists pgtap with schema extensions;
select plan(31);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '70000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
  'vote-admin@example.com', '', now(), '{}', '{}', now(), now()
);
insert into public.app_admins(user_id) values ('70000000-0000-4000-8000-000000000001');
insert into public.players(id, name, seed, primary_position, is_active) values
  ('71000000-0000-4000-8000-000000000001', 'Voter A', 1, 'GK', true),
  ('71000000-0000-4000-8000-000000000002', 'Voter B', 2, 'CM', true),
  ('71000000-0000-4000-8000-000000000003', 'Voter C', 3, 'ST', true),
  ('71000000-0000-4000-8000-000000000004', 'Inactive', 3, 'CB', false);

select is((select count(*) from pg_class where relname like 'vote_%' and relrowsecurity), 9::bigint,
  'all nine voting tables have RLS enabled');
select is((select has_table_privilege('anon', 'public.vote_ballots', 'SELECT')), false,
  'anonymous users cannot read raw ballots');
select is((select has_table_privilege('authenticated', 'public.vote_eligible_players', 'SELECT')), false,
  'even authenticated users cannot read identity tokens');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select public.create_vote_election('Denied', array['71000000-0000-4000-8000-000000000001']::uuid[], null)$$,
  '42501', 'permission denied for function create_vote_election',
  'anonymous users cannot create elections');
select throws_ok(
  $$select count(*) from public.vote_ballots$$,
  '42501', null, 'anonymous users cannot query ballots');

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$select public.create_vote_election('Invalid', array[
    '71000000-0000-4000-8000-000000000001',
    '71000000-0000-4000-8000-000000000004'
  ]::uuid[], null)$$,
  '22023', 'Select at least two distinct active candidates.',
  'inactive candidates are rejected');
select lives_ok(
  $$select set_config('test.vote_election', public.create_vote_election(
    'Player of the month', array[
      '71000000-0000-4000-8000-000000000001',
      '71000000-0000-4000-8000-000000000002'
    ]::uuid[], null
  )::text, true)$$,
  'admin creates an election');
select is(jsonb_array_length(public.get_vote_elections()), 1,
  'admin can see a draft election through the read API');
select lives_ok(
  $$select set_config('test.vote_round', public.open_vote_election(
    current_setting('test.vote_election')::uuid
  )::text, true)$$,
  'admin opens the first round');

reset role;
select is((select count(*) from public.vote_eligible_players where election_id = current_setting('test.vote_election')::uuid),
  3::bigint, 'opening snapshots only active players');
select is((select target_votes from public.vote_elections where id = current_setting('test.vote_election')::uuid),
  3, 'default vote target equals eligible voter count');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok(
  $$select set_config('test.vote_token', public.claim_vote_identity(
    current_setting('test.vote_election')::uuid,
    '71000000-0000-4000-8000-000000000001'::uuid
  ), true)$$,
  'first claim succeeds');
select is((public.get_vote_session(current_setting('test.vote_election')::uuid,
  current_setting('test.vote_token'))->>'playerId')::uuid,
  '71000000-0000-4000-8000-000000000001'::uuid,
  'session token restores the claimed identity');
select ok(not (public.get_vote_elections()->0 ? 'tallies'),
  'public read API does not expose candidate tallies');
select throws_ok(
  $$select public.claim_vote_identity(current_setting('test.vote_election')::uuid,
    '71000000-0000-4000-8000-000000000001'::uuid)$$,
  '23505', 'This identity is unavailable.', 'same player cannot be claimed twice');
select throws_ok(
  $$select public.claim_vote_identity(current_setting('test.vote_election')::uuid,
    '71000000-0000-4000-8000-000000000004'::uuid)$$,
  '23505', 'This identity is unavailable.', 'inactive player cannot claim');
select throws_ok(
  $$select public.cast_vote(current_setting('test.vote_election')::uuid,
    current_setting('test.vote_round')::uuid, repeat('0', 64),
    '71000000-0000-4000-8000-000000000002'::uuid)$$,
  '42501', 'Invalid voting session.', 'invalid session cannot cast');
select throws_ok(
  $$select public.cast_vote(current_setting('test.vote_election')::uuid,
    current_setting('test.vote_round')::uuid, current_setting('test.vote_token'),
    '71000000-0000-4000-8000-000000000001'::uuid)$$,
  '23514', 'Self-voting is not allowed.', 'self vote is rejected');
select lives_ok(
  $$select public.cast_vote(current_setting('test.vote_election')::uuid,
    current_setting('test.vote_round')::uuid, current_setting('test.vote_token'),
    '71000000-0000-4000-8000-000000000002'::uuid)$$,
  'valid ballot is accepted');
select throws_ok(
  $$select public.cast_vote(current_setting('test.vote_election')::uuid,
    current_setting('test.vote_round')::uuid, current_setting('test.vote_token'),
    '71000000-0000-4000-8000-000000000002'::uuid)$$,
  '23505', null, 'second ballot in the same round is rejected');

reset role;
select is((select count(*) from public.vote_ballots where round_id = current_setting('test.vote_round')::uuid),
  1::bigint, 'failed submissions did not create extra ballots');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.close_vote_round(current_setting('test.vote_election')::uuid, 'Done')$$,
  'admin closes the round');
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select public.cast_vote(current_setting('test.vote_election')::uuid,
    current_setting('test.vote_round')::uuid, current_setting('test.vote_token'),
    '71000000-0000-4000-8000-000000000002'::uuid)$$,
  '55000', 'Election is not open.', 'closed round rejects votes');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.reopen_vote_round(current_setting('test.vote_election')::uuid)$$,
  'admin can reopen before publication');
select lives_ok($$select public.reset_vote_claim(current_setting('test.vote_election')::uuid,
  '71000000-0000-4000-8000-000000000001'::uuid)$$,
  'admin can reset a lost identity session');
reset role;
select is((select count(*) from public.vote_consumptions where round_id = current_setting('test.vote_round')::uuid),
  1::bigint, 'resetting a claim preserves the used vote');
select is((select count(*) from public.vote_admin_events where election_id = current_setting('test.vote_election')::uuid),
  5::bigint, 'all admin state changes were audited');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok(
  $$select set_config('test.new_vote_token', public.claim_vote_identity(
    current_setting('test.vote_election')::uuid,
    '71000000-0000-4000-8000-000000000001'::uuid
  ), true)$$,
  'player can reclaim after admin resets the lost session');
select throws_ok(
  $$select public.cast_vote(current_setting('test.vote_election')::uuid,
    current_setting('test.vote_round')::uuid, current_setting('test.new_vote_token'),
    '71000000-0000-4000-8000-000000000002'::uuid)$$,
  '23505', null, 'reclaimed identity cannot cast a second vote in the same round');

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.cancel_vote_election(current_setting('test.vote_election')::uuid,
  'Identity dispute after voting')$$, 'admin can cancel a disputed election');
select throws_ok($$select public.reopen_vote_round(current_setting('test.vote_election')::uuid)$$,
  '55000', 'Only an unpublished closed election can be reopened.',
  'cancelled election cannot be reopened');

select * from finish();
rollback;
