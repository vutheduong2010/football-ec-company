import { requireSupabase } from '../../lib/supabaseClient'

export type VoteStatus = 'draft' | 'open' | 'closed' | 'published' | 'cancelled'

export interface VotePerson {
  playerId: string
  name: string
  claimed?: boolean
}

export interface VoteEvent {
  action: string
  details: Record<string, unknown>
  createdAt: string
}

export interface VoteRoundResult {
  roundNumber: number
  closedAt: string
  candidates: (VotePerson & { votes: number })[]
}

export type VoteDecision =
  'no_votes' | 'single_winner' | 'two_way_tie' | 'runoff_required' | 'no_runoff_voters'

export interface VoteElection {
  id: string
  title: string
  status: VoteStatus
  targetVotes: number | null
  createdAt: string
  publishedAt: string | null
  roundId: string | null
  roundNumber: number | null
  roundStatus: 'open' | 'closed' | null
  ballotCount: number
  candidates: VotePerson[]
  voters: VotePerson[]
  events: VoteEvent[]
  decision: VoteDecision | null
  topCandidates: string[]
  winners: VotePerson[]
  roundResults: VoteRoundResult[]
}

export interface VoteSession {
  playerId: string
  roundId: string | null
  hasVoted: boolean
}

export async function listVoteElections(): Promise<VoteElection[]> {
  const { data, error } = await requireSupabase().rpc('get_vote_elections')
  if (error) throw error
  return data as unknown as VoteElection[]
}

export async function readVoteSession(electionId: string, token: string) {
  const { data, error } = await requireSupabase().rpc('get_vote_session', {
    p_election_id: electionId,
    p_token: token,
  })
  if (error) throw error
  return data as VoteSession | null
}

export async function createVoteElection(title: string, candidateIds: string[]) {
  const { data, error } = await requireSupabase().rpc('create_vote_election', {
    p_title: title,
    p_candidate_ids: candidateIds,
    p_target_votes: null,
  })
  if (error) throw error
  return data
}

export async function openVoteElection(electionId: string) {
  const { error } = await requireSupabase().rpc('open_vote_election', { p_election_id: electionId })
  if (error) throw error
}

export async function closeVoteRound(electionId: string, reason: string) {
  const { error } = await requireSupabase().rpc('close_vote_round', {
    p_election_id: electionId,
    p_reason: reason,
  })
  if (error) throw error
}

export async function reopenVoteRound(electionId: string) {
  const { error } = await requireSupabase().rpc('reopen_vote_round', { p_election_id: electionId })
  if (error) throw error
}

export async function startVoteRunoff(electionId: string) {
  const { error } = await requireSupabase().rpc('start_vote_runoff', { p_election_id: electionId })
  if (error) throw error
}

export async function publishVoteElection(electionId: string, joint = false) {
  const { error } = await requireSupabase().rpc('publish_vote_election', {
    p_election_id: electionId,
    p_joint: joint,
  })
  if (error) throw error
}

export async function resetVoteClaim(electionId: string, playerId: string) {
  const { error } = await requireSupabase().rpc('reset_vote_claim', {
    p_election_id: electionId,
    p_player_id: playerId,
  })
  if (error) throw error
}

export async function cancelVoteElection(electionId: string, reason: string) {
  const { error } = await requireSupabase().rpc('cancel_vote_election', {
    p_election_id: electionId,
    p_reason: reason,
  })
  if (error) throw error
}

export async function deleteVoteElection(electionId: string) {
  const { error } = await requireSupabase().rpc('delete_vote_election', {
    p_election_id: electionId,
  })
  if (error) throw error
}

export async function claimVoteIdentity(electionId: string, playerId: string) {
  const { data, error } = await requireSupabase().rpc('claim_vote_identity', {
    p_election_id: electionId,
    p_player_id: playerId,
  })
  if (error) throw error
  return data
}

export async function castVote(
  electionId: string,
  roundId: string,
  token: string,
  candidateId: string,
) {
  const { error } = await requireSupabase().rpc('cast_vote', {
    p_election_id: electionId,
    p_round_id: roundId,
    p_token: token,
    p_candidate_player_id: candidateId,
  })
  if (error) throw error
}

const tokenKey = (electionId: string) => `football-ec-vote-session:${electionId}`

export function getSavedVoteToken(electionId: string) {
  try {
    return localStorage.getItem(tokenKey(electionId))
  } catch {
    return null
  }
}

export function saveVoteToken(electionId: string, token: string) {
  localStorage.setItem(tokenKey(electionId), token)
}

export function clearVoteToken(electionId: string) {
  try {
    localStorage.removeItem(tokenKey(electionId))
  } catch {
    // Storage may be disabled; the election is already deleted on the server.
  }
}
