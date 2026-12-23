begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '74000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
  'vote-delete-admin@example.com', '', now(), '{}', '{}', now(), now()
);
insert into public.app_admins(user_id) values ('74000000-0000-4000-8000-000000000001');
insert into public.players(id, name, seed, primary_position, is_active) values
  ('75000000-0000-4000-8000-000000000001', 'Delete Alpha', 1, 'GK', true),
  ('75000000-0000-4000-8000-000000000002', 'Delete Bravo', 2, 'ST', true);

select is((select has_table_privilege('anon', 'private.vote_deletion_audit', 'SELECT')),
  false, 'anonymous users cannot read the deletion audit');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select public.delete_vote_election('00000000-0000-4000-8000-000000000001'::uuid)$$,
  '42501', 'permission denied for function delete_vote_election',
  'anonymous users cannot call the deletion RPC');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"74000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select throws_ok(
  $$select public.delete_vote_election('00000000-0000-4000-8000-000000000001'::uuid)$$,
  '42501', 'Admin access required.',
  'authenticated non-admin cannot delete an election');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"74000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select set_config('test.delete_election', public.create_vote_election('Cancelled vote', array[
  '75000000-0000-4000-8000-000000000001',
  '75000000-0000-4000-8000-000000000002'
]::uuid[], null)::text, true);
select throws_ok(
  $$select public.delete_vote_election(current_setting('test.delete_election')::uuid)$$,
  '55000', 'Only a cancelled or published election can be deleted.',
  'admin cannot delete a draft election');
select set_config('test.delete_round', public.open_vote_election(
  current_setting('test.delete_election')::uuid)::text, true);
reset role;

insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.delete_round')::uuid,
   current_setting('test.delete_election')::uuid,
   '75000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"74000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$select public.cancel_vote_election(current_setting('test.delete_election')::uuid)$$,
  'admin cancels the election without providing a reason');
select lives_ok(
  $$select public.delete_vote_election(current_setting('test.delete_election')::uuid)$$,
  'admin deletes the cancelled election');
select throws_ok(
  $$select public.delete_vote_election(current_setting('test.delete_election')::uuid)$$,
  '55000', 'Only a cancelled or published election can be deleted.',
  'deleted election cannot be deleted again');
reset role;

select is((select count(*) from public.vote_elections
  where id = current_setting('test.delete_election')::uuid), 0::bigint,
  'cancelled election is gone');
select is((select count(*) from public.vote_rounds
  where election_id = current_setting('test.delete_election')::uuid), 0::bigint,
  'rounds are removed');
select is((select count(*) from public.vote_ballots
  where election_id = current_setting('test.delete_election')::uuid), 0::bigint,
  'ballots are removed');
select is((select count(*) from public.vote_election_candidates
  where election_id = current_setting('test.delete_election')::uuid), 0::bigint,
  'candidate snapshots are removed');
select is((select count(*) from public.vote_admin_events
  where election_id = current_setting('test.delete_election')::uuid), 0::bigint,
  'election-scoped events are removed');
select is((select election_title from private.vote_deletion_audit
  where election_id = current_setting('test.delete_election')::uuid), 'Cancelled vote',
  'admin deletion remains in the private audit');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"74000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select set_config('test.published_election', public.create_vote_election('Published vote', array[
  '75000000-0000-4000-8000-000000000001',
  '75000000-0000-4000-8000-000000000002'
]::uuid[], null)::text, true);
select set_config('test.published_round', public.open_vote_election(
  current_setting('test.published_election')::uuid)::text, true);
reset role;

insert into public.vote_ballots(round_id, election_id, candidate_player_id) values
  (current_setting('test.published_round')::uuid,
   current_setting('test.published_election')::uuid,
   '75000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"74000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select public.close_vote_round(current_setting('test.published_election')::uuid, null);
select lives_ok(
  $$select public.publish_vote_election(current_setting('test.published_election')::uuid, false)$$,
  'admin publishes a winner');
reset role;
select is((select count(*) from public.vote_winners
  where election_id = current_setting('test.published_election')::uuid), 1::bigint,
  'published election has a winner before deletion');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"74000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$select public.delete_vote_election(current_setting('test.published_election')::uuid)$$,
  'admin deletes the published election');
reset role;
select is((select count(*) from public.vote_winners
  where election_id = current_setting('test.published_election')::uuid), 0::bigint,
  'published winner rows are removed');
select is((select count(*) from public.vote_elections
  where id = current_setting('test.published_election')::uuid), 0::bigint,
  'published election is removed');
select is((select election_status from private.vote_deletion_audit
  where election_id = current_setting('test.published_election')::uuid), 'published',
  'published deletion remains in the private audit');

select * from finish();
rollback;
