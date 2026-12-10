export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      announcements: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          draw_id: string | null
          hidden: boolean
          id: string
          message: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          draw_id?: string | null
          hidden?: boolean
          id?: string
          message: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          draw_id?: string | null
          hidden?: boolean
          id?: string
          message?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcements_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "announcements_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      app_admin_emails: {
        Row: {
          email: string
        }
        ComputedFields: never
        Insert: {
          email: string
        }
        Update: {
          email?: string
        }
        Relationships: []
      }
      app_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      asps_admins: {
        Row: {
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
        }
        Relationships: []
      }
      asps_points_scale: {
        Row: {
          band: number
          category: Database["public"]["Enums"]["asps_category"]
          points: number
          rank: number
        }
        ComputedFields: never
        Insert: {
          band: number
          category: Database["public"]["Enums"]["asps_category"]
          points: number
          rank: number
        }
        Update: {
          band?: number
          category?: Database["public"]["Enums"]["asps_category"]
          points?: number
          rank?: number
        }
        Relationships: []
      }
      club_members: {
        Row: {
          club_id: string
          created_at: string
          role: Database["public"]["Enums"]["club_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          club_id: string
          created_at?: string
          role?: Database["public"]["Enums"]["club_role"]
          user_id: string
        }
        Update: {
          club_id?: string
          created_at?: string
          role?: Database["public"]["Enums"]["club_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "club_members_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      clubs: {
        Row: {
          address: string | null
          city: string
          created_at: string
          description: string | null
          email: string | null
          id: string
          name: string
          phone: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          city?: string
          created_at?: string
          description?: string | null
          email?: string | null
          id?: string
          name: string
          phone?: string | null
        }
        Update: {
          address?: string | null
          city?: string
          created_at?: string
          description?: string | null
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
        }
        Relationships: []
      }
      courts: {
        Row: {
          created_at: string
          id: string
          name: string
          position: number
          sponsor_id: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          position?: number
          sponsor_id?: string | null
          tournament_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          position?: number
          sponsor_id?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "courts_sponsor_fkey"
            columns: ["tournament_id", "sponsor_id"]
            isOneToOne: false
            referencedRelation: "tournament_sponsors"
            referencedColumns: ["tournament_id", "id"]
          },
          {
            foreignKeyName: "courts_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      draw_phase_formats: {
        Row: {
          bracket: string
          draw_id: string
          phase: Database["public"]["Enums"]["draw_phase"]
          score_format: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          bracket?: string
          draw_id: string
          phase: Database["public"]["Enums"]["draw_phase"]
          score_format: NonNullable<Json>
        }
        Update: {
          bracket?: string
          draw_id?: string
          phase?: Database["public"]["Enums"]["draw_phase"]
          score_format?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "draw_phase_formats_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
        ]
      }
      draws: {
        Row: {
          consolation: string
          created_at: string
          ends_on: string
          entry_fee: number | null
          entry_fee_per: string
          golden_point: boolean
          id: string
          kind: Database["public"]["Enums"]["draw_kind"]
          match_margin_minutes: number
          match_minutes: number
          name: string
          points_per_draw: number
          points_per_loss: number
          points_per_win: number
          pool_count: number
          qualified_count: number
          registration_closes_at: string | null
          registration_link: boolean
          registration_manual: boolean
          registration_open: boolean
          standing_rules: Json | null
          starts_on: string
          team_count: number
          teams_public: boolean
          tournament_id: string
          updated_at: string
          waitlist_auto_accept: boolean
        }
        ComputedFields: never
        Insert: {
          consolation?: string
          created_at?: string
          ends_on: string
          entry_fee?: number | null
          entry_fee_per?: string
          golden_point?: boolean
          id?: string
          kind: Database["public"]["Enums"]["draw_kind"]
          match_margin_minutes?: number
          match_minutes?: number
          name: string
          points_per_draw?: number
          points_per_loss?: number
          points_per_win?: number
          pool_count?: number
          qualified_count: number
          registration_closes_at?: string | null
          registration_link?: boolean
          registration_manual?: boolean
          registration_open?: boolean
          standing_rules?: Json | null
          starts_on: string
          team_count: number
          teams_public?: boolean
          tournament_id: string
          updated_at?: string
          waitlist_auto_accept?: boolean
        }
        Update: {
          consolation?: string
          created_at?: string
          ends_on?: string
          entry_fee?: number | null
          entry_fee_per?: string
          golden_point?: boolean
          id?: string
          kind?: Database["public"]["Enums"]["draw_kind"]
          match_margin_minutes?: number
          match_minutes?: number
          name?: string
          points_per_draw?: number
          points_per_loss?: number
          points_per_win?: number
          pool_count?: number
          qualified_count?: number
          registration_closes_at?: string | null
          registration_link?: boolean
          registration_manual?: boolean
          registration_open?: boolean
          standing_rules?: Json | null
          starts_on?: string
          team_count?: number
          teams_public?: boolean
          tournament_id?: string
          updated_at?: string
          waitlist_auto_accept?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "draws_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          context: NonNullable<Json>
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["feedback_kind"]
          message: string
          notified_at: string | null
          replied_at: string | null
          reply: string | null
          reply_by_email: boolean
          screenshot_path: string | null
          status: Database["public"]["Enums"]["feedback_status"]
          updated_at: string
          user_id: string | null
          feedback_admin_row: Json | null
        }
        ComputedFields: "feedback_admin_row"
        Insert: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["feedback_kind"]
          message: string
          notified_at?: string | null
          replied_at?: string | null
          reply?: string | null
          reply_by_email?: boolean
          screenshot_path?: string | null
          status?: Database["public"]["Enums"]["feedback_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          context?: NonNullable<Json>
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["feedback_kind"]
          message?: string
          notified_at?: string | null
          replied_at?: string | null
          reply?: string | null
          reply_by_email?: boolean
          screenshot_path?: string | null
          status?: Database["public"]["Enums"]["feedback_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      gallery_reminders: {
        Row: {
          created_at: string
          sent_at: string | null
          tournament_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          sent_at?: string | null
          tournament_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          sent_at?: string | null
          tournament_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "gallery_reminders_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_registration_attempts: {
        Row: {
          actor: string
          created_at: string
          id: number
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          id?: never
        }
        Update: {
          actor?: string
          created_at?: string
          id?: never
        }
        Relationships: []
      }
      match_authors: {
        Row: {
          live_at: string | null
          live_by: string | null
          match_id: string
          score_at: string | null
          score_by: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          live_at?: string | null
          live_by?: string | null
          match_id: string
          score_at?: string | null
          score_by?: string | null
          tournament_id: string
        }
        Update: {
          live_at?: string | null
          live_by?: string | null
          match_id?: string
          score_at?: string | null
          score_by?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_authors_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_authors_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      match_calls: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          kind: string
          match_id: string
          number: number
          scheduled_at: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          kind: string
          match_id: string
          number?: number
          scheduled_at?: string | null
          tournament_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          kind?: string
          match_id?: string
          number?: number
          scheduled_at?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_calls_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_calls_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      match_live: {
        Row: {
          device: string | null
          draw_id: string
          events: NonNullable<Json>
          match_id: string
          removed: NonNullable<Json>
          revision: number
          tournament_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          device?: string | null
          draw_id: string
          events?: NonNullable<Json>
          match_id: string
          removed?: NonNullable<Json>
          revision?: number
          tournament_id: string
          updated_at?: string
        }
        Update: {
          device?: string | null
          draw_id?: string
          events?: NonNullable<Json>
          match_id?: string
          removed?: NonNullable<Json>
          revision?: number
          tournament_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_live_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_live_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_live_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      match_reaction_counts: {
        Row: {
          count: number
          draw_id: string
          emoji: string
          match_id: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          draw_id: string
          emoji: string
          match_id: string
          tournament_id: string
        }
        Update: {
          count?: number
          draw_id?: string
          emoji?: string
          match_id?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "match_reaction_counts_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_reaction_counts_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_reaction_counts_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      match_reaction_marks: {
        Row: {
          actor: string
          emoji: string
          last_at: string
          match_id: string
          total: number
        }
        ComputedFields: never
        Insert: {
          actor: string
          emoji: string
          last_at?: string
          match_id: string
          total?: number
        }
        Update: {
          actor?: string
          emoji?: string
          last_at?: string
          match_id?: string
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "match_reaction_marks_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
        ]
      }
      match_score_reports: {
        Row: {
          created_at: string
          finish: string
          match_id: string
          reported_by: string | null
          responded_at: string | null
          responded_by: string | null
          score: Json | null
          status: string
          team_id: string
          updated_at: string
          winner: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          finish: string
          match_id: string
          reported_by?: string | null
          responded_at?: string | null
          responded_by?: string | null
          score?: Json | null
          status?: string
          team_id: string
          updated_at?: string
          winner?: string | null
        }
        Update: {
          created_at?: string
          finish?: string
          match_id?: string
          reported_by?: string | null
          responded_at?: string | null
          responded_by?: string | null
          score?: Json | null
          status?: string
          team_id?: string
          updated_at?: string
          winner?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "match_score_reports_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: true
            referencedRelation: "matches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_score_reports_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "match_score_reports_winner_fkey"
            columns: ["winner"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      matches: {
        Row: {
          bracket: string
          court_id: string | null
          created_at: string
          draw_id: string
          duration_minutes: number | null
          finish: string | null
          id: string
          number: number
          phase: Database["public"]["Enums"]["draw_phase"]
          pool_id: string | null
          round: number | null
          score: Json | null
          scored_at: string | null
          scored_by: string | null
          slot: number
          source_a: Json | null
          source_b: Json | null
          started_at: string | null
          starts_at: string | null
          status: Database["public"]["Enums"]["match_status"]
          team_a: string | null
          team_b: string | null
          updated_at: string
          winner: string | null
        }
        ComputedFields: never
        Insert: {
          bracket?: string
          court_id?: string | null
          created_at?: string
          draw_id: string
          duration_minutes?: number | null
          finish?: string | null
          id?: string
          number: number
          phase: Database["public"]["Enums"]["draw_phase"]
          pool_id?: string | null
          round?: number | null
          score?: Json | null
          scored_at?: string | null
          scored_by?: string | null
          slot: number
          source_a?: Json | null
          source_b?: Json | null
          started_at?: string | null
          starts_at?: string | null
          status?: Database["public"]["Enums"]["match_status"]
          team_a?: string | null
          team_b?: string | null
          updated_at?: string
          winner?: string | null
        }
        Update: {
          bracket?: string
          court_id?: string | null
          created_at?: string
          draw_id?: string
          duration_minutes?: number | null
          finish?: string | null
          id?: string
          number?: number
          phase?: Database["public"]["Enums"]["draw_phase"]
          pool_id?: string | null
          round?: number | null
          score?: Json | null
          scored_at?: string | null
          scored_by?: string | null
          slot?: number
          source_a?: Json | null
          source_b?: Json | null
          started_at?: string | null
          starts_at?: string | null
          status?: Database["public"]["Enums"]["match_status"]
          team_a?: string | null
          team_b?: string | null
          updated_at?: string
          winner?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "matches_court_id_fkey"
            columns: ["court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_phase_format_fkey"
            columns: ["draw_id", "bracket", "phase"]
            isOneToOne: false
            referencedRelation: "draw_phase_formats"
            referencedColumns: ["draw_id", "bracket", "phase"]
          },
          {
            foreignKeyName: "matches_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_team_a_fkey"
            columns: ["team_a"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_team_b_fkey"
            columns: ["team_b"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "matches_winner_fkey"
            columns: ["winner"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_deliveries: {
        Row: {
          announcement_id: string | null
          body: string | null
          call_id: string | null
          channel: string
          created_at: string
          data: Json | null
          email_request: number | null
          email_secret: string | null
          error: string | null
          id: string
          label: string
          locale: string | null
          payment_receipt_id: string | null
          payment_reminder_id: string | null
          push_request: number | null
          push_tokens: string[] | null
          reason: string | null
          status: string
          team_id: string | null
          title: string | null
          tournament_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          announcement_id?: string | null
          body?: string | null
          call_id?: string | null
          channel: string
          created_at?: string
          data?: Json | null
          email_request?: number | null
          email_secret?: string | null
          error?: string | null
          id?: string
          label: string
          locale?: string | null
          payment_receipt_id?: string | null
          payment_reminder_id?: string | null
          push_request?: number | null
          push_tokens?: string[] | null
          reason?: string | null
          status: string
          team_id?: string | null
          title?: string | null
          tournament_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          announcement_id?: string | null
          body?: string | null
          call_id?: string | null
          channel?: string
          created_at?: string
          data?: Json | null
          email_request?: number | null
          email_secret?: string | null
          error?: string | null
          id?: string
          label?: string
          locale?: string | null
          payment_receipt_id?: string | null
          payment_reminder_id?: string | null
          push_request?: number | null
          push_tokens?: string[] | null
          reason?: string | null
          status?: string
          team_id?: string | null
          title?: string | null
          tournament_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notification_deliveries_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "announcements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_deliveries_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "match_calls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_deliveries_payment_receipt_id_fkey"
            columns: ["payment_receipt_id"]
            isOneToOne: false
            referencedRelation: "payment_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_deliveries_payment_reminder_id_fkey"
            columns: ["payment_reminder_id"]
            isOneToOne: false
            referencedRelation: "payment_reminders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_deliveries_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_deliveries_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_receipts: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          kind: string
          payment_id: string
          receipt_number: string
          team_id: string | null
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          kind: string
          payment_id: string
          receipt_number: string
          team_id?: string | null
          tournament_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          kind?: string
          payment_id?: string
          receipt_number?: string
          team_id?: string | null
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_receipts_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_receipts_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_receipts_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_reminder_optouts: {
        Row: {
          created_at: string
          team_id: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          team_id: string
          tournament_id: string
        }
        Update: {
          created_at?: string
          team_id?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_reminder_optouts_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_reminder_optouts_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_reminders: {
        Row: {
          channel: string
          created_at: string
          created_by: string | null
          created_by_name: string | null
          currency: string
          deadline: string | null
          draw_label: string | null
          due: number
          id: string
          instructions: string | null
          kind: string
          message: string | null
          paid: number
          remaining: number
          team_id: string | null
          team_label: string
          tournament_id: string
          unsubscribe_hash: string | null
        }
        ComputedFields: never
        Insert: {
          channel: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          currency: string
          deadline?: string | null
          draw_label?: string | null
          due: number
          id?: string
          instructions?: string | null
          kind: string
          message?: string | null
          paid: number
          remaining: number
          team_id?: string | null
          team_label: string
          tournament_id: string
          unsubscribe_hash?: string | null
        }
        Update: {
          channel?: string
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          currency?: string
          deadline?: string | null
          draw_label?: string | null
          due?: number
          id?: string
          instructions?: string | null
          kind?: string
          message?: string | null
          paid?: number
          remaining?: number
          team_id?: string | null
          team_label?: string
          tournament_id?: string
          unsubscribe_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_reminders_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_reminders_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by_name: string | null
          created_at: string
          created_by: string | null
          created_by_name: string | null
          draw_id: string | null
          draw_label: string
          id: string
          method: string
          note: string | null
          paid_on: string
          receipt_number: string
          team_id: string | null
          team_label: string
          tournament_id: string
          updated_at: string
          updated_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by_name?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          draw_id?: string | null
          draw_label: string
          id?: string
          method: string
          note?: string | null
          paid_on?: string
          receipt_number: string
          team_id?: string | null
          team_label: string
          tournament_id: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Update: {
          amount?: number
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by_name?: string | null
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          draw_id?: string | null
          draw_label?: string
          id?: string
          method?: string
          note?: string | null
          paid_on?: string
          receipt_number?: string
          team_id?: string | null
          team_label?: string
          tournament_id?: string
          updated_at?: string
          updated_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      player_claims: {
        Row: {
          created_at: string
          id: string
          message: string | null
          player_id: string
          profile_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["claim_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          message?: string | null
          player_id: string
          profile_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["claim_status"]
        }
        Update: {
          created_at?: string
          id?: string
          message?: string | null
          player_id?: string
          profile_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["claim_status"]
        }
        Relationships: [
          {
            foreignKeyName: "player_claims_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "ranked_players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "player_claims_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pool_teams: {
        Row: {
          pool_id: string
          position: number
          team_id: string
        }
        ComputedFields: never
        Insert: {
          pool_id: string
          position: number
          team_id: string
        }
        Update: {
          pool_id?: string
          position?: number
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pool_teams_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "pools"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pool_teams_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      pools: {
        Row: {
          created_at: string
          draw_id: string
          id: string
          name: string
          position: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          draw_id: string
          id?: string
          name: string
          position: number
        }
        Update: {
          created_at?: string
          draw_id?: string
          id?: string
          name?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "pools_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
        ]
      }
      predictions: {
        Row: {
          created_at: string
          draw_id: string
          picks: NonNullable<Json>
          submitted_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          draw_id: string
          picks: NonNullable<Json>
          submitted_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          draw_id?: string
          picks?: NonNullable<Json>
          submitted_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "predictions_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string
          id: string
          locale: string
          notify_email: boolean
          notify_push: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name: string
          id: string
          locale?: string
          notify_email?: boolean
          notify_push?: boolean
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string
          id?: string
          locale?: string
          notify_email?: boolean
          notify_push?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      push_tokens: {
        Row: {
          created_at: string
          device_name: string | null
          platform: string
          token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device_name?: string | null
          platform: string
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          device_name?: string | null
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ranked_players: {
        Row: {
          club: string | null
          created_at: string
          full_name: string
          id: string
          license_season: number | null
          linked_at: string | null
          name_key: string | null
          profile_id: string | null
          sex: Database["public"]["Enums"]["ranking_gender"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          club?: string | null
          created_at?: string
          full_name: string
          id?: string
          license_season?: number | null
          linked_at?: string | null
          name_key?: never
          profile_id?: string | null
          sex: Database["public"]["Enums"]["ranking_gender"]
          updated_at?: string
        }
        Update: {
          club?: string | null
          created_at?: string
          full_name?: string
          id?: string
          license_season?: number | null
          linked_at?: string | null
          name_key?: never
          profile_id?: string | null
          sex?: Database["public"]["Enums"]["ranking_gender"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ranked_players_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ranking_editions: {
        Row: {
          as_of: string
          gender: Database["public"]["Enums"]["ranking_gender"]
          id: string
          label: string
          notes: string | null
          published_at: string
          published_by: string | null
          source: Database["public"]["Enums"]["ranking_source"]
        }
        ComputedFields: never
        Insert: {
          as_of: string
          gender: Database["public"]["Enums"]["ranking_gender"]
          id?: string
          label: string
          notes?: string | null
          published_at?: string
          published_by?: string | null
          source: Database["public"]["Enums"]["ranking_source"]
        }
        Update: {
          as_of?: string
          gender?: Database["public"]["Enums"]["ranking_gender"]
          id?: string
          label?: string
          notes?: string | null
          published_at?: string
          published_by?: string | null
          source?: Database["public"]["Enums"]["ranking_source"]
        }
        Relationships: []
      }
      ranking_entries: {
        Row: {
          edition_id: string
          player_id: string
          points: number
          rank: number
          tournaments_played: number
        }
        ComputedFields: never
        Insert: {
          edition_id: string
          player_id: string
          points: number
          rank: number
          tournaments_played?: number
        }
        Update: {
          edition_id?: string
          player_id?: string
          points?: number
          rank?: number
          tournaments_played?: number
        }
        Relationships: [
          {
            foreignKeyName: "ranking_entries_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "current_ranking"
            referencedColumns: ["edition_id"]
          },
          {
            foreignKeyName: "ranking_entries_edition_id_fkey"
            columns: ["edition_id"]
            isOneToOne: false
            referencedRelation: "ranking_editions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ranking_entries_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "ranked_players"
            referencedColumns: ["id"]
          },
        ]
      }
      ranking_results: {
        Row: {
          player_id: string
          points: number
          rank_from: number
          rank_to: number
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          player_id: string
          points: number
          rank_from: number
          rank_to: number
          tournament_id: string
        }
        Update: {
          player_id?: string
          points?: number
          rank_from?: number
          rank_to?: number
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ranking_results_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "ranked_players"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ranking_results_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "ranking_tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      ranking_tournaments: {
        Row: {
          category: Database["public"]["Enums"]["asps_category"]
          club_id: string | null
          created_at: string
          created_by: string | null
          draw_id: string | null
          ends_on: string
          gender: Database["public"]["Enums"]["ranking_gender"]
          id: string
          name: string
          pairs_count: number
          starts_on: string
          status: Database["public"]["Enums"]["ranking_tournament_status"]
          submitted_at: string | null
          validated_at: string | null
          validated_by: string | null
        }
        ComputedFields: never
        Insert: {
          category: Database["public"]["Enums"]["asps_category"]
          club_id?: string | null
          created_at?: string
          created_by?: string | null
          draw_id?: string | null
          ends_on: string
          gender: Database["public"]["Enums"]["ranking_gender"]
          id?: string
          name: string
          pairs_count: number
          starts_on: string
          status?: Database["public"]["Enums"]["ranking_tournament_status"]
          submitted_at?: string | null
          validated_at?: string | null
          validated_by?: string | null
        }
        Update: {
          category?: Database["public"]["Enums"]["asps_category"]
          club_id?: string | null
          created_at?: string
          created_by?: string | null
          draw_id?: string | null
          ends_on?: string
          gender?: Database["public"]["Enums"]["ranking_gender"]
          id?: string
          name?: string
          pairs_count?: number
          starts_on?: string
          status?: Database["public"]["Enums"]["ranking_tournament_status"]
          submitted_at?: string | null
          validated_at?: string | null
          validated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ranking_tournaments_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ranking_tournaments_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: true
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
        ]
      }
      registration_notifications: {
        Row: {
          created_at: string
          decision: Database["public"]["Enums"]["team_status"]
          draw_id: string
          id: string
          sent_at: string | null
          team_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decision: Database["public"]["Enums"]["team_status"]
          draw_id: string
          id?: string
          sent_at?: string | null
          team_id: string
        }
        Update: {
          created_at?: string
          decision?: Database["public"]["Enums"]["team_status"]
          draw_id?: string
          id?: string
          sent_at?: string | null
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "registration_notifications_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "registration_notifications_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_contacts: {
        Row: {
          cancel_token_hash: string | null
          created_at: string
          draw_id: string
          email: string | null
          erased_at: string | null
          linked_at: string | null
          locale: string
          mail_token: string | null
          mail_token_expires_at: string | null
          phone: string | null
          team_id: string
          terms_accepted_at: string | null
        }
        ComputedFields: never
        Insert: {
          cancel_token_hash?: string | null
          created_at?: string
          draw_id: string
          email?: string | null
          erased_at?: string | null
          linked_at?: string | null
          locale?: string
          mail_token?: string | null
          mail_token_expires_at?: string | null
          phone?: string | null
          team_id: string
          terms_accepted_at?: string | null
        }
        Update: {
          cancel_token_hash?: string | null
          created_at?: string
          draw_id?: string
          email?: string | null
          erased_at?: string | null
          linked_at?: string | null
          locale?: string
          mail_token?: string | null
          mail_token_expires_at?: string | null
          phone?: string | null
          team_id?: string
          terms_accepted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "team_contacts_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_contacts_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      team_link_attempts: {
        Row: {
          actor: string
          created_at: string
          id: number
          link_id: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          created_at?: string
          id?: never
          link_id: string
        }
        Update: {
          actor?: string
          created_at?: string
          id?: never
          link_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_link_attempts_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "tournament_links"
            referencedColumns: ["id"]
          },
        ]
      }
      team_payment_waivers: {
        Row: {
          team_id: string
          tournament_id: string
          updated_at: string
          waived: boolean
          waived_by: string | null
          waived_by_name: string | null
        }
        ComputedFields: never
        Insert: {
          team_id: string
          tournament_id: string
          updated_at?: string
          waived?: boolean
          waived_by?: string | null
          waived_by_name?: string | null
        }
        Update: {
          team_id?: string
          tournament_id?: string
          updated_at?: string
          waived?: boolean
          waived_by?: string | null
          waived_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "team_payment_waivers_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: true
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_payment_waivers_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      team_players: {
        Row: {
          full_name: string
          id: string
          seed: number | null
          slot: number
          team_id: string
        }
        ComputedFields: never
        Insert: {
          full_name: string
          id?: string
          seed?: number | null
          slot: number
          team_id: string
        }
        Update: {
          full_name?: string
          id?: string
          seed?: number | null
          slot?: number
          team_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_players_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          confirmed_at: string | null
          contact_phone: string | null
          created_at: string
          draw_id: string
          id: string
          name: string | null
          position: number
          promoted_at: string | null
          registered_by: string | null
          seed: number | null
          status: Database["public"]["Enums"]["team_status"]
          updated_at: string
          waitlist_position: number | null
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          contact_phone?: string | null
          created_at?: string
          draw_id: string
          id?: string
          name?: string | null
          position: number
          promoted_at?: string | null
          registered_by?: string | null
          seed?: number | null
          status?: Database["public"]["Enums"]["team_status"]
          updated_at?: string
          waitlist_position?: number | null
        }
        Update: {
          confirmed_at?: string | null
          contact_phone?: string | null
          created_at?: string
          draw_id?: string
          id?: string
          name?: string | null
          position?: number
          promoted_at?: string | null
          registered_by?: string | null
          seed?: number | null
          status?: Database["public"]["Enums"]["team_status"]
          updated_at?: string
          waitlist_position?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "teams_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_days: {
        Row: {
          day: string
          first_match_at: string
          last_match_at: string
          tournament_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          first_match_at?: string
          last_match_at?: string
          tournament_id: string
        }
        Update: {
          day?: string
          first_match_at?: string
          last_match_at?: string
          tournament_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_days_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_follows: {
        Row: {
          created_at: string
          tournament_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          tournament_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          tournament_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_follows_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_links: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          pin_nonce: string
          pin_required: boolean
          regenerated_at: string | null
          role: Database["public"]["Enums"]["member_role"]
          token_hash: string
          token_nonce: string
          tournament_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          pin_nonce?: string
          pin_required?: boolean
          regenerated_at?: string | null
          role: Database["public"]["Enums"]["member_role"]
          token_hash: string
          token_nonce?: string
          tournament_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          pin_nonce?: string
          pin_required?: boolean
          regenerated_at?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          token_hash?: string
          token_nonce?: string
          tournament_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_links_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_members: {
        Row: {
          created_at: string
          device: string | null
          display_name: string | null
          joined_at: string | null
          joined_via_link: boolean
          link_id: string | null
          role: Database["public"]["Enums"]["member_role"]
          tournament_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          device?: string | null
          display_name?: string | null
          joined_at?: string | null
          joined_via_link?: boolean
          link_id?: string | null
          role: Database["public"]["Enums"]["member_role"]
          tournament_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          device?: string | null
          display_name?: string | null
          joined_at?: string | null
          joined_via_link?: boolean
          link_id?: string | null
          role?: Database["public"]["Enums"]["member_role"]
          tournament_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_members_link_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "tournament_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tournament_members_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_photo_reports: {
        Row: {
          created_at: string
          photo_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          photo_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          photo_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tournament_photo_reports_photo_id_fkey"
            columns: ["photo_id"]
            isOneToOne: false
            referencedRelation: "tournament_photos"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_photos: {
        Row: {
          author_id: string | null
          by_team: boolean
          bytes: number
          created_at: string
          height: number
          id: string
          published_at: string | null
          status: string
          tournament_id: string
          width: number
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          by_team?: boolean
          bytes: number
          created_at?: string
          height: number
          id?: string
          published_at?: string | null
          status?: string
          tournament_id: string
          width: number
        }
        Update: {
          author_id?: string | null
          by_team?: boolean
          bytes?: number
          created_at?: string
          height?: number
          id?: string
          published_at?: string | null
          status?: string
          tournament_id?: string
          width?: number
        }
        Relationships: [
          {
            foreignKeyName: "tournament_photos_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournament_sponsors: {
        Row: {
          created_at: string
          id: string
          is_main: boolean
          logo_height: number | null
          logo_path: string | null
          logo_width: number | null
          name: string
          position: number
          tournament_id: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_main?: boolean
          logo_height?: number | null
          logo_path?: string | null
          logo_width?: number | null
          name: string
          position?: number
          tournament_id: string
          url?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_main?: boolean
          logo_height?: number | null
          logo_path?: string | null
          logo_width?: number | null
          name?: string
          position?: number
          tournament_id?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tournament_sponsors_tournament_id_fkey"
            columns: ["tournament_id"]
            isOneToOne: false
            referencedRelation: "tournaments"
            referencedColumns: ["id"]
          },
        ]
      }
      tournaments: {
        Row: {
          call_email_fallback: boolean
          call_reminder_minutes: number | null
          city: string
          club_id: string | null
          created_at: string
          currency: string
          default_match_minutes: number
          display_settings: NonNullable<Json>
          ends_on: string
          gallery: NonNullable<Json>
          id: string
          media: NonNullable<Json>
          name: string
          organizer_name: string | null
          owner_id: string
          payment_auto_reminders: string[]
          payment_deadline: string | null
          payment_instructions: string | null
          payment_receipts_default: boolean
          player_score_entry: boolean
          predictions: NonNullable<Json>
          public_page: NonNullable<Json>
          public_slug: string
          sponsor_display: NonNullable<Json>
          sport: Database["public"]["Enums"]["sport"]
          starts_on: string
          status: Database["public"]["Enums"]["tournament_status"]
          updated_at: string
          venue: string
          visibility: Database["public"]["Enums"]["tournament_visibility"]
        }
        ComputedFields: never
        Insert: {
          call_email_fallback?: boolean
          call_reminder_minutes?: number | null
          city: string
          club_id?: string | null
          created_at?: string
          currency?: string
          default_match_minutes?: number
          display_settings?: NonNullable<Json>
          ends_on: string
          gallery?: NonNullable<Json>
          id?: string
          media?: NonNullable<Json>
          name: string
          organizer_name?: string | null
          owner_id?: string
          payment_auto_reminders?: string[]
          payment_deadline?: string | null
          payment_instructions?: string | null
          payment_receipts_default?: boolean
          player_score_entry?: boolean
          predictions?: NonNullable<Json>
          public_page?: NonNullable<Json>
          public_slug?: string
          sponsor_display?: NonNullable<Json>
          sport: Database["public"]["Enums"]["sport"]
          starts_on: string
          status?: Database["public"]["Enums"]["tournament_status"]
          updated_at?: string
          venue: string
          visibility?: Database["public"]["Enums"]["tournament_visibility"]
        }
        Update: {
          call_email_fallback?: boolean
          call_reminder_minutes?: number | null
          city?: string
          club_id?: string | null
          created_at?: string
          currency?: string
          default_match_minutes?: number
          display_settings?: NonNullable<Json>
          ends_on?: string
          gallery?: NonNullable<Json>
          id?: string
          media?: NonNullable<Json>
          name?: string
          organizer_name?: string | null
          owner_id?: string
          payment_auto_reminders?: string[]
          payment_deadline?: string | null
          payment_instructions?: string | null
          payment_receipts_default?: boolean
          player_score_entry?: boolean
          predictions?: NonNullable<Json>
          public_page?: NonNullable<Json>
          public_slug?: string
          sponsor_display?: NonNullable<Json>
          sport?: Database["public"]["Enums"]["sport"]
          starts_on?: string
          status?: Database["public"]["Enums"]["tournament_status"]
          updated_at?: string
          venue?: string
          visibility?: Database["public"]["Enums"]["tournament_visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "tournaments_club_id_fkey"
            columns: ["club_id"]
            isOneToOne: false
            referencedRelation: "clubs"
            referencedColumns: ["id"]
          },
        ]
      }
      waitlist_notifications: {
        Row: {
          created_at: string
          draw_id: string
          id: string
          sent_at: string | null
          status: Database["public"]["Enums"]["team_status"]
          team_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          draw_id: string
          id?: string
          sent_at?: string | null
          status: Database["public"]["Enums"]["team_status"]
          team_id: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          draw_id?: string
          id?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["team_status"]
          team_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "waitlist_notifications_draw_id_fkey"
            columns: ["draw_id"]
            isOneToOne: false
            referencedRelation: "draws"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "waitlist_notifications_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      current_ranking: {
        Row: {
          as_of: string | null
          club: string | null
          edition_id: string | null
          full_name: string | null
          gender: Database["public"]["Enums"]["ranking_gender"] | null
          has_account: boolean | null
          label: string | null
          player_id: string | null
          points: number | null
          previous_points: number | null
          previous_rank: number | null
          rank: number | null
          sex: Database["public"]["Enums"]["ranking_gender"] | null
          tournaments_played: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "ranking_entries_player_id_fkey"
            columns: ["player_id"]
            isOneToOne: false
            referencedRelation: "ranked_players"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      account_deletion_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      add_waitlist_team: {
        Args: {
          p_draw_id: string
          p_name: string
          p_players: Json
          p_seed: number
        }
        Returns: string
      }
      admin_list_feedback: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_update_feedback: {
        Args: {
          p_id: string
          p_reply: string
          p_status: Database["public"]["Enums"]["feedback_status"]
        }
        Returns: Json
      }
      apply_match_result: {
        Args: {
          p_finish: string
          p_match_id: string
          p_score: Json
          p_winner: string
        }
        Returns: undefined
      }
      asps_pair_band: { Args: { p_pairs: number }; Returns: number }
      asps_points: {
        Args: {
          p_category: Database["public"]["Enums"]["asps_category"]
          p_pairs: number
          p_rank: number
        }
        Returns: number
      }
      assign_tournament_club: {
        Args: { p_club: string; p_tournament: string }
        Returns: undefined
      }
      call_match: { Args: { p_match_id: string }; Returns: Json }
      can_delete_tournament_photo: {
        Args: { p_name: string }
        Returns: boolean
      }
      can_edit_draw: { Args: { p_draw_id: string }; Returns: boolean }
      can_manage_tournament_media: {
        Args: { p_name: string }
        Returns: boolean
      }
      can_read_draw: { Args: { p_draw_id: string }; Returns: boolean }
      can_read_draw_teams: { Args: { p_draw_id: string }; Returns: boolean }
      can_read_tournament_photo: { Args: { p_name: string }; Returns: boolean }
      can_score_match: { Args: { p_match_id: string }; Returns: boolean }
      can_upload_tournament_photo: {
        Args: { p_name: string }
        Returns: boolean
      }
      cancel_guest_registration: { Args: { p_token: string }; Returns: Json }
      cancel_payment: {
        Args: { p_payment_id: string; p_reason?: string }
        Returns: undefined
      }
      check_match_result: {
        Args: {
          p_finish: string
          p_match_id: string
          p_score: Json
          p_winner: string
        }
        Returns: string
      }
      check_prediction_picks: {
        Args: { p_draw_id: string; p_picks: Json }
        Returns: boolean
      }
      claim_guest_registrations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      claim_player: {
        Args: { p_message?: string; p_player: string }
        Returns: string
      }
      cleanup_anonymous_users: {
        Args: { p_grace_days?: number }
        Returns: number
      }
      clear_draw_generation: { Args: { p_draw_id: string }; Returns: undefined }
      clear_match_result: { Args: { p_match_id: string }; Returns: undefined }
      club_member_list: {
        Args: { p_club: string }
        Returns: {
          display_name: string
          is_me: boolean
          role: Database["public"]["Enums"]["club_role"]
          user_id: string
        }[]
      }
      club_tournaments: {
        Args: { p_club: string }
        Returns: {
          city: string
          draws: Json
          ends_on: string
          id: string
          media: Json
          name: string
          official: boolean
          public_slug: string
          registration_status: string
          starts_on: string
          status: Database["public"]["Enums"]["tournament_status"]
          team_count: number
          venue: string
        }[]
      }
      compute_ranking: {
        Args: {
          p_as_of: string
          p_gender: Database["public"]["Enums"]["ranking_gender"]
        }
        Returns: {
          player_id: string
          points: number
          rank: number
          tournaments_played: number
        }[]
      }
      confirm_tournament_photo: {
        Args: { p_photo_id: string }
        Returns: string
      }
      court_display_name: { Args: { p_court_id: string }; Returns: string }
      court_label: {
        Args: { p_name: string; p_shared?: boolean; p_sponsor: string }
        Returns: string
      }
      create_tournament: {
        Args: {
          p_city: string
          p_courts: string[]
          p_ends_on: string
          p_first_match: string
          p_last_match: string
          p_name: string
          p_organizer_name: string
          p_sport: Database["public"]["Enums"]["sport"]
          p_starts_on: string
          p_venue: string
          p_visibility: Database["public"]["Enums"]["tournament_visibility"]
        }
        Returns: string
      }
      currency_decimals: { Args: { p_currency: string }; Returns: number }
      delete_my_account: { Args: { p_transfers?: Json }; Returns: Json }
      delete_sponsor: { Args: { p_sponsor_id: string }; Returns: string }
      delete_tournament_photo: {
        Args: { p_photo_id: string }
        Returns: string[]
      }
      draw_has_results: { Args: { p_draw_id: string }; Returns: boolean }
      draw_teams_ranked: {
        Args: { p_draw_id: string }
        Returns: {
          position: number
          team_id: string
          ts: number
          weight: number
        }[]
      }
      duplicate_tournament: {
        Args: {
          p_copy_teams?: boolean
          p_name: string
          p_source_id: string
          p_starts_on: string
        }
        Returns: string
      }
      ensure_team_links: {
        Args: { p_tournament_id: string }
        Returns: undefined
      }
      featured_tournaments: {
        Args: { p_limit?: number }
        Returns: {
          categories: string[]
          city: string
          draws: Json
          ends_on: string
          following: boolean
          id: string
          live_count: number
          media: Json
          name: string
          organizer_name: string
          public_slug: string
          registration_status: string
          starts_on: string
          team_count: number
          venue: string
        }[]
      }
      feedback_admin_row: {
        Args: {
          f: Omit<
            Database["public"]["Tables"]["feedback"]["Row"],
            Database["public"]["Tables"]["feedback"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      feedback_notification: { Args: { p_id: string }; Returns: Json }
      find_team_link: {
        Args: { p_code: string }
        Returns: {
          created_at: string
          enabled: boolean
          id: string
          pin_nonce: string
          pin_required: boolean
          regenerated_at: string | null
          role: Database["public"]["Enums"]["member_role"]
          token_hash: string
          token_nonce: string
          tournament_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "tournament_links"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      finish_inactive_account_notice: {
        Args: { p_error?: string; p_sent: boolean; p_user_id: string }
        Returns: undefined
      }
      finish_notification_emails: { Args: { p_results: Json }; Returns: number }
      follow_tournament: {
        Args: { p_follow: boolean; p_slug: string }
        Returns: boolean
      }
      gallery_cleanup_files: {
        Args: { p_limit?: number; p_secret: string }
        Returns: Json
      }
      gallery_max_per_hour: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      gallery_max_photos: { Args: Record<PropertyKey, never>; Returns: number }
      gallery_nightly: { Args: Record<PropertyKey, never>; Returns: Json }
      gallery_open: { Args: { p: Json; p_ends_on: string }; Returns: boolean }
      gallery_photo_id: { Args: { p_name: string }; Returns: string }
      gallery_purge: { Args: Record<PropertyKey, never>; Returns: number }
      gallery_report_threshold: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      gallery_settings: { Args: { p: Json }; Returns: Json }
      gallery_until: { Args: { p: Json; p_ends_on: string }; Returns: string }
      gallery_viewer_can_see: {
        Args: { p_tournament_id: string }
        Returns: boolean
      }
      get_call_marks: { Args: { p_tournament_id: string }; Returns: Json }
      get_call_overview: { Args: { p_tournament_id: string }; Returns: Json }
      get_display_board: { Args: { p_slug: string }; Returns: Json }
      get_entry_fees: { Args: { p_slug: string }; Returns: Json }
      get_guest_registration: { Args: { p_token: string }; Returns: Json }
      get_live_scores: {
        Args: { p_match_id?: string; p_tournament_id: string }
        Returns: Json
      }
      get_match_calls: { Args: { p_match_id: string }; Returns: Json }
      get_payment_reminder_optout: { Args: { p_token: string }; Returns: Json }
      get_payment_reminders: {
        Args: { p_tournament_id: string }
        Returns: Json
      }
      get_predictions: { Args: { p_slug: string }; Returns: Json }
      get_public_announcements: { Args: { p_slug: string }; Returns: Json }
      get_public_tournament: { Args: { p_slug: string }; Returns: Json }
      get_public_waitlist: { Args: { p_slug: string }; Returns: Json }
      get_registration_form: {
        Args: { p_draw_id: string; p_slug: string }
        Returns: Json
      }
      get_team_contacts: { Args: { p_draw_id: string }; Returns: Json }
      get_team_link_info: { Args: { p_code: string }; Returns: Json }
      get_team_links: { Args: { p_tournament_id: string }; Returns: Json }
      get_tournament_gallery: { Args: { p_slug: string }; Returns: Json }
      guest_actor_hash: {
        Args: { p_kind: string; p_value: string }
        Returns: string
      }
      guest_contact_by_token: {
        Args: { p_token: string }
        Returns: {
          cancel_token_hash: string | null
          created_at: string
          draw_id: string
          email: string | null
          erased_at: string | null
          linked_at: string | null
          locale: string
          mail_token: string | null
          mail_token_expires_at: string | null
          phone: string | null
          team_id: string
          terms_accepted_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "team_contacts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      hide_announcement: { Args: { p_id: string }; Returns: undefined }
      is_anonymous_user: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_app_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_asps_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_club_member: { Args: { p_club: string }; Returns: boolean }
      is_display_settings: { Args: { p: Json }; Returns: boolean }
      is_draw_member: { Args: { p_draw_id: string }; Returns: boolean }
      is_feedback_context: { Args: { p: Json }; Returns: boolean }
      is_gallery_settings: { Args: { p: Json }; Returns: boolean }
      is_live_op: { Args: { p: Json }; Returns: boolean }
      is_match_source: { Args: { p: Json }; Returns: boolean }
      is_players_sport: {
        Args: { p_sport: Database["public"]["Enums"]["sport"] }
        Returns: boolean
      }
      is_predictions_settings: { Args: { p: Json }; Returns: boolean }
      is_public_page: { Args: { p: Json }; Returns: boolean }
      is_sponsor_display: { Args: { p: Json }; Returns: boolean }
      is_standing_rules: { Args: { p: Json }; Returns: boolean }
      is_tournament_media: { Args: { p: Json }; Returns: boolean }
      is_tournament_member: {
        Args: {
          p_roles?: Database["public"]["Enums"]["member_role"][]
          p_tournament_id: string
        }
        Returns: boolean
      }
      is_tournament_public: {
        Args: { p_tournament_id: string }
        Returns: boolean
      }
      join_tournament_by_link: {
        Args: {
          p_code: string
          p_device?: string
          p_first_name: string
          p_pin?: string
        }
        Returns: Json
      }
      leave_team_link: { Args: { p_tournament_id: string }; Returns: undefined }
      link_access_open: { Args: { p_ends_on: string }; Returns: boolean }
      link_code: {
        Args: { p_link_id: string; p_nonce: string }
        Returns: string
      }
      link_code_hash: { Args: { p_code: string }; Returns: string }
      link_guest_teams: {
        Args: { p_email: string; p_user_id: string }
        Returns: number
      }
      link_my_player: { Args: { p_full_name?: string }; Returns: string }
      link_my_player_choice: { Args: { p_player: string }; Returns: string }
      link_pin: {
        Args: { p_link_id: string; p_nonce: string }
        Returns: string
      }
      link_player_by_name: {
        Args: { p_full_name: string; p_profile: string }
        Returns: string
      }
      live_push: {
        Args: { p_device: string; p_match_id: string; p_ops: Json }
        Returns: Json
      }
      match_score_totals: {
        Args: { p_score: Json }
        Returns: Record<string, unknown>
      }
      match_score_winner: { Args: { p_score: Json }; Returns: string }
      my_clubs: {
        Args: Record<PropertyKey, never>
        Returns: {
          address: string
          city: string
          description: string
          email: string
          id: string
          member_count: number
          name: string
          official_count: number
          phone: string
          role: Database["public"]["Enums"]["club_role"]
          tournament_count: number
        }[]
      }
      my_followed_tournaments: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      my_link_access: { Args: Record<PropertyKey, never>; Returns: Json }
      my_match_history: {
        Args: { p_limit?: number }
        Returns: {
          bracket: string
          draw_name: string
          finish: string
          match_id: string
          my_side: string
          opponents: string
          partner: string
          phase: Database["public"]["Enums"]["draw_phase"]
          played_on: string
          pool_position: number
          public_slug: string
          score: Json
          slot: number
          sport: Database["public"]["Enums"]["sport"]
          tournament_name: string
          won: boolean
        }[]
      }
      my_player_matches: { Args: Record<PropertyKey, never>; Returns: Json }
      my_push_devices: { Args: Record<PropertyKey, never>; Returns: number }
      my_registrations: { Args: { p_draw_id?: string }; Returns: Json }
      my_team_in_match: { Args: { p_match_id: string }; Returns: string }
      optout_payment_reminders: { Args: { p_token: string }; Returns: Json }
      player_name_key: { Args: { p_name: string }; Returns: string }
      player_name_overlap: { Args: { a: string; b: string }; Returns: number }
      player_name_tokens: { Args: { p_name: string }; Returns: string[] }
      pool_standings: {
        Args: { p_draw_id: string }
        Returns: {
          cross_index: number
          main_diff: number
          played: number
          points: number
          pool_complete: boolean
          pool_id: string
          pool_position: number
          rank: number
          second_key: number
          team_id: string
          ts: number
        }[]
      }
      prediction_leaderboard: {
        Args: { p_draw_id: string }
        Returns: {
          champion_ok: boolean
          points: number
          rank: number
          submitted_at: string
          user_id: string
        }[]
      }
      prediction_phase_points: {
        Args: { p_phase: Database["public"]["Enums"]["draw_phase"] }
        Returns: number
      }
      prediction_side: {
        Args: {
          p_draw_id: string
          p_picks: Json
          p_source: Json
          p_team: string
        }
        Returns: string
      }
      prediction_state: { Args: { p_draw_id: string }; Returns: string }
      predictions_enabled: { Args: { p_draw_id: string }; Returns: boolean }
      process_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      promote_waitlist: { Args: { p_draw_id: string }; Returns: number }
      public_tournament_status: { Args: { p_slug: string }; Returns: Json }
      publish_computed_ranking: {
        Args: {
          p_as_of: string
          p_gender: Database["public"]["Enums"]["ranking_gender"]
          p_label: string
        }
        Returns: string
      }
      publish_tournament_photo: {
        Args: { p_photo_id: string }
        Returns: undefined
      }
      purge_notifications: { Args: Record<PropertyKey, never>; Returns: number }
      random_token: { Args: Record<PropertyKey, never>; Returns: string }
      react_to_match: {
        Args: { p_device: string; p_emoji: string; p_match_id: string }
        Returns: Json
      }
      record_payment: {
        Args: {
          p_amount: number
          p_method: string
          p_note?: string
          p_paid_on?: string
          p_send_receipt?: boolean
          p_team_id: string
        }
        Returns: string
      }
      refresh_draw_bracket: { Args: { p_draw_id: string }; Returns: undefined }
      regenerate_team_link: {
        Args: {
          p_role: Database["public"]["Enums"]["member_role"]
          p_tournament_id: string
          p_what?: string
        }
        Returns: undefined
      }
      register_push_token: {
        Args: { p_device?: string; p_platform: string; p_token: string }
        Returns: undefined
      }
      register_team: {
        Args: {
          p_contact_phone: string
          p_draw_id: string
          p_name: string
          p_players: Json
          p_seed: number
          p_waitlist?: boolean
        }
        Returns: string
      }
      register_team_guest: {
        Args: {
          p_accept_terms: boolean
          p_device: string
          p_draw_id: string
          p_email: string
          p_locale: string
          p_name: string
          p_phone: string
          p_players: Json
          p_seed: number
          p_waitlist?: boolean
          p_website?: string
        }
        Returns: Json
      }
      remove_link_members: {
        Args: { p_tournament_id: string; p_user_ids: string[] }
        Returns: number
      }
      renew_link_token: { Args: { p_link_id: string }; Returns: undefined }
      reorder_sponsors: {
        Args: { p_ids: string[]; p_tournament_id: string }
        Returns: undefined
      }
      reorder_waitlist: {
        Args: { p_draw_id: string; p_team_ids: string[] }
        Returns: undefined
      }
      report_match_score: {
        Args: {
          p_finish: string
          p_match_id: string
          p_score: Json
          p_winner: string
        }
        Returns: undefined
      }
      report_tournament_photo: { Args: { p_photo_id: string }; Returns: number }
      request_ip: { Args: Record<PropertyKey, never>; Returns: string }
      resend_payment_receipt: { Args: { p_payment_id: string }; Returns: Json }
      reserve_tournament_photo: {
        Args: {
          p_bytes: number
          p_height: number
          p_tournament_id: string
          p_width: number
        }
        Returns: string
      }
      reset_team_payments: { Args: { p_team_id: string }; Returns: number }
      resolve_match_source: {
        Args: { p_bracket: string; p_draw_id: string; p_source: Json }
        Returns: string
      }
      resolve_player_claim: {
        Args: { p_approve: boolean; p_claim: string }
        Returns: undefined
      }
      respond_match_score: {
        Args: { p_accept: boolean; p_match_id: string }
        Returns: undefined
      }
      retention_nightly: { Args: Record<PropertyKey, never>; Returns: Json }
      run_call_reminders: { Args: Record<PropertyKey, never>; Returns: number }
      run_payment_reminders: { Args: { p_now?: string }; Returns: number }
      save_draw: {
        Args: {
          p_draw: Json
          p_draw_id: string
          p_formats: Json
          p_tournament_id: string
        }
        Returns: string
      }
      save_draw_generation: {
        Args: { p_draw_id: string; p_matches: Json; p_pools: Json }
        Returns: undefined
      }
      save_match_result: {
        Args: {
          p_finish: string
          p_match_id: string
          p_score: Json
          p_winner: string
        }
        Returns: undefined
      }
      save_prediction: {
        Args: { p_draw_id: string; p_picks: Json }
        Returns: string
      }
      save_sponsor: {
        Args: {
          p_name: string
          p_sponsor_id: string
          p_tournament_id: string
          p_url?: string
        }
        Returns: string
      }
      save_team: {
        Args: {
          p_draw_id: string
          p_name: string
          p_players: Json
          p_seed: number
          p_team_id: string
        }
        Returns: string
      }
      schedule_matches: {
        Args: { p_items: Json; p_tournament_id: string }
        Returns: number
      }
      search_public_tournaments: {
        Args: {
          p_limit?: number
          p_query?: string
          p_sport?: Database["public"]["Enums"]["sport"]
        }
        Returns: {
          city: string
          ends_on: string
          following: boolean
          id: string
          live_count: number
          name: string
          organizer_name: string
          public_slug: string
          registration_status: string
          sport: Database["public"]["Enums"]["sport"]
          starts_on: string
          venue: string
        }[]
      }
      search_text: { Args: { p: string }; Returns: string }
      send_announcement: {
        Args: { p_draw_id: string; p_message: string; p_tournament_id: string }
        Returns: Json
      }
      send_payment_reminders: {
        Args: {
          p_channel?: string
          p_message?: string
          p_team_ids: string[]
          p_tournament_id: string
        }
        Returns: Json
      }
      set_court_sponsor: {
        Args: { p_court_id: string; p_sponsor_id: string }
        Returns: undefined
      }
      set_draw_registration: {
        Args: { p_closes_at: string; p_draw_id: string; p_open: boolean }
        Returns: undefined
      }
      set_gallery_settings: {
        Args: { p_settings: Json; p_tournament_id: string }
        Returns: Json
      }
      set_main_sponsor: {
        Args: { p_sponsor_id: string; p_tournament_id: string }
        Returns: undefined
      }
      set_match_live: {
        Args: { p_live: boolean; p_match_id: string }
        Returns: undefined
      }
      set_payment_receipt_settings: {
        Args: { p_default: boolean; p_tournament_id: string }
        Returns: undefined
      }
      set_payment_reminder_settings: {
        Args: {
          p_auto: string[]
          p_deadline: string
          p_instructions: string
          p_tournament_id: string
        }
        Returns: undefined
      }
      set_payment_settings: {
        Args: { p_currency: string; p_fees: Json; p_tournament_id: string }
        Returns: undefined
      }
      set_sponsor_display: {
        Args: {
          p_display: Json
          p_partners_screen: boolean
          p_tournament_id: string
        }
        Returns: undefined
      }
      set_sponsor_logo: {
        Args: {
          p_height?: number
          p_path: string
          p_sponsor_id: string
          p_width?: number
        }
        Returns: string
      }
      set_team_link: {
        Args: {
          p_enabled: boolean
          p_pin_required: boolean
          p_role: Database["public"]["Enums"]["member_role"]
          p_tournament_id: string
        }
        Returns: undefined
      }
      set_team_payment_waived: {
        Args: { p_team_id: string; p_waived: boolean }
        Returns: undefined
      }
      set_tournament_media: {
        Args: {
          p_height?: number
          p_kind: string
          p_path: string
          p_tournament_id: string
          p_width?: number
        }
        Returns: string
      }
      short_display_name: { Args: { p_name: string }; Returns: string }
      staff_name: {
        Args: { p_tournament_id: string; p_user_id: string }
        Returns: string
      }
      standing_ratio: {
        Args: { p_against: number; p_for: number }
        Returns: number
      }
      submit_feedback: {
        Args: {
          p_context: Json
          p_kind: Database["public"]["Enums"]["feedback_kind"]
          p_message: string
          p_reply_by_email: boolean
          p_screenshot_path: string
        }
        Returns: string
      }
      submit_ranking_tournament: {
        Args: { p_tournament: string }
        Returns: undefined
      }
      suggest_ranked_players: {
        Args: { p_query?: string }
        Returns: {
          full_name: string
          linked: boolean
          player_id: string
          points: number
          rank: number
          score: number
          sex: Database["public"]["Enums"]["ranking_gender"]
        }[]
      }
      swap_pool_teams: {
        Args: { p_team_a: string; p_team_b: string }
        Returns: undefined
      }
      take_gallery_reminders: { Args: { p_limit?: number }; Returns: Json }
      take_guest_registration_email: {
        Args: { p_token: string }
        Returns: Json
      }
      take_inactive_account_notices: {
        Args: { p_limit?: number }
        Returns: Json
      }
      take_notification_emails: { Args: { p_secrets: string[] }; Returns: Json }
      take_payment_receipt_emails: {
        Args: { p_secrets: string[] }
        Returns: Json
      }
      take_payment_reminder_emails: {
        Args: { p_secrets: string[] }
        Returns: Json
      }
      take_registration_notifications: {
        Args: { p_draw_id: string }
        Returns: Json
      }
      take_waitlist_notifications: {
        Args: { p_draw_id: string }
        Returns: Json
      }
      team_holds_place: {
        Args: {
          p_promoted_at: string
          p_status: Database["public"]["Enums"]["team_status"]
        }
        Returns: boolean
      }
      team_mail_summary: { Args: { p_team_id: string }; Returns: Json }
      tournament_draw_places: {
        Args: { p_tournament_id: string }
        Returns: Json
      }
      tournament_registration_status: {
        Args: { p_tournament_id: string }
        Returns: string
      }
      unregister_push_token: { Args: { p_token: string }; Returns: undefined }
      update_club: {
        Args: {
          p_address: string
          p_city: string
          p_club: string
          p_description: string
          p_email: string
          p_name: string
          p_phone: string
        }
        Returns: undefined
      }
      update_payment: {
        Args: {
          p_amount: number
          p_method: string
          p_note?: string
          p_paid_on: string
          p_payment_id: string
        }
        Returns: undefined
      }
      update_tournament: {
        Args: {
          p_city: string
          p_courts: Json
          p_days: Json
          p_ends_on: string
          p_name: string
          p_organizer_name: string
          p_starts_on: string
          p_tournament_id: string
          p_venue: string
          p_visibility: Database["public"]["Enums"]["tournament_visibility"]
        }
        Returns: undefined
      }
      validate_ranking_tournament: {
        Args: { p_tournament: string }
        Returns: string
      }
      withdraw_registration: { Args: { p_team_id: string }; Returns: undefined }
    }
    Enums: {
      asps_category: "P50" | "P100" | "P250" | "P500"
      claim_status: "pending" | "approved" | "rejected"
      club_role: "manager" | "staff"
      draw_kind: "single" | "double" | "team"
      draw_phase:
        | "poules"
        | "barrages"
        | "r64"
        | "r32"
        | "r16"
        | "r8"
        | "r4"
        | "r2"
      feedback_kind: "idea" | "bug" | "question"
      feedback_status: "new" | "in_progress" | "planned" | "done" | "rejected"
      match_status: "scheduled" | "in_progress" | "finished" | "cancelled"
      member_role: "organizer" | "co_organizer" | "referee"
      ranking_gender: "M" | "F"
      ranking_source: "import" | "computed"
      ranking_tournament_status: "draft" | "submitted" | "validated"
      sport:
        | "football"
        | "basketball"
        | "handball"
        | "volleyball"
        | "tennis"
        | "padel"
        | "rugby"
      team_status: "pending" | "confirmed" | "rejected" | "waitlisted"
      tournament_status: "draft" | "published"
      tournament_visibility: "public" | "private"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      asps_category: ["P50", "P100", "P250", "P500"],
      claim_status: ["pending", "approved", "rejected"],
      club_role: ["manager", "staff"],
      draw_kind: ["single", "double", "team"],
      draw_phase: ["poules", "barrages", "r64", "r32", "r16", "r8", "r4", "r2"],
      feedback_kind: ["idea", "bug", "question"],
      feedback_status: ["new", "in_progress", "planned", "done", "rejected"],
      match_status: ["scheduled", "in_progress", "finished", "cancelled"],
      member_role: ["organizer", "co_organizer", "referee"],
      ranking_gender: ["M", "F"],
      ranking_source: ["import", "computed"],
      ranking_tournament_status: ["draft", "submitted", "validated"],
      sport: [
        "football",
        "basketball",
        "handball",
        "volleyball",
        "tennis",
        "padel",
        "rugby",
      ],
      team_status: ["pending", "confirmed", "rejected", "waitlisted"],
      tournament_status: ["draft", "published"],
      tournament_visibility: ["public", "private"],
    },
  },
} as const
