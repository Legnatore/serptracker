export type NavSection = 'dashboard' | 'projects' | 'apis' | 'backup';

export type DeviceType = 'desktop' | 'mobile';
export type PriorityLevel = 'high' | 'medium' | 'low';
export type CheckFrequency = 'daily' | 'weekly' | 'manual';
export type RankingSource = 'serp' | 'gsc';
export type ProviderName = 'cloro' | 'serpstack' | 'scraperapi' | 'scrapingdog';

export interface Project {
  id: number;
  name: string;
  domain: string;
  country_code: string;
  language: string;
  location_name: string;
  gsc_site_url: string | null;
  created_at: string;
  keyword_count?: number;
  avg_position?: number | null;
  top10_count?: number | null;
}

export interface Keyword {
  id: number;
  project_id: number;
  term: string;
  device: DeviceType;
  target_url: string | null;
  tags: string;
  priority: PriorityLevel;
  check_frequency: CheckFrequency;
  last_checked_at: string | null;
  created_at: string;
  latest_position?: number | null;
  latest_url_found?: string | null;
  latest_clicks?: number | null;
  latest_impressions?: number | null;
  latest_has_ai_overview?: boolean;
  latest_has_featured_snippet?: boolean;
  latest_source?: RankingSource | null;
  latest_checked_at?: string | null;
  previous_position?: number | null;
  previous_checked_at?: string | null;
  best_position?: number | null;
  rankings_count?: number;
  position_change?: number | null;
  is_due?: boolean;
}

export interface Ranking {
  id: number;
  keyword_id: number;
  position: number;
  url_found: string | null;
  clicks: number;
  impressions: number;
  has_ai_overview: boolean;
  has_featured_snippet: boolean;
  source: RankingSource;
  checked_at: string;
  term?: string;
  device?: DeviceType;
  project_id?: number;
  project_name?: string;
  project_domain?: string;
  priority?: PriorityLevel;
}

export interface ApiProvider {
  id: number;
  label: string;
  provider_name: ProviderName;
  api_key_masked: string;
  monthly_limit: number;
  used_this_month: number;
  reset_day: number;
  priority_order: number;
  is_active: boolean;
}

export interface GscCredentialsStatus {
  configured: boolean;
  connected?: boolean;
  credentials: {
    id: number;
    client_id: string;
    has_client_secret: boolean;
    has_refresh_token: boolean;
    updated_at: string;
  } | null;
}

export interface GscSite {
  siteUrl: string;
  permissionLevel: string;
  type: 'domain' | 'url_prefix';
}

export interface GscSyncSummary {
  project_id: number;
  project_name: string;
  gsc_site_url: string;
  date_range: {
    startDate: string;
    endDate: string;
  };
  rows_fetched: number;
  unique_query_device_pairs: number;
  matched_keywords: number;
  discovered_keywords: number;
  rankings_saved: number;
  synced_at: string;
}

export interface HealthResponse {
  status: string;
  service: string;
  port: number;
  database: {
    engine: string;
    tables: string[];
    size_bytes: number;
  };
  timestamp: string;
}

export interface DashboardData {
  kpis: {
    projects: number;
    keywords: number;
    avg_position: number;
    top3: number;
    top10: number;
    top30: number;
    ai_overview_count: number;
    featured_snippet_count: number;
    total_clicks: number;
    total_impressions: number;
    quota_total: number;
    quota_used: number;
    quota_remaining: number;
    active_providers: number;
    gsc_connected: boolean;
  };
  trend: Array<{
    date: string;
    avg_position: number | null;
    top3: number;
    top10: number;
    clicks: number;
  }>;
  distribution: Array<{
    bucket: string;
    count: number;
  }>;
  recent_rankings: Ranking[];
}

export interface ProjectReport {
  project: Project;
  generated_at: string;
  kpis: {
    total_keywords: number;
    avg_position: number;
    top3: number;
    top10: number;
    top100: number;
    gained: number;
    dropped: number;
    ai_overview_count: number;
    featured_snippet_count: number;
    visibility_score: number;
  };
  trend: Array<{
    date: string;
    avg_position: number | null;
    visibility_score: number;
    top3: number;
    top10: number;
  }>;
  keywords: Keyword[];
}

export interface BackupRestoreResult {
  restored_at: string;
  counts: {
    projects: number;
    keywords: number;
    rankings: number;
    api_providers: number;
  };
}
