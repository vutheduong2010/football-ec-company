import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useAuth } from '../hooks/useAuth'
import { usePlayers } from '../hooks/usePlayers'
import {
  castVote,
  cancelVoteElection,
  claimVoteIdentity,
  createVoteElection,
  deleteVoteElection,
  listVoteElections,
  publishVoteElection,
  readVoteSession,
  startVoteRunoff,
} from '../features/vote/voteService'
import { VotePage } from './VotePage'

vi.mock('../hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('../hooks/usePlayers', () => ({ usePlayers: vi.fn() }))
vi.mock('../features/vote/voteService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../features/vote/voteService')>()
  return {
    ...actual,
    listVoteElections: vi.fn(),
    claimVoteIdentity: vi.fn(),
    castVote: vi.fn(),
    cancelVoteElection: vi.fn(),
    createVoteElection: vi.fn(),
    deleteVoteElection: vi.fn(),
    readVoteSession: vi.fn(),
    publishVoteElection: vi.fn(),
    startVoteRunoff: vi.fn(),
  }
})

const election = {
  id: 'vote-1',
  title: 'Cầu thủ chuyên cần tháng 12',
  status: 'open' as const,
  targetVotes: 2,
  createdAt: '2026-12-22T00:00:00Z',
  publishedAt: null,
  roundId: 'round-1',
  roundNumber: 1,
  roundStatus: 'open' as const,
  ballotCount: 0,
  candidates: [
    { playerId: 'player-1', name: 'Minh' },
    { playerId: 'player-2', name: 'Dương' },
  ],
  voters: [
    { playerId: 'player-1', name: 'Minh', claimed: false },
    { playerId: 'player-2', name: 'Dương', claimed: false },
  ],
  events: [],
  decision: null,
  topCandidates: [],
  winners: [],
  roundResults: [],
}

const players = [
  {
    id: 'player-1',
    name: 'Nguyễn Văn Minh',
    nickname: 'Minh',
    isActive: true,
    avatarUrl: 'https://example.com/minh.webp',
  },
  {
    id: 'player-2',
    name: 'Trần Văn Dương',
    nickname: 'Dương',
    isActive: true,
    avatarUrl: undefined,
  },
  {
    id: 'player-3',
    name: 'Lê Văn An',
    nickname: 'An',
    isActive: true,
    avatarUrl: undefined,
  },
]

