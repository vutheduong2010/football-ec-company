import {
  AlertCircle,
  BookOpen,
  Check,
  CircleCheck,
  Clock3,
  LockKeyhole,
  Medal,
  RotateCcw,
  Search,
  ShieldCheck,
  Trophy,
  Trash2,
  Users,
  Vote,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { PlayerAvatar } from '../components/football/PlayerAvatar'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Notice } from '../components/ui/Notice'
import { PageHeader } from '../components/ui/PageHeader'
import { StatusState } from '../components/ui/StatusState'
import {
  cancelVoteElection,
  castVote,
  claimVoteIdentity,
  clearVoteToken,
  closeVoteRound,
  createVoteElection,
  deleteVoteElection,
  getSavedVoteToken,
  listVoteElections,
  openVoteElection,
  publishVoteElection,
  readVoteSession,
  reopenVoteRound,
  resetVoteClaim,
  saveVoteToken,
  startVoteRunoff,
  type VoteElection,
  type VoteSession,
} from '../features/vote/voteService'
import { useAuth } from '../hooks/useAuth'
import { usePlayers } from '../hooks/usePlayers'
import type { Player } from '../types/player'

const inputClass =
  'min-h-12 w-full rounded-xl border border-white/10 bg-ink-950/60 px-4 text-base text-white outline-none placeholder:text-slate-600 focus:border-brand-400/50 focus:ring-4 focus:ring-brand-400/10'

function voteErrorMessage(error: unknown) {
  const response =
    error && typeof error === 'object' ? (error as { code?: unknown; message?: unknown }) : null
  const code = typeof response?.code === 'string' ? response.code : ''
  const message =
    typeof response?.message === 'string' && response.message.trim()
      ? response.message
      : 'Không thể hoàn tất thao tác. Vui lòng thử lại.'
  if (code === 'PGRST202' || message.includes('Could not find the function public.'))
    return 'Chức năng Bình chọn chưa được cài trên Supabase đang kết nối. Cần áp dụng các migration Bình chọn trước khi sử dụng.'
  if (message.includes('Admin access required'))
    return 'Tài khoản này không có quyền quản trị bình chọn.'
  if (message.includes('Only a cancelled or published election can be deleted'))
    return 'Chỉ có thể xóa đợt đã hủy hoặc đã công bố. Vui lòng tải lại trang để kiểm tra trạng thái mới nhất.'
  if (message.includes('This identity is unavailable'))
    return 'Tên này đã được nhận. Hãy báo admin để kiểm tra trực tiếp.'
  if (message.includes('Invalid voting session'))
    return 'Phiên bình chọn không còn hợp lệ. Hãy báo admin để được hỗ trợ.'
  if (message.includes('duplicate key')) return 'Bạn đã dùng phiếu trong vòng này.'
  if (message.includes('Self-voting')) return 'Bạn không thể bình chọn cho chính mình.'
  if (message.includes('Election is not open')) return 'Đợt bình chọn hiện đã đóng.'
  if (message.includes('Vote target exceeds'))
    return 'Đợt cũ có cấu hình vượt số thành viên đủ điều kiện. Hãy tạo đợt mới.'
  return message
}

function memberLabel(player?: Player, fallback?: string) {
  return player?.nickname?.trim() || player?.name || fallback || 'Cầu thủ'
}

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLocaleLowerCase('vi')
    .trim()
}

const decisionLabels = {
  no_votes: 'Vòng này chưa có phiếu. Hãy mở lại để tiếp tục hoặc hủy đợt.',
  single_winner: 'Đã xác định một người dẫn đầu. Bạn có thể công bố kết quả.',
  two_way_tie: 'Hai cầu thủ đồng dẫn đầu. Chọn vòng phụ hoặc công bố đồng giải nhất.',
  runoff_required: 'Từ ba cầu thủ đồng dẫn đầu. Cần mở vòng phụ để tìm người thắng.',
  no_runoff_voters: 'Không còn cử tri đủ điều kiện cho vòng phụ. Có thể công bố đồng giải nhất.',
}

const voteRules = [
  {
    title: 'Ai được tham gia?',
    detail:
      'Các thành viên trong đội đang hoạt động lúc mở đợt đều được bỏ phiếu, kể cả người không có tên trong danh sách ứng viên. Admin cũng theo cùng thể lệ.',
  },
  {
    title: 'Nhận đúng tên của mình',
    detail:
      'Tìm theo tên hoặc biệt danh rồi nhận tên trước khi bình chọn. Mỗi tên chỉ được nhận một lần; nếu tên đã có người nhận, hãy báo admin để kiểm tra.',
  },
  {
    title: 'Mỗi vòng một phiếu',
    detail:
      'Chọn một ứng viên khác bản thân. Phiếu đã gửi không thể sửa; đóng rồi mở lại trang cũng không có thêm lượt trong cùng vòng.',
  },
  {
    title: 'Phiếu được giữ kín',
    detail:
      'Bình chọn ẩn danh. Trong khi đợt chưa công bố, mọi người chỉ thấy số phiếu đã gửi; số phiếu từng ứng viên chỉ hiện sau khi admin công bố.',
  },
  {
    title: 'Khi có người đồng dẫn đầu',
    detail:
      'Một người dẫn đầu sẽ thắng. Nếu hai người hòa, admin chọn vòng phụ hoặc đồng giải. Từ ba người hòa trở lên sẽ có vòng phụ; chỉ người còn lại được bỏ một phiếu mới, người đồng dẫn đầu không được bỏ phiếu vòng đó. Nếu không còn ai đủ điều kiện, admin có thể công bố đồng giải hoặc hủy đợt.',
  },
  {
    title: 'Kết thúc và công bố',
    detail:
      'Admin đóng vòng và có thể mở lại nếu chưa công bố. Sau khi công bố, bình chọn kết thúc; mọi người xem được người thắng, số phiếu và kết quả các vòng.',
  },
]

