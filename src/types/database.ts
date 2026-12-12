// Database types matching supabase/migrations. Shaped like `supabase gen types`
// output so the Supabase client is fully typed. Regenerate with
// `npx supabase gen types typescript --project-id <ref>` once linked, and keep
// this file in step with any new migration.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Timestamps = { created_at: string; updated_at: string };
type AuditStageValue = "queued" | "crawling" | "checking" | "analysing" | "scoring" | "saving" | "done" | "failed";
type WebsiteCategoryValue = "seo" | "product_listing" | "user_experience" | "conversion" | "trust" | "technical";

export type Database = {
  __InternalSupabase: { PostgrestVersion: "12" };
  public: {
    Tables: {
      organizations: {
        Row: {
          id: string;
          name: string;
          kind: Database["public"]["Enums"]["org_kind"];
          created_by: string | null;
        } & Timestamps;
        Insert: never;
        Update: { name?: string };
        Relationships: [];
      };
      organization_members: {
        Row: {
          organization_id: string;
          user_id: string;
          role: Database["public"]["Enums"]["org_role"];
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      brands: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          website_url: string | null;
          category: string;
          country: string;
          contact_name: string | null;
          contact_email: string | null;
          contact_phone: string | null;
          onboarding_status: Database["public"]["Enums"]["onboarding_status"];
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          website_url?: string | null;
          category: string;
          country?: string;
          contact_name?: string | null;
          contact_email?: string | null;
          contact_phone?: string | null;
          onboarding_status?: Database["public"]["Enums"]["onboarding_status"];
          notes?: string | null;
          created_by: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["brands"]["Insert"], "organization_id" | "created_by">>;
        Relationships: [
          {
            foreignKeyName: "brands_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          sku: string;
          name: string;
          category: string | null;
          mrp: number;
          selling_price: number;
          currency: string;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          sku: string;
          name: string;
          category?: string | null;
          mrp: number;
          selling_price: number;
          currency?: string;
          created_by: string;
        };
        Update: Partial<Omit<Database["public"]["Tables"]["products"]["Insert"], "organization_id" | "created_by">>;
        Relationships: [
          {
            foreignKeyName: "products_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      product_imports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          file_name: string;
          total_rows: number;
          imported_rows: number;
          duplicate_rows: number;
          invalid_rows: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          file_name: string;
          total_rows: number;
          imported_rows: number;
          duplicate_rows: number;
          invalid_rows: number;
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "product_imports_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      audit_jobs: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          website_url: string | null;
          status: Database["public"]["Enums"]["audit_job_status"];
          requested_by: string | null;
          error_message: string | null;
          started_at: string | null;
          completed_at: string | null;
          audit_type: "basic" | "advanced" | "launch";
          launch_inputs: Json | null;
          overall_score: number | null;
          report: Json | null;
          model: string | null;
          pages_analyzed: number | null;
          stage: AuditStageValue | null;
          progress: number;
          review_status: "pending" | "approved" | "rejected";
          reviewed_by: string | null;
          reviewed_at: string | null;
          review_note: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          website_url?: string | null;
          requested_by: string;
          status?: "queued";
          audit_type?: "basic" | "advanced" | "launch";
          launch_inputs?: Json | null;
        };
        Update: {
          status?: Database["public"]["Enums"]["audit_job_status"];
          error_message?: string | null;
          started_at?: string | null;
          completed_at?: string | null;
          overall_score?: number | null;
          report?: Json | null;
          model?: string | null;
          pages_analyzed?: number | null;
          stage?: AuditStageValue | null;
          progress?: number;
          review_status?: "pending" | "approved" | "rejected";
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          review_note?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_jobs_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      crawl_pages: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          audit_id: string;
          url: string;
          page_type: "home" | "product" | "category" | "policy" | "contact" | "about" | "faq" | "other";
          http_status: number | null;
          robots_allowed: boolean;
          response_ms: number | null;
          size_bytes: number | null;
          extracted: Json | null;
          error: string | null;
          fetched_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          audit_id: string;
          url: string;
          page_type: "home" | "product" | "category" | "policy" | "contact" | "about" | "faq" | "other";
          http_status?: number | null;
          robots_allowed?: boolean;
          response_ms?: number | null;
          size_bytes?: number | null;
          extracted?: Json | null;
          error?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      audit_findings: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          audit_id: string;
          check_id: string | null;
          category: WebsiteCategoryValue;
          severity: "critical" | "high" | "medium" | "low";
          title: string;
          business_impact: string | null;
          recommendation: string | null;
          evidence: string;
          page_url: string | null;
          source: "rule" | "ai" | "ai_image";
          confidence: number | null;
          data_limitations: string | null;
          position: number;
          review_status: "pending" | "approved" | "rejected";
          edited: boolean;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          audit_id: string;
          check_id?: string | null;
          category: WebsiteCategoryValue;
          severity: "critical" | "high" | "medium" | "low";
          title: string;
          business_impact?: string | null;
          recommendation?: string | null;
          evidence: string;
          page_url?: string | null;
          source: "rule" | "ai" | "ai_image";
          confidence?: number | null;
          data_limitations?: string | null;
          position?: number;
        };
        Update: {
          severity?: "critical" | "high" | "medium" | "low";
          title?: string;
          business_impact?: string | null;
          recommendation?: string | null;
          review_status?: "pending" | "approved" | "rejected";
          edited?: boolean;
        };
        Relationships: [];
      };
      audit_scores: {
        Row: {
          audit_id: string;
          organization_id: string;
          brand_id: string;
          category: WebsiteCategoryValue;
          weight: number;
          score: number | null;
          checks_passed: number;
          checks_warning: number;
          checks_failed: number;
          checks_unavailable: number;
          methodology: string | null;
          created_at: string;
        };
        Insert: {
          audit_id: string;
          organization_id: string;
          brand_id: string;
          category: WebsiteCategoryValue;
          weight: number;
          score?: number | null;
          checks_passed?: number;
          checks_warning?: number;
          checks_failed?: number;
          checks_unavailable?: number;
          methodology?: string | null;
        };
        Update: never;
        Relationships: [];
      };
      sales_prospects: {
        Row: {
          id: string;
          organization_id: string;
          company_name: string;
          website_url: string | null;
          category: string | null;
          city: string | null;
          contact_name: string | null;
          contact_role: string | null;
          contact_email: string | null;
          contact_phone: string | null;
          source: "manual" | "import" | "ai_research";
          source_note: string | null;
          source_urls: Json;
          stage: "new" | "researched" | "contacted" | "replied" | "meeting" | "proposal" | "won" | "lost";
          next_follow_up_on: string | null;
          last_contacted_on: string | null;
          notes: string | null;
          presence: Json | null;
          audit_status: "none" | "running" | "completed" | "failed";
          audit: Json | null;
          audit_score: number | null;
          audit_model: string | null;
          audit_error: string | null;
          audit_started_at: string | null;
          audit_completed_at: string | null;
          brand_id: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          company_name: string;
          website_url?: string | null;
          category?: string | null;
          city?: string | null;
          contact_name?: string | null;
          contact_role?: string | null;
          contact_email?: string | null;
          contact_phone?: string | null;
          source?: "manual" | "import" | "ai_research";
          source_note?: string | null;
          source_urls?: Json;
          stage?: "new" | "researched" | "contacted" | "replied" | "meeting" | "proposal" | "won" | "lost";
          next_follow_up_on?: string | null;
          notes?: string | null;
          created_by: string;
        };
        Update: {
          company_name?: string;
          website_url?: string | null;
          category?: string | null;
          city?: string | null;
          contact_name?: string | null;
          contact_role?: string | null;
          contact_email?: string | null;
          contact_phone?: string | null;
          stage?: "new" | "researched" | "contacted" | "replied" | "meeting" | "proposal" | "won" | "lost";
          next_follow_up_on?: string | null;
          last_contacted_on?: string | null;
          notes?: string | null;
          presence?: Json | null;
          audit_status?: "none" | "running" | "completed" | "failed";
          audit?: Json | null;
          audit_score?: number | null;
          audit_model?: string | null;
          audit_error?: string | null;
          audit_started_at?: string | null;
          audit_completed_at?: string | null;
          brand_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      sales_emails: {
        Row: {
          id: string;
          organization_id: string;
          prospect_id: string;
          step: number;
          subject: string;
          body: string;
          status: "draft" | "sent" | "skipped";
          wait_days: number;
          due_on: string | null;
          sent_on: string | null;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          prospect_id: string;
          step: number;
          subject: string;
          body: string;
          status?: "draft" | "sent" | "skipped";
          wait_days?: number;
          due_on?: string | null;
          ai_model?: string | null;
          created_by: string;
        };
        Update: {
          subject?: string;
          body?: string;
          status?: "draft" | "sent" | "skipped";
          wait_days?: number;
          due_on?: string | null;
          sent_on?: string | null;
          ai_model?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "sales_emails_prospect_id_organization_id_fkey";
            columns: ["prospect_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "sales_prospects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      sales_activities: {
        Row: {
          id: string;
          organization_id: string;
          prospect_id: string;
          kind: "note" | "call" | "meeting" | "email" | "stage" | "follow_up" | "audit" | "created";
          summary: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          prospect_id: string;
          kind: "note" | "call" | "meeting" | "email" | "stage" | "follow_up" | "audit" | "created";
          summary: string;
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "sales_activities_prospect_id_organization_id_fkey";
            columns: ["prospect_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "sales_prospects";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      tasks: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string | null;
          title: string;
          status: Database["public"]["Enums"]["task_status"];
          due_date: string | null;
          created_by: string | null;
          completed_at: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id?: string | null;
          title: string;
          status?: Database["public"]["Enums"]["task_status"];
          due_date?: string | null;
          created_by: string;
        };
        Update: {
          title?: string;
          status?: Database["public"]["Enums"]["task_status"];
          due_date?: string | null;
          completed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      product_intelligence_runs: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          file_name: string;
          sku_count: number;
          status: Database["public"]["Enums"]["pi_run_status"];
          summary: Json;
          insights: Json | null;
          ai_model: string | null;
          ai_error: string | null;
          created_by: string | null;
          completed_at: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          file_name: string;
          sku_count: number;
          summary: Json;
          created_by: string;
          status?: "analysed";
        };
        Update: {
          status?: Database["public"]["Enums"]["pi_run_status"];
          insights?: Json | null;
          ai_model?: string | null;
          ai_error?: string | null;
          completed_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "product_intelligence_runs_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      product_intelligence_items: {
        Row: {
          id: string;
          organization_id: string;
          run_id: string;
          brand_id: string;
          line: number;
          sku: string;
          name: string;
          attributes: Json;
          completeness: number;
          readiness: number;
          missing: string[];
          issues: Json;
          content_hash: string;
          ai: Json | null;
          ai_model: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          run_id: string;
          brand_id: string;
          line: number;
          sku: string;
          name: string;
          attributes: Json;
          completeness: number;
          readiness: number;
          missing: string[];
          issues: Json;
          content_hash: string;
        };
        Update: {
          ai?: Json | null;
          ai_model?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "product_intelligence_items_run_id_organization_id_fkey";
            columns: ["run_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "product_intelligence_runs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "product_intelligence_items_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      listing_content: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          run_id: string;
          item_id: string;
          sku: string;
          name: string;
          status: "draft" | "approved";
          content: Json;
          ai_content: Json;
          facts_hash: string;
          ai_model: string | null;
          reused: boolean;
          edited: boolean;
          created_by: string | null;
          updated_by: string | null;
          approved_by: string | null;
          approved_at: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          run_id: string;
          item_id: string;
          sku: string;
          name: string;
          content: Json;
          ai_content: Json;
          facts_hash: string;
          ai_model?: string | null;
          reused?: boolean;
          created_by: string;
          updated_by?: string | null;
          status?: "draft";
        };
        Update: {
          status?: "draft" | "approved";
          content?: Json;
          ai_content?: Json;
          facts_hash?: string;
          ai_model?: string | null;
          reused?: boolean;
          edited?: boolean;
          updated_by?: string | null;
          approved_by?: string | null;
          approved_at?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "listing_content_item_id_organization_id_fkey";
            columns: ["item_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "product_intelligence_items";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "listing_content_run_id_organization_id_fkey";
            columns: ["run_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "product_intelligence_runs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "listing_content_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      pricing_settings: {
        Row: {
          organization_id: string;
          settings: Json;
          updated_by: string | null;
        } & Timestamps;
        Insert: { organization_id: string; settings: Json; updated_by?: string | null; updated_at?: string };
        Update: { settings?: Json; updated_by?: string | null; updated_at?: string };
        Relationships: [];
      };
      pricing_costs: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          sku: string;
          unit_cost: number;
          packaging_cost: number;
          other_cost: number;
          updated_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          sku: string;
          unit_cost: number;
          packaging_cost?: number;
          other_cost?: number;
          updated_by?: string | null;
          updated_at?: string;
        };
        Update: { unit_cost?: number; packaging_cost?: number; other_cost?: number; updated_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "pricing_costs_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      competitor_prices: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          sku: string;
          marketplace: "amazon" | "flipkart" | "website" | "other";
          competitor: string;
          product: string | null;
          price: number;
          url: string | null;
          observed_on: string;
          source: "manual" | "csv";
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          sku: string;
          marketplace: "amazon" | "flipkart" | "website" | "other";
          competitor: string;
          product?: string | null;
          price: number;
          url?: string | null;
          observed_on?: string;
          source?: "manual" | "csv";
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "competitor_prices_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      pricing_reports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          run_id: string;
          report: Json;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          run_id: string;
          report: Json;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { report?: Json; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "pricing_reports_run_id_organization_id_fkey";
            columns: ["run_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "product_intelligence_runs";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "pricing_reports_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_settings: {
        Row: {
          brand_id: string;
          organization_id: string;
          settings: Json;
          updated_by: string | null;
        } & Timestamps;
        Insert: { brand_id: string; organization_id: string; settings: Json; updated_by?: string | null; updated_at?: string };
        Update: { settings?: Json; updated_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "inventory_settings_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_uploads: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          kind: "stock" | "sales";
          source: "amazon" | "flipkart" | "warehouse" | "website" | "other" | "mixed";
          file_name: string;
          row_count: number;
          sku_count: number;
          as_of: string | null;
          period_start: string | null;
          period_end: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          kind: "stock" | "sales";
          source: "amazon" | "flipkart" | "warehouse" | "website" | "other" | "mixed";
          file_name: string;
          row_count: number;
          sku_count: number;
          as_of?: string | null;
          period_start?: string | null;
          period_end?: string | null;
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "inventory_uploads_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_stock: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          source: "amazon" | "flipkart" | "warehouse" | "other";
          location: string | null;
          sku: string;
          name: string | null;
          available: number;
          inbound: number;
          reserved: number;
          unsellable: number;
          age_0_90: number | null;
          age_91_180: number | null;
          age_181_365: number | null;
          age_365_plus: number | null;
          received_on: string | null;
          book_qty: number | null;
          counted_qty: number | null;
          unit_cost: number | null;
          lead_time_days: number | null;
          moq: number | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          source: "amazon" | "flipkart" | "warehouse" | "other";
          location?: string | null;
          sku: string;
          name?: string | null;
          available: number;
          inbound?: number;
          reserved?: number;
          unsellable?: number;
          age_0_90?: number | null;
          age_91_180?: number | null;
          age_181_365?: number | null;
          age_365_plus?: number | null;
          received_on?: string | null;
          book_qty?: number | null;
          counted_qty?: number | null;
          unit_cost?: number | null;
          lead_time_days?: number | null;
          moq?: number | null;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "inventory_stock_upload_id_organization_id_fkey";
            columns: ["upload_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_uploads";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_stock_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_sales: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          sku: string;
          channel: "amazon" | "flipkart" | "website" | "other";
          sold_on: string;
          units: number;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          sku: string;
          channel: "amazon" | "flipkart" | "website" | "other";
          sold_on: string;
          units: number;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "inventory_sales_upload_id_organization_id_fkey";
            columns: ["upload_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "inventory_uploads";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "inventory_sales_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      inventory_reports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { report?: Json; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "inventory_reports_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      marketplace_report_uploads: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          marketplace: "amazon" | "flipkart";
          kind: "listings" | "sales" | "returns";
          file_name: string;
          row_count: number;
          sku_count: number;
          period_start: string | null;
          period_end: string | null;
          daily_rows: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          marketplace: "amazon" | "flipkart";
          kind: "listings" | "sales" | "returns";
          file_name: string;
          row_count: number;
          sku_count: number;
          period_start?: string | null;
          period_end?: string | null;
          daily_rows?: number;
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "marketplace_report_uploads_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      marketplace_listings: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          sku: string;
          listing_id: string | null;
          title: string | null;
          price: number | null;
          mrp: number | null;
          quantity: number | null;
          status: "active" | "out_of_stock" | "suppressed" | "inactive" | "blocked" | "incomplete";
          status_detail: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          sku: string;
          listing_id?: string | null;
          title?: string | null;
          price?: number | null;
          mrp?: number | null;
          quantity?: number | null;
          status: "active" | "out_of_stock" | "suppressed" | "inactive" | "blocked" | "incomplete";
          status_detail?: string | null;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "marketplace_listings_upload_id_organization_id_fkey";
            columns: ["upload_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "marketplace_report_uploads";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "marketplace_listings_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      marketplace_sales: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          sku: string;
          listing_id: string | null;
          title: string | null;
          units: number;
          revenue: number | null;
          sessions: number | null;
          page_views: number | null;
          buy_box_pct: number | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          sku: string;
          listing_id?: string | null;
          title?: string | null;
          units: number;
          revenue?: number | null;
          sessions?: number | null;
          page_views?: number | null;
          buy_box_pct?: number | null;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "marketplace_sales_upload_id_organization_id_fkey";
            columns: ["upload_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "marketplace_report_uploads";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "marketplace_sales_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ads_settings: {
        Row: {
          brand_id: string;
          organization_id: string;
          settings: Json;
          updated_by: string | null;
        } & Timestamps;
        Insert: { brand_id: string; organization_id: string; settings: Json; updated_by?: string | null; updated_at?: string };
        Update: { settings?: Json; updated_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "ads_settings_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ads_uploads: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          marketplace: "amazon" | "flipkart";
          report_type: "campaign" | "product" | "search_term" | "total_sales";
          file_name: string;
          row_count: number;
          period_start: string | null;
          period_end: string | null;
          spend: number;
          sales: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          marketplace: "amazon" | "flipkart";
          report_type: "campaign" | "product" | "search_term" | "total_sales";
          file_name: string;
          row_count: number;
          period_start?: string | null;
          period_end?: string | null;
          spend?: number;
          sales?: number;
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "ads_uploads_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ads_lines: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          report_type: "campaign" | "product" | "search_term" | "total_sales";
          campaign: string | null;
          ad_group: string | null;
          sku: string | null;
          product_name: string | null;
          search_term: string | null;
          targeting: string | null;
          match_type: string | null;
          impressions: number;
          clicks: number;
          spend: number;
          orders: number;
          sales: number;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          report_type: "campaign" | "product" | "search_term" | "total_sales";
          campaign?: string | null;
          ad_group?: string | null;
          sku?: string | null;
          product_name?: string | null;
          search_term?: string | null;
          targeting?: string | null;
          match_type?: string | null;
          impressions?: number;
          clicks?: number;
          spend?: number;
          orders?: number;
          sales?: number;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "ads_lines_upload_id_organization_id_fkey";
            columns: ["upload_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "ads_uploads";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "ads_lines_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      ads_reports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { report?: Json; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "ads_reports_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      marketplace_sales_daily: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          sku: string;
          day: string;
          units: number;
          revenue: number | null;
          cancelled_units: number;
          returned_units: number;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          sku: string;
          day: string;
          units: number;
          revenue?: number | null;
          cancelled_units: number;
          returned_units: number;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "marketplace_sales_daily_upload_id_organization_id_fkey";
            columns: ["upload_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "marketplace_report_uploads";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      marketplace_health_checks: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          marketplace: "amazon" | "flipkart";
          checked_on: string;
          seller_rating: number | null;
          product_rating: number | null;
          ratings_count: number | null;
          order_defect_pct: number | null;
          cancellation_pct: number | null;
          late_dispatch_pct: number | null;
          account_health_score: number | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          marketplace: "amazon" | "flipkart";
          checked_on: string;
          seller_rating?: number | null;
          product_rating?: number | null;
          ratings_count?: number | null;
          order_defect_pct?: number | null;
          cancellation_pct?: number | null;
          late_dispatch_pct?: number | null;
          account_health_score?: number | null;
          note?: string | null;
          created_by: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "marketplace_health_checks_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      marketplace_performance_reports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { report?: Json; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [
          {
            foreignKeyName: "marketplace_performance_reports_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: true;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      market_research_profiles: {
        Row: {
          brand_id: string;
          organization_id: string;
          focus: string | null;
          target_marketplaces: string[];
          price_min: number | string | null;
          price_max: number | string | null;
          known_competitors: string | null;
          notes: string | null;
          web_research: boolean;
          updated_by: string | null;
        } & Timestamps;
        Insert: {
          brand_id: string;
          organization_id: string;
          focus?: string | null;
          target_marketplaces: string[];
          price_min?: number | null;
          price_max?: number | null;
          known_competitors?: string | null;
          notes?: string | null;
          web_research?: boolean;
          updated_by: string;
        };
        Update: {
          focus?: string | null;
          target_marketplaces?: string[];
          price_min?: number | null;
          price_max?: number | null;
          known_competitors?: string | null;
          notes?: string | null;
          web_research?: boolean;
          updated_by?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      market_research_uploads: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          kind: "competitors" | "keywords";
          marketplace: string;
          file_name: string;
          row_count: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          kind: "competitors" | "keywords";
          marketplace: string;
          file_name: string;
          row_count: number;
          created_by: string;
        };
        Update: never;
        Relationships: [];
      };
      market_competitor_listings: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: string;
          competitor: string | null;
          title: string | null;
          product_id: string | null;
          price: number | string | null;
          mrp: number | string | null;
          rating: number | string | null;
          reviews: number | null;
          sales_rank: number | null;
          monthly_units: number | null;
          monthly_revenue: number | string | null;
          url: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: string;
          competitor: string | null;
          title: string | null;
          product_id: string | null;
          price: number | null;
          mrp: number | null;
          rating: number | null;
          reviews: number | null;
          sales_rank: number | null;
          monthly_units: number | null;
          monthly_revenue: number | null;
          url: string | null;
        };
        Update: never;
        Relationships: [];
      };
      market_keywords: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: string;
          keyword: string;
          search_volume: number | null;
          search_rank: number | null;
          impressions: number | null;
          clicks: number | null;
          purchases: number | null;
          competing_products: number | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: string;
          keyword: string;
          search_volume: number | null;
          search_rank: number | null;
          impressions: number | null;
          clicks: number | null;
          purchases: number | null;
          competing_products: number | null;
        };
        Update: never;
        Relationships: [];
      };
      market_research_reports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          report: Json;
          sources: Json;
          web_research: boolean;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          report: Json;
          sources: Json;
          web_research: boolean;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { report?: Json; sources?: Json; web_research?: boolean; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [];
      };
      creative_images: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          sku: string;
          position: number;
          file_name: string;
          source: "upload" | "link";
          source_url: string | null;
          format: string;
          width: number;
          height: number;
          file_bytes: number;
          sha256: string;
          thumbnail: string;
          review_copy: string | null;
          measured: Json;
          shot_type: string | null;
          shot_type_by: "ai" | "team" | null;
          vision: Json | null;
          vision_model: string | null;
          vision_error: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          sku: string;
          position: number;
          file_name: string;
          source: "upload" | "link";
          source_url?: string | null;
          format: string;
          width: number;
          height: number;
          file_bytes: number;
          sha256: string;
          thumbnail: string;
          review_copy?: string | null;
          measured: Json;
          shot_type?: string | null;
          shot_type_by?: "ai" | "team" | null;
          vision?: Json | null;
          vision_model?: string | null;
          vision_error?: string | null;
          created_by: string;
        };
        Update: {
          position?: number;
          shot_type?: string | null;
          shot_type_by?: "ai" | "team" | null;
          vision?: Json | null;
          vision_model?: string | null;
          vision_error?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      creative_briefs: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          sku: string;
          brief: Json;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          sku: string;
          brief: Json;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { brief?: Json; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [];
      };
      client_onboarding_profiles: {
        Row: {
          brand_id: string;
          organization_id: string;
          legal_name: string | null;
          business_type: string | null;
          gstin: string | null;
          registered_address: string | null;
          trademark_status: string | null;
          trademark_number: string | null;
          brand_story: string | null;
          target_customer: string | null;
          usp: string | null;
          fulfilment: string | null;
          warehouse_city: string | null;
          contacts: Json;
          not_needed: string[];
          client_request: Json | null;
          request_inputs_hash: string | null;
          request_model: string | null;
          workspace_created_at: string | null;
          updated_by: string | null;
        } & Timestamps;
        Insert: {
          brand_id: string;
          organization_id: string;
          legal_name?: string | null;
          business_type?: string | null;
          gstin?: string | null;
          registered_address?: string | null;
          trademark_status?: string | null;
          trademark_number?: string | null;
          brand_story?: string | null;
          target_customer?: string | null;
          usp?: string | null;
          fulfilment?: string | null;
          warehouse_city?: string | null;
          contacts?: Json;
          not_needed?: string[];
          client_request?: Json | null;
          request_inputs_hash?: string | null;
          request_model?: string | null;
          workspace_created_at?: string | null;
          updated_by: string;
        };
        Update: {
          legal_name?: string | null;
          business_type?: string | null;
          gstin?: string | null;
          registered_address?: string | null;
          trademark_status?: string | null;
          trademark_number?: string | null;
          brand_story?: string | null;
          target_customer?: string | null;
          usp?: string | null;
          fulfilment?: string | null;
          warehouse_city?: string | null;
          contacts?: Json;
          not_needed?: string[];
          client_request?: Json | null;
          request_inputs_hash?: string | null;
          request_model?: string | null;
          workspace_created_at?: string | null;
          updated_by?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      brand_marketplace_accounts: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          marketplace: string;
          status: string;
          seller_id: string | null;
          store_name: string | null;
          contact_name: string | null;
          contact_email: string | null;
          contact_phone: string | null;
          team_access: string;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          marketplace: string;
          status?: string;
          seller_id?: string | null;
          store_name?: string | null;
          contact_name?: string | null;
          contact_email?: string | null;
          contact_phone?: string | null;
          team_access?: string;
          notes?: string | null;
          created_by: string;
        };
        Update: {
          status?: string;
          seller_id?: string | null;
          store_name?: string | null;
          contact_name?: string | null;
          contact_email?: string | null;
          contact_phone?: string | null;
          team_access?: string;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      brand_members: {
        Row: {
          brand_id: string;
          organization_id: string;
          user_id: string;
          email: string | null;
          role: "client_admin" | "client_viewer";
          added_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: { role?: "client_admin" | "client_viewer" };
        Relationships: [];
      };
      brand_invites: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          email: string;
          role: "client_admin" | "client_viewer";
          invited_by: string | null;
          accepted_by: string | null;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id: string;
          email: string;
          role?: "client_admin" | "client_viewer";
          invited_by: string;
        };
        Update: never;
        Relationships: [];
      };
      uploaded_files: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          file_name: string;
          storage_path: string;
          mime_type: string | null;
          size_bytes: number;
          category: string;
          note: string | null;
          uploaded_side: "agency" | "client";
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          file_name: string;
          storage_path: string;
          mime_type?: string | null;
          size_bytes: number;
          category?: string;
          note?: string | null;
          uploaded_side: "agency" | "client";
          uploaded_by: string;
        };
        Update: never;
        Relationships: [];
      };
      client_requests: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          title: string;
          details: string | null;
          category: string;
          status: "open" | "in_progress" | "done" | "declined";
          response: string | null;
          raised_by: "client" | "elevanx";
          client_answer: string | null;
          answered_by: string | null;
          answered_at: string | null;
          created_by: string | null;
          resolved_at: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          title: string;
          details?: string | null;
          category?: string;
          raised_by?: "client" | "elevanx";
          created_by: string;
        };
        Update: {
          status?: "open" | "in_progress" | "done" | "declined";
          response?: string | null;
          updated_at?: string;
          resolved_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "client_requests_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
        ];
      };
      approvals: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          title: string;
          kind: string;
          content: string | null;
          file_id: string | null;
          status: "pending" | "approved" | "changes_requested" | "withdrawn";
          client_comment: string | null;
          requested_by: string | null;
          decided_by: string | null;
          decided_at: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          title: string;
          kind?: string;
          content?: string | null;
          file_id?: string | null;
          requested_by: string;
        };
        Update: {
          title?: string;
          content?: string | null;
          status?: "pending" | "approved" | "changes_requested" | "withdrawn";
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "approvals_brand_id_organization_id_fkey";
            columns: ["brand_id", "organization_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id", "organization_id"];
          },
          {
            foreignKeyName: "approvals_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "uploaded_files";
            referencedColumns: ["id"];
          },
        ];
      };
      subscriptions: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          plan_name: string;
          services: string[];
          monthly_fee: number;
          currency: string;
          billing_cycle: "monthly" | "quarterly" | "yearly";
          status: "trial" | "active" | "paused" | "cancelled";
          started_on: string;
          renews_on: string | null;
          ai_budget_usd: number | null;
          notes: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          plan_name: string;
          services?: string[];
          monthly_fee?: number;
          billing_cycle?: "monthly" | "quarterly" | "yearly";
          status?: "trial" | "active" | "paused" | "cancelled";
          started_on?: string;
          renews_on?: string | null;
          ai_budget_usd?: number | null;
          notes?: string | null;
          created_by: string;
        };
        Update: {
          plan_name?: string;
          services?: string[];
          monthly_fee?: number;
          billing_cycle?: "monthly" | "quarterly" | "yearly";
          status?: "trial" | "active" | "paused" | "cancelled";
          started_on?: string;
          renews_on?: string | null;
          ai_budget_usd?: number | null;
          notes?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      usage_logs: {
        Row: {
          id: number;
          organization_id: string;
          brand_id: string | null;
          agent: string;
          model: string;
          input_tokens: number;
          output_tokens: number;
          cache_read_tokens: number;
          cache_write_tokens: number;
          web_searches: number;
          cost_usd: number;
          user_id: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          brand_id?: string | null;
          agent: string;
          model: string;
          input_tokens?: number;
          output_tokens?: number;
          cache_read_tokens?: number;
          cache_write_tokens?: number;
          web_searches?: number;
          cost_usd?: number;
          user_id: string;
        };
        Update: never;
        Relationships: [];
      };
      activity_log: {
        Row: {
          id: number;
          organization_id: string;
          actor_id: string | null;
          entity_type: Database["public"]["Enums"]["activity_entity"];
          entity_id: string | null;
          action: string;
          summary: string;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          actor_id: string;
          entity_type: Database["public"]["Enums"]["activity_entity"];
          entity_id?: string | null;
          action: string;
          summary: string;
        };
        Update: never;
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          marketplace_order_id: string;
          order_date: string | null;
          order_status: string | null;
          payment_method: "cod" | "prepaid" | "unknown";
          fulfilment_channel: string | null;
          courier_partner: string | null;
          customer_pincode: string | null;
          customer_city: string | null;
          customer_state: string | null;
          order_value: number | string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          marketplace_order_id: string;
          order_date?: string | null;
          order_status?: string | null;
          payment_method?: "cod" | "prepaid" | "unknown";
          fulfilment_channel?: string | null;
          courier_partner?: string | null;
          customer_pincode?: string | null;
          customer_city?: string | null;
          customer_state?: string | null;
          order_value?: number | null;
          updated_at?: string;
        };
        Update: {
          upload_id?: string;
          order_date?: string | null;
          order_status?: string | null;
          payment_method?: "cod" | "prepaid" | "unknown";
          fulfilment_channel?: string | null;
          courier_partner?: string | null;
          customer_pincode?: string | null;
          customer_city?: string | null;
          customer_state?: string | null;
          order_value?: number | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          order_id: string;
          product_id: string | null;
          sku: string;
          quantity: number;
          item_value: number | string | null;
          item_status: "pending" | "shipped" | "delivered" | "cancelled" | "returned" | "rto";
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          order_id: string;
          product_id?: string | null;
          sku: string;
          quantity: number;
          item_value?: number | null;
          item_status?: "pending" | "shipped" | "delivered" | "cancelled" | "returned" | "rto";
          updated_at?: string;
        };
        Update: {
          quantity?: number;
          item_value?: number | null;
          item_status?: "pending" | "shipped" | "delivered" | "cancelled" | "returned" | "rto";
          updated_at?: string;
        };
        Relationships: [];
      };
      returns: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          order_id: string | null;
          marketplace_order_id: string;
          marketplace_return_id: string | null;
          product_id: string | null;
          sku: string;
          return_type: "customer_return" | "rto";
          return_reason: string | null;
          reason_category: string;
          quantity: number;
          order_value: number | string | null;
          return_status: "requested" | "in_transit" | "received" | "closed";
          payment_method: "cod" | "prepaid" | "unknown";
          courier_partner: string | null;
          customer_pincode: string | null;
          return_date: string | null;
          source: "returns_report" | "orders_report";
        } & Timestamps;
        Insert: {
          id?: string;
          organization_id: string;
          brand_id: string;
          upload_id: string;
          marketplace: "amazon" | "flipkart";
          order_id?: string | null;
          marketplace_order_id: string;
          marketplace_return_id?: string | null;
          product_id?: string | null;
          sku: string;
          return_type: "customer_return" | "rto";
          return_reason?: string | null;
          reason_category?: string;
          quantity: number;
          order_value?: number | null;
          return_status?: "requested" | "in_transit" | "received" | "closed";
          payment_method?: "cod" | "prepaid" | "unknown";
          courier_partner?: string | null;
          customer_pincode?: string | null;
          return_date?: string | null;
          source: "returns_report" | "orders_report";
          updated_at?: string;
        };
        Update: {
          upload_id?: string;
          order_id?: string | null;
          return_type?: "customer_return" | "rto";
          return_reason?: string | null;
          reason_category?: string;
          quantity?: number;
          order_value?: number | null;
          return_status?: "requested" | "in_transit" | "received" | "closed";
          updated_at?: string;
        };
        Relationships: [];
      };
      returns_reports: {
        Row: {
          id: string;
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model: string | null;
          created_by: string | null;
        } & Timestamps;
        Insert: {
          organization_id: string;
          brand_id: string;
          report: Json;
          inputs_hash: string;
          ai_model?: string | null;
          created_by: string;
        };
        Update: { report?: Json; inputs_hash?: string; ai_model?: string | null; created_by?: string | null; updated_at?: string };
        Relationships: [];
      };
    };
    Views: {
      returns_brand_summary: {
        Row: {
          brand_id: string;
          organization_id: string;
          shipped_units: number;
          customer_return_units: number;
          rto_units: number;
          returned_value: number | string;
          first_order: string | null;
          last_order: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      create_organization: { Args: { org_name: string }; Returns: string };
      list_product_categories: { Args: Record<PropertyKey, never>; Returns: { category: string }[] };
      is_org_member: { Args: { org: string }; Returns: boolean };
      accept_brand_invites: { Args: Record<PropertyKey, never>; Returns: number };
      link_brand_returns: { Args: { brand: string }; Returns: number };
      decide_approval: { Args: { approval: string; decision: string; comment: string | null }; Returns: undefined };
      answer_client_request: { Args: { request: string; answer: string }; Returns: undefined };
      client_brands: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
          category: string;
          website_url: string | null;
          country: string;
          onboarding_status: string;
          agency_name: string;
          role: "client_admin" | "client_viewer";
        }[];
      };
    };
    Enums: {
      org_role: "owner" | "admin" | "member" | "viewer";
      org_kind: "agency" | "client";
      onboarding_status: "not_started" | "in_progress" | "completed" | "on_hold";
      audit_job_status: "queued" | "running" | "completed" | "failed" | "cancelled";
      task_status: "open" | "in_progress" | "done";
      pi_run_status: "analysed" | "ai_running" | "completed" | "failed";
      // Not a Postgres enum (a CHECK constraint), listed here for typing.
      activity_entity: "brand" | "product" | "product_import" | "audit_job" | "task" | "organization";
    };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];
