export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: {
      app_admins: {
        Row: { user_id: string; created_at: string }
        Insert: { user_id: string; created_at?: string }
        Update: { user_id?: string; created_at?: string }
        Relationships: []
      }
      players: {
        Row: {
          id: string
          name: string
          nickname: string | null
          seed: number
          primary_position: string
          secondary_positions: string[]
          is_active: boolean
          avatar_path: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          nickname?: string | null
          seed: number
          primary_position: string
          secondary_positions?: string[]
          is_active?: boolean
          avatar_path?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          name?: string
          nickname?: string | null
          seed?: number
          primary_position?: string
          secondary_positions?: string[]
          is_active?: boolean
          avatar_path?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      draw_sessions: {
        Row: {
          id: string
          title: string
          match_date: string
          team_count: number
          field_size: number
          status: 'draft' | 'published'
          created_by: string
          algorithm_version: string
          draw_seed: string
          created_at: string
          published_at: string | null
          team_scores: number[] | null
          team_rankings: number[] | null
        }
        Insert: {
          id?: string
          title: string
          match_date: string
          team_count: number
          field_size?: number
          status: 'draft' | 'published'
          created_by: string
          algorithm_version: string
          draw_seed: string
          created_at?: string
          published_at?: string | null
          team_scores?: number[] | null
          team_rankings?: number[] | null
        }
        Update: {
          title?: string
          match_date?: string
          team_count?: number
          status?: 'draft' | 'published'
          algorithm_version?: string
          draw_seed?: string
          published_at?: string | null
          team_scores?: number[] | null
          team_rankings?: number[] | null
        }
        Relationships: []
      }
      draw_assignments: {
        Row: {
          id: string
          session_id: string
          player_id: string
          team_index: number
          is_starting: boolean
          reveal_order: number
          player_name_snapshot: string
          seed_snapshot: number
          position_snapshot: string
          secondary_positions_snapshot: string[]
          avatar_path_snapshot: string | null
        }
        Insert: {
          id?: string
          session_id: string
          player_id: string
          team_index: number
          is_starting?: boolean
          reveal_order: number
          player_name_snapshot: string
          seed_snapshot: number
          position_snapshot: string
          secondary_positions_snapshot?: string[]
          avatar_path_snapshot?: string | null
        }
        Update: never
        Relationships: []
      }
      live_draw_state: {
        Row: {
          id: number
          state: Json
          updated_by: string | null
          updated_at: string
        }
        Insert: {
          id?: number
          state?: Json
          updated_by?: string | null
          updated_at?: string
        }
        Update: {
          state?: Json
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      get_vote_elections: { Args: Record<PropertyKey, never>; Returns: Json }
      get_vote_session: { Args: { p_election_id: string; p_token: string }; Returns: Json }
      create_vote_election: {
        Args: { p_title: string; p_candidate_ids: string[]; p_target_votes: number | null }
        Returns: string
      }
      open_vote_election: { Args: { p_election_id: string }; Returns: string }
      close_vote_round: {
        Args: { p_election_id: string; p_reason?: string | null }
        Returns: boolean
      }
      reopen_vote_round: { Args: { p_election_id: string }; Returns: boolean }
      start_vote_runoff: { Args: { p_election_id: string }; Returns: string }
      publish_vote_election: {
        Args: { p_election_id: string; p_joint?: boolean }
        Returns: boolean
      }
      reset_vote_claim: {
        Args: { p_election_id: string; p_player_id: string }
        Returns: boolean
      }
      cancel_vote_election: {
        Args: { p_election_id: string; p_reason?: string | null }
        Returns: boolean
      }
      delete_vote_election: { Args: { p_election_id: string }; Returns: boolean }
      claim_vote_identity: {
        Args: { p_election_id: string; p_player_id: string }
        Returns: string
      }
      cast_vote: {
        Args: {
          p_election_id: string
          p_round_id: string
          p_token: string
          p_candidate_player_id: string
        }
        Returns: boolean
      }
      is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      delete_published_draw: {
        Args: { p_session_id: string }
        Returns: boolean
      }
      publish_draw: {
        Args: {
          p_title: string
          p_match_date: string
          p_team_count: number
          p_algorithm_version: string
          p_draw_seed: string
          p_assignments: Json
        }
        Returns: string
      }
      set_published_draw_result: {
        Args: {
          p_session_id: string
          p_team_scores: number[] | null
          p_team_rankings: number[] | null
        }
        Returns: boolean
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
