import { Dices, House, Trophy, Users, Vote } from 'lucide-react'

export const navigation = [
  { label: 'Trang chủ', shortLabel: 'Trang chủ', to: '/', icon: House },
  { label: 'Thành viên', shortLabel: 'Cầu thủ', to: '/players', icon: Users },
  { label: 'Chia đội', shortLabel: 'Chia đội', to: '/draw', icon: Dices },
  { label: 'Bình chọn', shortLabel: 'Vote', to: '/vote', icon: Vote },
  { label: 'Lịch sử thi đấu', shortLabel: 'Kết quả', to: '/results', icon: Trophy },
] as const