describe('VotePage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    vi.mocked(useAuth).mockReturnValue({ isAdmin: false, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(usePlayers).mockReturnValue({
      players,
      isLoading: false,
      error: null,
    } as ReturnType<typeof usePlayers>)
    vi.mocked(listVoteElections).mockResolvedValue([election])
    vi.mocked(claimVoteIdentity).mockResolvedValue('a'.repeat(64))
    vi.mocked(castVote).mockResolvedValue(undefined)
    vi.mocked(cancelVoteElection).mockResolvedValue(undefined)
    vi.mocked(createVoteElection).mockResolvedValue('new-vote')
    vi.mocked(deleteVoteElection).mockResolvedValue(undefined)
    vi.mocked(readVoteSession).mockResolvedValue(null)
    vi.mocked(publishVoteElection).mockResolvedValue(undefined)
    vi.mocked(startVoteRunoff).mockResolvedValue(undefined)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
  })

  it('cho viewer tìm tên, không tự vote và xác nhận một phiếu', async () => {
    const user = userEvent.setup()
    render(<VotePage />)

    expect(
      await screen.findByRole('heading', { name: 'Cầu thủ chuyên cần tháng 12' }),
    ).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Thể lệ bình chọn' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Mỗi vòng một phiếu' })).toBeVisible()
    expect(screen.queryByText('Quản trị bình chọn')).not.toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Tìm tên hoặc biệt danh của bạn'), 'Nguyễn Văn')
    await user.click(screen.getByRole('button', { name: /Minh.*Nguyễn Văn Minh.*Chọn/ }))

    await waitFor(() => expect(claimVoteIdentity).toHaveBeenCalledWith('vote-1', 'player-1'))
    expect(localStorage.getItem('football-ec-vote-session:vote-1')).toBe('a'.repeat(64))
    expect(screen.getByRole('button', { name: /Minh.*Không thể tự vote/ })).toBeDisabled()
    await user.type(screen.getByPlaceholderText('Tìm ứng viên để bình chọn'), 'duong')
    expect(
      screen.queryByRole('button', { name: /Minh.*Không thể tự vote/ }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Dương.*Nhấn để chọn/ }))
    await user.click(screen.getByRole('button', { name: /Xác nhận bình chọn/ }))

    await waitFor(() =>
      expect(castVote).toHaveBeenCalledWith('vote-1', 'round-1', 'a'.repeat(64), 'player-2'),
    )
    expect(await screen.findByText('Đã ghi nhận phiếu của bạn')).toBeVisible()
    expect(screen.queryByText('Quản trị bình chọn')).not.toBeInTheDocument()
  })

  it('khôi phục lượt đã dùng sau khi mở lại trang', async () => {
    localStorage.setItem('football-ec-vote-session:vote-1', 'a'.repeat(64))
    vi.mocked(readVoteSession).mockResolvedValue({
      playerId: 'player-1',
      roundId: 'round-1',
      hasVoted: true,
    })
    render(<VotePage />)

    expect(await screen.findByText('Đã ghi nhận phiếu của bạn')).toBeVisible()
    expect(readVoteSession).toHaveBeenCalledWith('vote-1', 'a'.repeat(64))
    expect(screen.queryByRole('button', { name: /Xác nhận bình chọn/ })).not.toBeInTheDocument()
  })

  it('hiển thị thể lệ ngay cả khi chưa cấu hình Supabase', () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: false, isConfigured: false } as ReturnType<
      typeof useAuth
    >)
    render(<VotePage />)
    expect(screen.getByRole('heading', { name: 'Thể lệ bình chọn' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Khi có người đồng dẫn đầu' })).toBeVisible()
  })

  it('admin tạo đợt với danh sách ứng viên đã bỏ chọn', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections).mockResolvedValue([])
    const user = userEvent.setup()
    render(<VotePage />)

    expect(await screen.findByText('Chưa có đợt bình chọn')).toBeVisible()
    await user.type(screen.getByPlaceholderText('Ví dụ: Cầu thủ chuyên cần tháng 12'), 'Tháng 12')
    expect(screen.queryByText('Số phiếu mục tiêu')).not.toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Tìm tên hoặc biệt danh cầu thủ'), 'le van an')
    const anCheckbox = screen.getByRole('checkbox', { name: 'An · Lê Văn An' })
    expect(anCheckbox.closest('label')?.querySelector('img')).toHaveAttribute(
      'src',
      expect.stringContaining('default-avatar.svg'),
    )
    expect(
      screen.queryByRole('checkbox', { name: 'Minh · Nguyễn Văn Minh' }),
    ).not.toBeInTheDocument()
    await user.click(anCheckbox)
    await user.clear(screen.getByPlaceholderText('Tìm tên hoặc biệt danh cầu thủ'))
    expect(screen.getByRole('checkbox', { name: 'Minh · Nguyễn Văn Minh' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Tạo đợt bình chọn' }))

    await waitFor(() =>
      expect(createVoteElection).toHaveBeenCalledWith('Tháng 12', ['player-1', 'player-2']),
    )
  })

  it('báo rõ khi database chưa có migration Bình chọn', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections).mockResolvedValue([])
    vi.mocked(createVoteElection).mockRejectedValue({
      code: 'PGRST202',
      message: 'Could not find the function public.create_vote_election',
    })
    const user = userEvent.setup()
    render(<VotePage />)
    await screen.findByText('Chưa có đợt bình chọn')
    await user.type(screen.getByPlaceholderText('Ví dụ: Cầu thủ chuyên cần tháng 12'), 'Tháng 12')
    await user.click(screen.getByRole('button', { name: 'Tạo đợt bình chọn' }))
    expect(
      await screen.findByText(/Chức năng Bình chọn chưa được cài trên Supabase đang kết nối/),
    ).toBeVisible()
  })
  it('viewer sees round totals only after publication', async () => {
    vi.mocked(listVoteElections).mockResolvedValue([
      {
        ...election,
        status: 'published',
        roundStatus: 'closed',
        publishedAt: '2026-12-22T10:00:00Z',
        ballotCount: 2,
        winners: [{ playerId: 'player-1', name: 'Minh' }],
        roundResults: [
          {
            roundNumber: 1,
            closedAt: '2026-12-22T09:00:00Z',
            candidates: [
              { playerId: 'player-1', name: 'Minh', votes: 2 },
              { playerId: 'player-2', name: 'Duong', votes: 0 },
            ],
          },
        ],
      },
    ])
    render(<VotePage />)
    expect(await screen.findByText('Kết quả đã công bố')).toBeVisible()
    expect(screen.getByRole('img', { name: 'Ảnh đại diện của Minh' })).toHaveAttribute(
      'src',
      'https://example.com/minh.webp',
    )
    expect(screen.getByText('2 phiếu')).toBeVisible()
    expect(screen.getByText('0 phiếu')).toBeVisible()
    expect(screen.queryByText('Quản trị bình chọn')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Xóa kết quả đã công bố' })).not.toBeInTheDocument()
  })

  it('admin xóa được kết quả đã công bố sau khi xác nhận', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections)
      .mockResolvedValueOnce([
        {
          ...election,
          status: 'published',
          roundStatus: 'closed',
          winners: [{ playerId: 'player-1', name: 'Minh' }],
        },
      ])
      .mockResolvedValue([])
    const user = userEvent.setup()
    render(<VotePage />)
    await user.click(await screen.findByRole('button', { name: 'Xóa kết quả đã công bố' }))
    await waitFor(() => expect(deleteVoteElection).toHaveBeenCalledWith('vote-1'))
    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining('Xóa vĩnh viễn kết quả đã công bố'),
    )
    expect(await screen.findByText('Chưa có đợt bình chọn')).toBeVisible()
  })

  it('admin chooses a runoff for a closed three-way tie', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections).mockResolvedValue([
      {
        ...election,
        status: 'closed',
        roundStatus: 'closed',
        decision: 'runoff_required',
        topCandidates: ['player-1', 'player-2', 'player-3'],
      },
    ])
    const user = userEvent.setup()
    render(<VotePage />)
    await user.click(await screen.findByRole('button', { name: 'Mở vòng phụ' }))
    await waitFor(() => expect(startVoteRunoff).toHaveBeenCalledWith('vote-1'))
  })

  it('shows tied leaders to admin before the runoff or joint winner decision', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections).mockResolvedValue([
      {
        ...election,
        status: 'closed',
        roundStatus: 'closed',
        decision: 'two_way_tie',
        topCandidates: ['player-1', 'player-2'],
      },
    ])
    render(<VotePage />)

    const leaders = await screen.findByText('Nhóm đồng dẫn đầu')
    const leaderCard = leaders.parentElement!
    expect(within(leaderCard).getByText('Minh')).toBeVisible()
    expect(within(leaderCard).getByText('Dương')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Mở vòng phụ' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Công bố đồng giải nhất' })).toBeVisible()
    expect(screen.queryByText(/\d+ phiếu/)).not.toBeInTheDocument()
  })

  it('places admin controls after voting and confirms cancellation without a reason', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections).mockResolvedValueOnce([election]).mockResolvedValue([])
    const prompt = vi.spyOn(window, 'prompt')
    const user = userEvent.setup()
    render(<VotePage />)

    const closeButton = await screen.findByRole('button', { name: 'Đóng vòng' })
    const cancelButton = screen.getByRole('button', { name: 'Hủy đợt bình chọn' })
    const createHeading = screen.getByRole('heading', { name: 'Tạo đợt bình chọn mới' })
    expect(
      closeButton.compareDocumentPosition(createHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(
      cancelButton.compareDocumentPosition(createHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    await user.click(cancelButton)
    await waitFor(() => expect(cancelVoteElection).toHaveBeenCalledWith('vote-1'))
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Hủy đợt'))
    expect(prompt).not.toHaveBeenCalled()
  })

  it('viewer không có nút xóa đợt đã hủy', async () => {
    vi.mocked(listVoteElections).mockResolvedValue([
      { ...election, status: 'cancelled', roundStatus: 'closed' },
    ])
    render(<VotePage />)
    expect(await screen.findByText('Đợt này đã hủy. Phiếu sẽ không được công bố.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Xóa đợt đã hủy' })).not.toBeInTheDocument()
  })

  it('admin xác nhận xóa đợt đã hủy và danh sách được cập nhật', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections)
      .mockResolvedValueOnce([{ ...election, status: 'cancelled', roundStatus: 'closed' }])
      .mockResolvedValue([])
    localStorage.setItem('football-ec-vote-session:vote-1', 'a'.repeat(64))
    const user = userEvent.setup()
    render(<VotePage />)
    await user.click(await screen.findByRole('button', { name: 'Xóa đợt đã hủy' }))
    await waitFor(() => expect(deleteVoteElection).toHaveBeenCalledWith('vote-1'))
    expect(await screen.findByText('Chưa có đợt bình chọn')).toBeVisible()
    expect(localStorage.getItem('football-ec-vote-session:vote-1')).toBeNull()
  })

  it('không xóa đợt khi admin hủy hộp xác nhận', async () => {
    vi.mocked(useAuth).mockReturnValue({ isAdmin: true, isConfigured: true } as ReturnType<
      typeof useAuth
    >)
    vi.mocked(listVoteElections).mockResolvedValue([
      { ...election, status: 'cancelled', roundStatus: 'closed' },
    ])
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const user = userEvent.setup()
    render(<VotePage />)
    await user.click(await screen.findByRole('button', { name: 'Xóa đợt đã hủy' }))
    expect(deleteVoteElection).not.toHaveBeenCalled()
  })
})