function VoteRulesCard() {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-start gap-3 border-b border-white/8 bg-gradient-to-r from-brand-400/10 to-transparent p-5 sm:p-6">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-400/15 text-brand-300">
          <BookOpen className="size-5" />
        </span>
        <div>
          <h2 className="text-lg font-black text-white">Thể lệ bình chọn</h2>
          <p className="mt-1 text-sm text-slate-400">Đọc nhanh trước khi nhận tên và gửi phiếu.</p>
        </div>
      </div>
      <ol className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        {voteRules.map((rule, index) => (
          <li key={rule.title} className="flex gap-3 text-sm leading-6">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-400/12 text-xs font-black text-brand-300">
              {index + 1}
            </span>
            <div>
              <h3 className="font-bold text-white">{rule.title}</h3>
              <p className="mt-0.5 text-slate-400">{rule.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function PublishedVoteResults({
  election,
  playerById,
}: {
  election: VoteElection
  playerById: Map<string, Player>
}) {
  if (election.status !== 'published') return null
  const winnerIds = new Set(election.winners.map((winner) => winner.playerId))
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-brand-400/20 bg-brand-400/10 p-5 sm:p-7">
        <span className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-brand-300">
          <Trophy className="size-4" /> Kết quả đã công bố
        </span>
        <h3 className="mt-3 text-xl font-black text-white sm:text-2xl">
          {election.winners.length > 1 ? 'Đồng giải Cầu thủ chuyên cần' : 'Cầu thủ chuyên cần'}
        </h3>
        <div className="mt-4 flex flex-wrap gap-3">
          {election.winners.map((winner) => (
            <div
              key={winner.playerId}
              className="flex min-w-0 items-center gap-3 rounded-2xl border border-brand-400/25 bg-ink-950/40 p-2 pr-4"
            >
              <PlayerAvatar
                src={playerById.get(winner.playerId)?.avatarUrl}
                alt={`Ảnh đại diện của ${memberLabel(playerById.get(winner.playerId), winner.name)}`}
                className="size-12 rounded-full border border-brand-400/30"
              />
              <span className="min-w-0 font-black text-brand-300">
                {memberLabel(playerById.get(winner.playerId), winner.name)}
              </span>
            </div>
          ))}
        </div>
        {election.publishedAt && (
          <p className="mt-2 text-xs text-slate-400">
            Công bố lúc {new Date(election.publishedAt).toLocaleString('vi-VN')}
          </p>
        )}
      </div>
      <div className="space-y-6 p-5 sm:p-7">
        {election.roundResults.map((round) => {
          const maxVotes = Math.max(1, ...round.candidates.map((candidate) => candidate.votes))
          return (
            <section key={round.roundNumber}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-black text-white">Vòng {round.roundNumber}</h4>
                <span className="text-xs text-slate-500">
                  {round.closedAt && new Date(round.closedAt).toLocaleString('vi-VN')}
                </span>
              </div>
              <div className="space-y-2">
                {round.candidates.map((candidate) => (
                  <div
                    key={candidate.playerId}
                    className="rounded-xl border border-white/8 bg-white/4 p-3"
                  >
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex min-w-0 items-center gap-2 font-bold text-white">
                        <PlayerAvatar
                          src={playerById.get(candidate.playerId)?.avatarUrl}
                          className="size-9 rounded-full"
                        />
                        {winnerIds.has(candidate.playerId) &&
                          round.roundNumber === election.roundNumber && (
                            <Trophy className="size-4 shrink-0 text-amber-300" />
                          )}
                        <span className="truncate">
                          {memberLabel(playerById.get(candidate.playerId), candidate.name)}
                        </span>
                      </span>
                      <span className="shrink-0 font-black tabular-nums text-brand-300">
                        {candidate.votes} phiếu
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8">
                      <div
                        className="h-full rounded-full bg-brand-400"
                        style={{ width: `${(candidate.votes / maxVotes) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </Card>
  )
}

const eventLabels: Record<string, string> = {
  create: 'Tạo đợt',
  open: 'Mở bình chọn',
  close: 'Đóng vòng',
  reopen: 'Mở lại vòng',
  reset_claim: 'Đặt lại phiên nhận tên',
  cancel: 'Hủy đợt',
  runoff: 'Mở vòng phụ',
  publish: 'Công bố kết quả',
}

export function VotePage() {
  const { isAdmin, isConfigured } = useAuth()
  const { players, isLoading: playersLoading, error: playersError } = usePlayers()
  const [elections, setElections] = useState<VoteElection[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(isConfigured)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [candidateIds, setCandidateIds] = useState<string[] | null>(null)
  const [candidateSearch, setCandidateSearch] = useState('')
  const [voteCandidateSearchState, setVoteCandidateSearchState] = useState<{
    roundId: string | null
    query: string
  }>({ roundId: null, query: '' })
  const [search, setSearch] = useState('')
  const [session, setSession] = useState<VoteSession | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [chosenCandidate, setChosenCandidate] = useState<{
    roundId: string | null
    playerId: string
  } | null>(null)

  const activePlayers = useMemo(() => players.filter((player) => player.isActive), [players])
  const chosenCandidates = candidateIds ?? activePlayers.map((player) => player.id)
  const filteredAdminCandidates = activePlayers.filter((player) =>
    normalizeSearch(`${player.name} ${player.nickname ?? ''}`).includes(
      normalizeSearch(candidateSearch),
    ),
  )
  const election = elections.find((item) => item.id === selectedId) ?? elections[0]
  const electionId = election?.id
  const roundId = election?.roundId
  const voteCandidateSearch =
    voteCandidateSearchState.roundId === roundId ? voteCandidateSearchState.query : ''
  const chosenId =
    chosenCandidate && chosenCandidate.roundId === roundId ? chosenCandidate.playerId : null
  const electionStatus = election?.status
  const ballotCount = election?.ballotCount
  const playerById = useMemo(() => new Map(players.map((player) => [player.id, player])), [players])
  const candidates = election?.candidates ?? []
  const filteredVoteCandidates = candidates.filter((candidate) => {
    const player = playerById.get(candidate.playerId)
    return normalizeSearch(
      `${candidate.name} ${player?.name ?? ''} ${player?.nickname ?? ''}`,
    ).includes(normalizeSearch(voteCandidateSearch))
  })
  const voters = election?.voters ?? []
  const eligibleVoterCount = voters.filter(
    (voter) =>
      (election?.roundNumber ?? 0) <= 1 ||
      !candidates.some((candidate) => candidate.playerId === voter.playerId),
  ).length
  const myPlayer = session ? playerById.get(session.playerId) : undefined
  const canVote =
    election?.status === 'open' && election.roundStatus === 'open' && session && !session.hasVoted
  const isRunoffCandidate = Boolean(
    election &&
    (election.roundNumber ?? 0) > 1 &&
    candidates.some((candidate) => candidate.playerId === session?.playerId),
  )

  const refresh = useCallback(async () => {
    if (!isConfigured) return
    try {
      const data = await listVoteElections()
      setElections(data)
      setSelectedId((current) =>
        current && data.some((item) => item.id === current) ? current : (data[0]?.id ?? null),
      )
    } catch (requestError) {
      setError(voteErrorMessage(requestError))
    } finally {
      setIsLoading(false)
    }
  }, [isConfigured])

  useEffect(() => {
    if (!isConfigured) return
    const initial = window.setTimeout(() => void refresh(), 0)
    const polling = window.setInterval(() => void refresh(), 12000)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(polling)
    }
  }, [isConfigured, refresh])

  useEffect(() => {
    if (!electionId) return
    let active = true
    const timer = window.setTimeout(() => {
      const saved = getSavedVoteToken(electionId)
      if (!saved) {
        setToken(null)
        setSession(null)
        setChosenCandidate(null)
        return
      }
      void readVoteSession(electionId, saved)
        .then((value) => {
          if (!active) return
          if (!value) {
            clearVoteToken(electionId)
            setToken(null)
            setSession(null)
          } else {
            setToken(saved)
            setSession(value)
          }
        })
        .catch((requestError) => {
          if (active) setError(voteErrorMessage(requestError))
        })
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [electionId, roundId, electionStatus, ballotCount])

  const act = async (request: () => Promise<void>, message: string) => {
    setIsBusy(true)
    setError(null)
    setSuccess(null)
    try {
      await request()
      await refresh()
      setSuccess(message)
    } catch (requestError) {
      setError(voteErrorMessage(requestError))
    } finally {
      setIsBusy(false)
    }
  }

  const removeElection = (target: VoteElection) => {
    const published = target.status === 'published'
    const confirmation = published
      ? `Xóa vĩnh viễn kết quả đã công bố "${target.title}" cùng toàn bộ phiếu và lịch sử các vòng? Không thể khôi phục.`
      : `Xóa vĩnh viễn đợt đã hủy "${target.title}" cùng tất cả phiếu? Không thể khôi phục.`
    if (!window.confirm(confirmation)) return
    void act(
      async () => {
        await deleteVoteElection(target.id)
        clearVoteToken(target.id)
      },
      published ? 'Đã xóa kết quả bình chọn đã công bố.' : 'Đã xóa đợt bình chọn đã hủy.',
    )
  }

  const createElection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAdmin || !title.trim() || chosenCandidates.length < 2) return
    await act(async () => {
      const id = await createVoteElection(title.trim(), chosenCandidates)
      setSelectedId(id)
      setTitle('')
      setCandidateIds(null)
      setCandidateSearch('')
    }, 'Đã tạo đợt bình chọn. Hãy kiểm tra rồi bấm Mở bình chọn.')
  }

  const claim = async (playerId: string) => {
    if (!election || election.status !== 'open') return
    await act(async () => {
      const newToken = await claimVoteIdentity(election.id, playerId)
      saveVoteToken(election.id, newToken)
      setToken(newToken)
      setSession({ playerId, roundId: election.roundId, hasVoted: false })
      setSearch('')
    }, 'Đã nhận tên. Bạn có thể chọn cầu thủ để bình chọn.')
  }

  const submitVote = async () => {
    if (!election?.roundId || !token || !session || !chosenId || !canVote) return
    if (
      !window.confirm(
        `Xác nhận bình chọn cho ${memberLabel(playerById.get(chosenId))}? Bạn không thể sửa phiếu sau khi gửi.`,
      )
    )
      return
    await act(async () => {
      await castVote(election.id, election.roundId!, token, chosenId)
      setSession((current) => current && { ...current, hasVoted: true })
      setChosenCandidate(null)
    }, 'Phiếu của bạn đã được ghi nhận ẩn danh.')
  }

  const filteredVoters = voters.filter((voter) => {
    const player = playerById.get(voter.playerId)
    return normalizeSearch(
      `${voter.name} ${player?.name ?? ''} ${player?.nickname ?? ''}`,
    ).includes(normalizeSearch(search))
  })

  if (!isConfigured) {
    return (
      <div className="space-y-6">
        <PageHeader
          eyebrow="Bình chọn"
          title="Cầu thủ chuyên cần"
          description="Bình chọn ẩn danh cho thành viên của đội."
        />
        <VoteRulesCard />
        <Notice tone="warning">Cần cấu hình Supabase để sử dụng bình chọn.</Notice>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Giải thưởng nội bộ"
        title="Bình chọn cầu thủ"
        description="Mỗi thành viên một phiếu mỗi vòng. Số phiếu của từng người chỉ được công bố sau khi đợt bình chọn kết thúc."
      />

      <VoteRulesCard />

      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      {playersError && <Notice tone="error">{playersError}</Notice>}

      {isLoading || playersLoading ? (
        <StatusState type="loading" />
      ) : (
        <div className={isAdmin ? 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]' : 'grid gap-6'}>
          <div className="min-w-0 space-y-5">
            {elections.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Các đợt bình chọn">
                {elections.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id)
                      setVoteCandidateSearchState({ roundId: null, query: '' })
                      setChosenCandidate(null)
                      setSuccess(null)
                      setError(null)
                    }}
                    className={`min-h-11 shrink-0 rounded-xl border px-4 text-sm font-bold transition focus-ring ${item.id === election?.id ? 'border-brand-400/40 bg-brand-400/15 text-brand-300' : 'border-white/10 bg-white/4 text-slate-400 hover:text-white'}`}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            )}

            {!election ? (
              <Card className="p-8 text-center sm:p-12">
                <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-brand-400/10 text-brand-300">
                  <Trophy className="size-8" />
                </span>
                <h2 className="mt-5 text-xl font-black text-white">Chưa có đợt bình chọn</h2>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-400">
                  Khi admin mở đợt, bạn sẽ nhận tên thành viên của mình và bình chọn ngay tại đây.
                </p>
              </Card>
            ) : (
              <>
                <Card className="overflow-hidden">
                  <div className="border-b border-white/8 bg-gradient-to-r from-brand-400/15 via-brand-400/5 to-transparent p-5 sm:p-7">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <Badge>
                        <Vote className="size-4" /> Vòng {election.roundNumber ?? 'chuẩn bị'}
                      </Badge>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-extrabold ${election.status === 'open' ? 'bg-brand-400/15 text-brand-300' : 'bg-white/8 text-slate-400'}`}
                      >
                        {election.status === 'open'
                          ? 'Đang bình chọn'
                          : election.status === 'draft'
                            ? 'Chưa mở'
                            : election.status === 'closed'
                              ? 'Đã đóng'
                              : election.status === 'cancelled'
                                ? 'Đã hủy'
                                : 'Đã công bố'}
                      </span>
                    </div>
                    <h2 className="mt-4 text-2xl font-black tracking-tight text-white sm:text-3xl">
                      {election.title}
                    </h2>
                    <p className="mt-2 text-sm leading-6 text-slate-400">
                      Phiếu của bạn được giữ kín trong hệ thống bình chọn.
                    </p>
                  </div>
                  {election.status !== 'draft' && election.status !== 'cancelled' && (
                    <div className="p-5 sm:p-7">
                      <div className="mb-3 flex items-end justify-between gap-3">
                        <span className="text-sm font-bold text-slate-400">Đã bình chọn</span>
                        <span className="text-xl font-black tabular-nums text-white">
                          {election.ballotCount}
                          <span className="text-sm text-slate-500">
                            {' '}
                            / {eligibleVoterCount} người đủ điều kiện
                          </span>
                        </span>
                      </div>
                      <div className="h-3 overflow-hidden rounded-full bg-white/8">
                        <div
                          className="h-full rounded-full bg-brand-400 transition-all"
                          style={{
                            width: `${Math.min(100, (election.ballotCount / Math.max(1, eligibleVoterCount)) * 100)}%`,
                          }}
                        />
                      </div>
                      <p className="mt-3 text-xs text-slate-500">
                        {election.status === 'published'
                          ? 'Kết quả chi tiết của từng vòng hiển thị bên dưới.'
                          : 'Chỉ hiển thị tổng số phiếu đã gửi. Kết quả từng cầu thủ chưa được công bố.'}
                      </p>
                    </div>
                  )}
                </Card>

                <PublishedVoteResults election={election} playerById={playerById} />
                {isAdmin && election.status === 'published' && (
                  <Button
                    variant="danger"
                    className="w-full sm:w-auto"
                    disabled={isBusy}
                    onClick={() => removeElection(election)}
                  >
                    <Trash2 className="size-4" /> Xóa kết quả đã công bố
                  </Button>
                )}

                {election.status === 'draft' ? (
                  <Card className="p-6">
                    <div className="flex items-center gap-3">
                      <Clock3 className="size-5 text-slate-400" />
                      <p className="font-semibold text-white">
                        Đợt này đang chờ admin mở bình chọn.
                      </p>
                    </div>
                  </Card>
                ) : election.status === 'closed' ? (
                  <Card className="p-6">
                    <div className="flex items-center gap-3">
                      <LockKeyhole className="size-5 text-slate-400" />
                      <p className="font-semibold text-white">
                        Vòng bình chọn đã đóng. Chờ admin công bố hoặc mở lại.
                      </p>
                    </div>
                  </Card>
                ) : election.status === 'cancelled' ? (
                  <div className="space-y-3">
                    <Notice tone="warning">Đợt này đã hủy. Phiếu sẽ không được công bố.</Notice>
                    {isAdmin && (
                      <Button
                        variant="danger"
                        className="w-full sm:w-auto"
                        disabled={isBusy}
                        onClick={() => removeElection(election)}
                      >
                        <Trash2 className="size-4" /> Xóa đợt đã hủy
                      </Button>
                    )}
                  </div>
                ) : election.status === 'open' && !session ? (
                  <Card className="p-5 sm:p-7">
                    <div className="flex items-start gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-400/12 text-brand-300">
                        <Users className="size-5" />
                      </span>
                      <div>
                        <h3 className="text-lg font-black text-white">Bạn là thành viên nào?</h3>
                        <p className="mt-1 text-sm leading-6 text-slate-400">
                          Chọn đúng tên của bạn khi mọi người đang có mặt. Mỗi tên chỉ nhận được một
                          lần.
                        </p>
                      </div>
                    </div>
                    <label className="relative mt-5 block">
                      <span className="sr-only">Tìm tên hoặc biệt danh</span>
                      <Search className="pointer-events-none absolute left-4 top-3.5 size-5 text-slate-500" />
                      <input
                        className={`${inputClass} pl-12`}
                        placeholder="Tìm tên hoặc biệt danh của bạn"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                      />
                    </label>
                    <div className="mt-4 grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                      {filteredVoters.map((voter) => {
                        const player = playerById.get(voter.playerId)
                        return (
                          <button
                            key={voter.playerId}
                            type="button"
                            disabled={isBusy || voter.claimed}
                            onClick={() => void claim(voter.playerId)}
                            className="flex min-h-16 items-center gap-3 rounded-xl border border-white/9 bg-white/4 p-3 text-left transition hover:border-brand-400/30 hover:bg-brand-400/8 focus-ring disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <PlayerAvatar
                              src={player?.avatarUrl}
                              className="size-11 rounded-full"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-bold text-white">
                                {memberLabel(player, voter.name)}
                              </span>
                              <span className="block truncate text-xs text-slate-500">
                                {player?.name !== player?.nickname ? player?.name : 'Thành viên'}
                              </span>
                            </span>
                            {voter.claimed ? (
                              <Check className="size-4 text-slate-500" />
                            ) : (
                              <span className="text-xs font-bold text-brand-300">Chọn</span>
                            )}
                          </button>
                        )
                      })}
                      {filteredVoters.length === 0 && (
                        <p className="p-4 text-sm text-slate-400">
                          Không tìm thấy thành viên phù hợp.
                        </p>
                      )}
                    </div>
                    <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      Nếu tên bạn đã được chọn, hãy báo admin đối chiếu trực tiếp. Không nhận tên
                      của người khác.
                    </p>
                  </Card>
                ) : election.status === 'open' && session ? (
                  <Card className="p-5 sm:p-7">
                    <div className="flex items-center gap-3">
                      <PlayerAvatar src={myPlayer?.avatarUrl} className="size-11 rounded-full" />
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-brand-300">
                          Đang tham gia với tên
                        </p>
                        <h3 className="text-lg font-black text-white">
                          {memberLabel(
                            myPlayer,
                            voters.find((item) => item.playerId === session.playerId)?.name,
                          )}
                        </h3>
                      </div>
                    </div>
                    {session.hasVoted ? (
                      <div className="mt-6 flex items-start gap-3 rounded-2xl border border-brand-400/20 bg-brand-400/8 p-4 text-brand-300">
                        <CircleCheck className="size-6 shrink-0" />
                        <div>
                          <p className="font-black">Đã ghi nhận phiếu của bạn</p>
                          <p className="mt-1 text-sm leading-6 text-slate-300">
                            Bạn đã hoàn thành vòng này. Phiếu vẫn được giữ kín.
                          </p>
                        </div>
                      </div>
                    ) : isRunoffCandidate ? (
                      <Notice tone="warning">
                        Bạn là ứng viên đồng dẫn đầu ở vòng phụ, nên không được bỏ phiếu trong vòng
                        này.
                      </Notice>
                    ) : (
                      <>
                        <h3 className="mt-7 text-lg font-black text-white">Chọn một cầu thủ</h3>
                        <p className="mt-1 text-sm leading-6 text-slate-400">
                          Bạn có một phiếu trong vòng này và không thể bình chọn cho chính mình.
                        </p>
                        <label className="relative mt-4 block">
                          <span className="sr-only">Tìm ứng viên để bình chọn</span>
                          <Search className="pointer-events-none absolute left-4 top-3.5 size-5 text-slate-500" />
                          <input
                            className={`${inputClass} pl-12`}
                            type="search"
                            placeholder="Tìm ứng viên để bình chọn"
                            value={voteCandidateSearch}
                            onChange={(event) => {
                              setVoteCandidateSearchState({
                                roundId,
                                query: event.target.value,
                              })
                              setChosenCandidate(null)
                            }}
                          />
                        </label>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          {filteredVoteCandidates.map((candidate) => {
                            const player = playerById.get(candidate.playerId)
                            const isSelf = candidate.playerId === session.playerId
                            const selected = candidate.playerId === chosenId
                            return (
                              <button
                                key={candidate.playerId}
                                type="button"
                                disabled={isSelf || isBusy}
                                onClick={() =>
                                  setChosenCandidate({ roundId, playerId: candidate.playerId })
                                }
                                aria-pressed={selected}
                                className={`flex min-h-20 items-center gap-3 rounded-2xl border p-4 text-left transition focus-ring disabled:cursor-not-allowed disabled:opacity-40 ${selected ? 'border-brand-400 bg-brand-400/12 ring-2 ring-brand-400/15' : 'border-white/10 bg-white/4 hover:border-brand-400/30 hover:bg-white/6'}`}
                              >
                                <PlayerAvatar
                                  src={player?.avatarUrl}
                                  className="size-12 rounded-full"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-extrabold text-white">
                                    {memberLabel(player, candidate.name)}
                                  </span>
                                  <span className="block text-xs text-slate-500">
                                    {isSelf
                                      ? 'Không thể tự vote'
                                      : selected
                                        ? 'Đã chọn'
                                        : 'Nhấn để chọn'}
                                  </span>
                                </span>
                                {selected && <CircleCheck className="size-5 text-brand-300" />}
                              </button>
                            )
                          })}
                          {filteredVoteCandidates.length === 0 && (
                            <p className="text-sm text-slate-400">
                              Không tìm thấy ứng viên phù hợp.
                            </p>
                          )}
                        </div>
                        <Button
                          className="mt-6 w-full sm:w-auto"
                          disabled={!chosenId || isBusy || !canVote}
                          onClick={() => void submitVote()}
                        >
                          <Vote className="size-4" />{' '}
                          {isBusy ? 'Đang gửi phiếu…' : 'Xác nhận bình chọn'}
                        </Button>
                      </>
                    )}
                  </Card>
                ) : null}
              </>
            )}
          </div>

          <div className={isAdmin ? 'space-y-5' : 'hidden'}>
            {isAdmin && (
              <Card className="p-5 sm:p-6">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-brand-400/12 text-brand-300">
                    <ShieldCheck className="size-5" />
                  </span>
                  <div>
                    <h2 className="font-black text-white">Quản trị bình chọn</h2>
                    <p className="text-xs text-slate-500">Chỉ tài khoản admin thao tác được</p>
                  </div>
                </div>
                {election && (
                  <div className="mt-6 space-y-3 border-t border-white/8 pt-5">
                    <p className="text-sm font-bold text-white">Điều khiển: {election.title}</p>
                    {election.status === 'draft' && (
                      <Button
                        className="w-full"
                        disabled={isBusy}
                        onClick={() =>
                          void act(() => openVoteElection(election.id), 'Đợt bình chọn đã mở.')
                        }
                      >
                        Mở bình chọn
                      </Button>
                    )}
                    {election.status === 'open' && (
                      <Button
                        variant="secondary"
                        className="w-full"
                        disabled={isBusy}
                        onClick={() => {
                          const reason = window.prompt('Lý do đóng vòng (có thể để trống):', '')
                          if (reason !== null)
                            void act(
                              () => closeVoteRound(election.id, reason),
                              'Đã đóng vòng bình chọn.',
                            )
                        }}
                      >
                        <LockKeyhole className="size-4" /> Đóng vòng
                      </Button>
                    )}
                    {election.status === 'closed' && (
                      <div className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm leading-6 text-amber-100">
                        {election.decision
                          ? decisionLabels[election.decision]
                          : 'Đang xác định kết quả vòng.'}
                      </div>
                    )}
                    {election.status === 'closed' &&
                      election.decision !== 'no_votes' &&
                      election.topCandidates.length > 0 && (
                        <div className="rounded-xl border border-brand-400/20 bg-brand-400/6 p-4">
                          <p className="text-xs font-black uppercase tracking-wider text-brand-300">
                            {election.topCandidates.length > 1
                              ? 'Nhóm đồng dẫn đầu'
                              : 'Người dẫn đầu'}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {election.topCandidates.map((playerId) => {
                              const player = playerById.get(playerId)
                              const snapshot = election.candidates.find(
                                (candidate) => candidate.playerId === playerId,
                              )?.name
                              return (
                                <span
                                  key={playerId}
                                  className="flex min-w-0 items-center gap-2 rounded-full border border-brand-400/20 bg-ink-950/50 py-1 pl-1 pr-3 text-sm font-bold text-white"
                                >
                                  <PlayerAvatar
                                    src={player?.avatarUrl}
                                    className="size-8 rounded-full"
                                  />
                                  <span className="max-w-36 truncate">
                                    {memberLabel(player, snapshot)}
                                  </span>
                                </span>
                              )
                            })}
                          </div>
                          <p className="mt-3 text-xs text-slate-400">
                            Số phiếu từng người chỉ hiển thị sau khi công bố kết quả.
                          </p>
                        </div>
                      )}
                    {election.status === 'closed' && election.decision === 'single_winner' && (
                      <Button
                        className="w-full"
                        disabled={isBusy}
                        onClick={() => {
                          if (window.confirm('Công bố kết quả? Sau đó không thể mở lại bình chọn.'))
                            void act(
                              () => publishVoteElection(election.id),
                              'Đã công bố kết quả bình chọn.',
                            )
                        }}
                      >
                        <Trophy className="size-4" /> Công bố người thắng
                      </Button>
                    )}
                    {election.status === 'closed' &&
                      ['two_way_tie', 'runoff_required'].includes(election.decision ?? '') && (
                        <Button
                          className="w-full"
                          disabled={isBusy}
                          onClick={() =>
                            void act(
                              () => startVoteRunoff(election.id),
                              'Đã mở vòng phụ. Những người đồng dẫn đầu không được bỏ phiếu vòng này.',
                            )
                          }
                        >
                          <RotateCcw className="size-4" /> Mở vòng phụ
                        </Button>
                      )}
                    {election.status === 'closed' &&
                      ['two_way_tie', 'no_runoff_voters'].includes(election.decision ?? '') && (
                        <Button
                          variant="secondary"
                          className="w-full"
                          disabled={isBusy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Công bố đồng giải nhất cho ${election.topCandidates.length} cầu thủ? Sau đó không thể mở lại.`,
                              )
                            )
                              void act(
                                () => publishVoteElection(election.id, true),
                                'Đã công bố đồng giải nhất.',
                              )
                          }}
                        >
                          <Medal className="size-4" /> Công bố đồng giải nhất
                        </Button>
                      )}
                    {election.status === 'closed' && (
                      <Button
                        variant="secondary"
                        className="w-full"
                        disabled={isBusy}
                        onClick={() =>
                          void act(
                            () => reopenVoteRound(election.id),
                            'Đã mở lại vòng bình chọn. Phiếu cũ vẫn được giữ nguyên.',
                          )
                        }
                      >
                        <RotateCcw className="size-4" /> Mở lại vòng
                      </Button>
                    )}
                    {['draft', 'open', 'closed'].includes(election.status) && (
                      <Button
                        variant="danger"
                        className="w-full"
                        disabled={isBusy}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Hủy đợt "${election.title}"? Phiếu sẽ không được công bố và đợt này không thể mở lại.`,
                            )
                          )
                            void act(() => cancelVoteElection(election.id), 'Đã hủy đợt bình chọn.')
                        }}
                      >
                        Hủy đợt bình chọn
                      </Button>
                    )}
                    <details className="rounded-xl border border-white/8 bg-white/4 p-3">
                      <summary className="cursor-pointer text-xs font-bold text-slate-400 focus-ring">
                        Xem {election.candidates.length} ứng viên của đợt
                      </summary>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {election.candidates.map((candidate) => (
                          <span
                            key={candidate.playerId}
                            className="flex min-w-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1 pr-3 text-xs font-bold text-slate-200"
                          >
                            <PlayerAvatar
                              src={playerById.get(candidate.playerId)?.avatarUrl}
                              className="size-7 rounded-full"
                            />
                            <span className="max-w-40 truncate">
                              {memberLabel(playerById.get(candidate.playerId), candidate.name)}
                            </span>
                          </span>
                        ))}
                      </div>
                    </details>
                  </div>
                )}
                <form
                  onSubmit={(event) => void createElection(event)}
                  className="mt-6 space-y-4 border-t border-white/8 pt-5"
                >
                  <h3 className="font-black text-white">Tạo đợt bình chọn mới</h3>
                  <label className="block">
                    <span className="mb-2 block text-sm font-bold text-slate-300">
                      Tên đợt bình chọn
                    </span>
                    <input
                      className={inputClass}
                      required
                      maxLength={120}
                      placeholder="Ví dụ: Cầu thủ chuyên cần tháng 12"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                  </label>
                  <fieldset>
                    <legend className="text-sm font-bold text-slate-300">
                      Ứng viên được nhận phiếu{' '}
                      <span className="text-slate-500">({chosenCandidates.length})</span>
                    </legend>
                    <label className="relative mt-3 block">
                      <span className="sr-only">Tìm ứng viên theo tên hoặc biệt danh</span>
                      <Search className="pointer-events-none absolute left-4 top-3.5 size-5 text-slate-500" />
                      <input
                        className={`${inputClass} pl-12`}
                        type="search"
                        placeholder="Tìm tên hoặc biệt danh cầu thủ"
                        value={candidateSearch}
                        onChange={(event) => setCandidateSearch(event.target.value)}
                      />
                    </label>
                    <p className="mt-2 text-xs text-slate-500">
                      Hiển thị {filteredAdminCandidates.length}/{activePlayers.length} cầu thủ đang
                      hoạt động
                    </p>
                    <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-xl border border-white/8 bg-ink-950/40 p-2">
                      {filteredAdminCandidates.map((player) => (
                        <label
                          key={player.id}
                          className="flex min-h-14 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-white/5"
                        >
                          <input
                            type="checkbox"
                            className="size-4 accent-green-500"
                            aria-label={`${memberLabel(player)} · ${player.name}`}
                            checked={chosenCandidates.includes(player.id)}
                            onChange={() =>
                              setCandidateIds((current) => {
                                const ids = current ?? activePlayers.map((item) => item.id)
                                return ids.includes(player.id)
                                  ? ids.filter((id) => id !== player.id)
                                  : [...ids, player.id]
                              })
                            }
                          />
                          <PlayerAvatar src={player.avatarUrl} className="size-10 rounded-full" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-bold text-white">
                              {memberLabel(player)}
                            </span>
                            {player.nickname?.trim() && (
                              <span className="block truncate text-xs text-slate-500">
                                {player.name}
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                      {filteredAdminCandidates.length === 0 && (
                        <p className="px-3 py-5 text-center text-sm text-slate-400">
                          Không tìm thấy cầu thủ phù hợp.
                        </p>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Mỗi thành viên chỉ được bỏ một phiếu trong mỗi vòng. Bỏ chọn ứng viên không
                      làm mất quyền vote của họ.
                    </p>
                  </fieldset>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={isBusy || chosenCandidates.length < 2 || !title.trim()}
                  >
                    <Medal className="size-4" /> Tạo đợt bình chọn
                  </Button>
                </form>
              </Card>
            )}
            {isAdmin && election && election.voters.length > 0 && (
              <Card className="p-5 sm:p-6">
                <h2 className="flex items-center gap-2 font-black text-white">
                  <Users className="size-5 text-brand-300" /> Người tham gia
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Chỉ đặt lại phiên sau khi đối chiếu trực tiếp. Phiếu đã gửi không bị xóa.
                </p>
                <div className="mt-3 max-h-60 space-y-1 overflow-y-auto">
                  {voters.map((voter) => (
                    <div
                      key={voter.playerId}
                      className="flex min-h-11 items-center justify-between gap-2 border-b border-white/6 py-2"
                    >
                      <span className="min-w-0 truncate text-sm text-slate-300">{voter.name}</span>
                      {voter.claimed ? (
                        <button
                          type="button"
                          disabled={isBusy || !['open', 'closed'].includes(election.status)}
                          className="shrink-0 text-xs font-bold text-amber-300 disabled:opacity-40"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Đã xác minh ${voter.name} trực tiếp và muốn đặt lại phiên?`,
                              )
                            )
                              void act(
                                () => resetVoteClaim(election.id, voter.playerId),
                                'Đã đặt lại phiên nhận tên.',
                              )
                          }}
                        >
                          Đặt lại phiên
                        </button>
                      ) : (
                        <span className="text-xs text-slate-600">Chưa nhận</span>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            )}
            {isAdmin && election && election.events.length > 0 && (
              <Card className="p-5 sm:p-6">
                <h2 className="font-black text-white">Nhật ký quản trị</h2>
                <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
                  {election.events.map((event, index) => (
                    <p
                      key={`${event.createdAt}-${index}`}
                      className="border-l-2 border-brand-400/30 pl-3 text-xs leading-5 text-slate-400"
                    >
                      <span className="font-bold text-slate-200">
                        {eventLabels[event.action] ?? event.action}
                      </span>{' '}
                      · {new Date(event.createdAt).toLocaleString('vi-VN')}
                    </p>
                  ))}
                </div>
              </Card>
            )}
            {!isAdmin && (
              <Card className="p-5">
                <div className="flex items-start gap-3">
                  <LockKeyhole className="mt-0.5 size-5 shrink-0 text-brand-300" />
                  <div>
                    <p className="font-bold text-white">Bình chọn ẩn danh</p>
                    <p className="mt-1 text-sm leading-6 text-slate-400">
                      Trang chỉ ghi nhận bạn đã dùng lượt. Không công bố bạn đã bình chọn cho ai.
                    </p>
                  </div>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
