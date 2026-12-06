// Generated with Supabase postgres-meta 1.1.0 after isolated replay through Sprint 4.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      brands: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          strategist_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          strategist_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          strategist_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "brands_strategist_id_fkey"
            columns: ["strategist_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_assignments: {
        Row: {
          assigned_at: string
          assigned_by: string
          duty: string
          email_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          assigned_by: string
          duty: string
          email_id: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string
          duty?: string
          email_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_assignments_email_id_fkey"
            columns: ["email_id"]
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_assignments_user_id_fkey"
            columns: ["user_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_attachments: {
        Row: {
          abandoned_at: string | null
          byte_size: number
          created_at: string
          display_name: string
          email_id: string
          finalized_at: string | null
          id: string
          media_type: string
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          abandoned_at?: string | null
          byte_size: number
          created_at?: string
          display_name: string
          email_id: string
          finalized_at?: string | null
          id?: string
          media_type: string
          uploaded_by: string
        }
        Update: {
          abandoned_at?: string | null
          byte_size?: number
          created_at?: string
          display_name?: string
          email_id?: string
          finalized_at?: string | null
          id?: string
          media_type?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_attachments_email_id_fkey"
            columns: ["email_id"]
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_attachments_uploaded_by_fkey"
            columns: ["uploaded_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_flows: {
        Row: {
          brand_id: string
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          brand_id: string
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
          version?: number
        }
        Update: {
          brand_id?: string
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "email_flows_brand_id_fkey"
            columns: ["brand_id"]
            referencedRelation: "brands"
            referencedColumns: ["id"]
          },
        ]
      }
      email_workflow_events: {
        Row: {
          action: string
          actor_id: string
          confirmed: boolean
          email_id: string
          evidence: string | null
          evidence_version: number | null
          expected_version: number
          from_stage: string
          from_status: string
          next_user_id: string | null
          occurred_at: string
          request_id: string
          stage: string
          status: string
          version: number
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          confirmed: boolean
          email_id: string
          evidence?: string | null
          evidence_version?: number | null
          expected_version: number
          from_stage: string
          from_status: string
          next_user_id?: string | null
          occurred_at?: string
          request_id: string
          stage: string
          status: string
          version: number
        }
        Update: {
          action?: string
          actor_id?: string
          confirmed?: boolean
          email_id?: string
          evidence?: string | null
          evidence_version?: number | null
          expected_version?: number
          from_stage?: string
          from_status?: string
          next_user_id?: string | null
          occurred_at?: string
          request_id?: string
          stage?: string
          status?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "email_workflow_events_actor_id_fkey"
            columns: ["actor_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_workflow_events_email_id_evidence_version_fkey"
            columns: ["email_id", "evidence_version"]
            referencedRelation: "email_workflow_events"
            referencedColumns: ["email_id", "version"]
          },
          {
            foreignKeyName: "email_workflow_events_email_id_fkey"
            columns: ["email_id"]
            referencedRelation: "emails"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_workflow_events_next_user_id_fkey"
            columns: ["next_user_id"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      emails: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          brief: string | null
          created_at: string
          deadline_at: string | null
          flow_id: string
          id: string
          stage: string
          status: string
          title: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          brief?: string | null
          created_at?: string
          deadline_at?: string | null
          flow_id: string
          id?: string
          stage?: string
          status?: string
          title?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          brief?: string | null
          created_at?: string
          deadline_at?: string | null
          flow_id?: string
          id?: string
          stage?: string
          status?: string
          title?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "emails_archived_by_fkey"
            columns: ["archived_by"]
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "emails_flow_id_fkey"
            columns: ["flow_id"]
            referencedRelation: "email_flows"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active: boolean
          created_at: string
          display_name: string
          id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          display_name: string
          id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          display_name?: string
          id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assignment_staff: {
        Args: { p_after?: string; p_email: string; p_limit?: number }
        Returns: {
          display_name: string
          id: string
        }[]
      }
      attachment_cleanup_batch: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      attachment_download: {
        Args: { p_actor: string; p_id: string; p_session: string }
        Returns: {
          byte_size: number
          media_type: string
        }[]
      }
      attachment_finalize: {
        Args: { p_actor: string; p_id: string; p_session: string }
        Returns: undefined
      }
      attachment_reserve: {
        Args: {
          p_actor: string
          p_email: string
          p_name: string
          p_session: string
          p_size: number
          p_type: string
        }
        Returns: string
      }
      create_brand: {
        Args: { p_description?: string; p_name: string }
        Returns: {
          created_at: string
          description: string | null
          id: string
          name: string
          strategist_id: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "brands"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_email: {
        Args: { p_flow: string; p_title?: string }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          brief: string | null
          created_at: string
          deadline_at: string | null
          flow_id: string
          id: string
          stage: string
          status: string
          title: string | null
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "emails"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_email_flow: {
        Args: { p_brand: string; p_description?: string; p_name: string }
        Returns: {
          brand_id: string
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "email_flows"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      email_history: {
        Args: { p_before?: number; p_email: string; p_limit?: number }
        Returns: {
          action: string
          actor_id: string
          occurred_at: string
          version: number
        }[]
      }
      email_parent_context: {
        Args: { p_email: string }
        Returns: {
          brand_id: string
          brand_name: string
          flow_id: string
          flow_name: string
        }[]
      }
      email_workflow_next: {
        Args: { p_email: string }
        Returns: {
          next_user_id: string
        }[]
      }
      identity_accept_invitation: {
        Args: {
          p_digest: string
          p_provider_digest: string
          p_verified_user: string
        }
        Returns: boolean
      }
      identity_cancel_invitation: {
        Args: { p_actor: string; p_id: string; p_session: string }
        Returns: undefined
      }
      identity_change_account: {
        Args: {
          p_action: string
          p_actor: string
          p_session: string
          p_target: string
        }
        Returns: boolean
      }
      identity_fail_invitation: {
        Args: { p_generation: string; p_id: string }
        Returns: undefined
      }
      identity_finish_invitation: {
        Args: {
          p_actor: string
          p_generation: string
          p_id: string
          p_provider_digest: string
          p_session: string
          p_user: string
        }
        Returns: undefined
      }
      identity_invitation_status: {
        Args: { p_digest: string; p_provider_digest: string }
        Returns: Json
      }
      identity_list_accounts: {
        Args: { p_actor: string; p_after: string; p_session: string }
        Returns: Json
      }
      identity_list_invitations: {
        Args: { p_actor: string; p_session: string }
        Returns: Json
      }
      identity_reserve_invitation: {
        Args: {
          p_actor: string
          p_digest: string
          p_display_name: string
          p_email: string
          p_resend: string
          p_session: string
        }
        Returns: Json
      }
      identity_self_roles: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      search_work: {
        Args: {
          p_after?: string
          p_kind: string
          p_limit?: number
          p_query: string
        }
        Returns: {
          brand_id: string
          flow_id: string
          id: string
          name: string
        }[]
      }
      set_email_archive: {
        Args: {
          p_archive: boolean
          p_email: string
          p_expected_version: number
        }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          brief: string | null
          created_at: string
          deadline_at: string | null
          flow_id: string
          id: string
          stage: string
          status: string
          title: string | null
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "emails"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      set_email_assignment: {
        Args: {
          p_duty: string
          p_email: string
          p_expected_version: number
          p_user: string
        }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          brief: string | null
          created_at: string
          deadline_at: string | null
          flow_id: string
          id: string
          stage: string
          status: string
          title: string | null
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "emails"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      transition_email: {
        Args: {
          p_action: string
          p_confirmed?: boolean
          p_email: string
          p_evidence?: string
          p_evidence_version?: number
          p_expected_version: number
          p_request_id: string
        }
        Returns: {
          action: string
          actor_id: string
          confirmed: boolean
          email_id: string
          evidence: string | null
          evidence_version: number | null
          expected_version: number
          from_stage: string
          from_status: string
          next_user_id: string | null
          occurred_at: string
          request_id: string
          stage: string
          status: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "email_workflow_events"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_brand: {
        Args: {
          p_brand: string
          p_description?: string
          p_expected_version: number
          p_name: string
        }
        Returns: {
          created_at: string
          description: string | null
          id: string
          name: string
          strategist_id: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "brands"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_email_draft: {
        Args: {
          p_brief?: string
          p_deadline_at?: string
          p_email: string
          p_expected_version: number
          p_title?: string
        }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          brief: string | null
          created_at: string
          deadline_at: string | null
          flow_id: string
          id: string
          stage: string
          status: string
          title: string | null
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "emails"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_email_flow: {
        Args: {
          p_description?: string
          p_expected_version: number
          p_flow: string
          p_name: string
        }
        Returns: {
          brand_id: string
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "email_flows"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
