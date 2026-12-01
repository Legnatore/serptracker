import type {
  ApiProvider,
  BackupRestoreResult,
  CheckFrequency,
  DashboardData,
  DeviceType,
  GscCredentialsStatus,
  GscSite,
  GscSyncSummary,
  HealthResponse,
  Keyword,
  PriorityLevel,
  Project,
  ProjectReport,
  ProviderName,
} from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    let message = `Error HTTP ${response.status}`;
    try {
      const data = await response.json();
      if (data?.error) message = data.error;
    } catch {
      // ignore JSON parse failure on non-JSON error
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export const api = {
  getHealth: () => request<HealthResponse>('/health'),
  getDashboard: () => request<DashboardData>('/dashboard'),

  // Projects
  getProjects: () => request<Project[]>('/projects'),
  createProject: (payload: {
    name: string;
    domain: string;
    country_code: string;
    language: string;
    location_name: string;
    gsc_site_url?: string | null;
  }) =>
    request<Project>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteProject: (id: number) =>
    request<void>(`/projects/${id}`, {
      method: 'DELETE',
    }),

  // Keywords
  getProjectKeywords: (projectId: number) =>
    request<Keyword[]>(`/projects/${projectId}/keywords`),
  createKeyword: (
    projectId: number,
    payload: {
      term: string;
      device: DeviceType;
      target_url?: string | null;
      tags?: string;
      priority: PriorityLevel;
      check_frequency: CheckFrequency;
    },
  ) =>
    request<Keyword>(`/projects/${projectId}/keywords`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createKeywordsBulk: (
    projectId: number,
    payload: {
      terms: string[];
      device: DeviceType;
      tags?: string;
      priority: PriorityLevel;
      check_frequency: CheckFrequency;
    },
  ) =>
    request<{ inserted_count: number; skipped_duplicates: number; ids: number[] }>(
      `/projects/${projectId}/keywords/bulk`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  updateKeyword: (
    id: number,
    payload: Partial<{
      term: string;
      device: DeviceType;
      target_url: string | null;
      tags: string;
      priority: PriorityLevel;
      check_frequency: CheckFrequency;
    }>,
  ) =>
    request<Keyword>(`/keywords/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteKeyword: (id: number) =>
    request<void>(`/keywords/${id}`, {
      method: 'DELETE',
    }),
  getKeywordRankings: (keywordId: number) =>
    request<import('../types').Ranking[]>(`/keywords/${keywordId}/rankings`),

  // API Providers
  getProviders: () => request<ApiProvider[]>('/providers'),
  createProvider: (payload: {
    label: string;
    provider_name: ProviderName;
    api_key: string;
    monthly_limit: number;
    used_this_month?: number;
    reset_day: number;
    priority_order: number;
    is_active?: boolean;
  }) =>
    request<ApiProvider>('/providers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProvider: (
    id: number,
    payload: Partial<{
      label: string;
      provider_name: ProviderName;
      api_key: string;
      monthly_limit: number;
      used_this_month: number;
      reset_day: number;
      priority_order: number;
      is_active: boolean;
    }>,
  ) =>
    request<ApiProvider>(`/providers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteProvider: (id: number) =>
    request<void>(`/providers/${id}`, {
      method: 'DELETE',
    }),

  // GSC Credentials, OAuth2 & Sync
  getGscCredentials: () => request<GscCredentialsStatus>('/gsc/credentials'),
  saveGscCredentials: (payload: {
    client_id: string;
    client_secret: string;
    refresh_token?: string | null;
  }) =>
    request<GscCredentialsStatus>('/gsc/credentials', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getGscAuthUrl: () =>
    request<{ auth_url: string; redirect_uri: string; scope: string }>('/gsc/auth-url'),
  getGscSites: () => request<{ sites: GscSite[] }>('/gsc/sites'),
  syncProjectGsc: (projectId: number, options: { discoverNew?: boolean } = {}) =>
    request<GscSyncSummary>(`/projects/${projectId}/sync-gsc`, {
      method: 'POST',
      body: JSON.stringify({ discoverNew: Boolean(options.discoverNew) }),
    }),
  updateProject: (
    id: number,
    payload: Partial<{
      name: string;
      domain: string;
      country_code: string;
      language: string;
      location_name: string;
      gsc_site_url: string | null;
    }>,
  ) =>
    request<Project>(`/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // SERP Rank Checks (POST SSE stream)
  streamRankCheck: async (
    path: string,
    {
      simulate = false,
      signal,
      onEvent,
    }: {
      simulate?: boolean;
      signal?: AbortSignal;
      onEvent: (eventName: string, data: Record<string, unknown>) => void;
    },
  ) => {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ simulate }),
      signal,
    });

    if (!response.ok || !response.body) {
      let message = `Error HTTP ${response.status}`;
      try {
        const json = await response.json();
        if (json?.error) message = json.error;
      } catch {
        // ignore non-json error body
      }
      throw new Error(message);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        let eventName = 'message';
        const dataLines: string[] = [];

        for (const line of frame.split('\n')) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trim());
          }
        }

        if (dataLines.length > 0) {
          try {
            const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
            onEvent(eventName, parsed);
          } catch {
            // ignore malformed JSON chunk
          }
        }
      }
    }
  },

  // Reports, Exports & Backup Restore
  getProjectReport: (projectId: number) =>
    request<ProjectReport>(`/projects/${projectId}/report`),
  projectExportCsvUrl: (projectId: number) => `${API_BASE}/projects/${projectId}/export/csv`,
  restoreBackup: (backupPayload: Record<string, unknown>) =>
    request<BackupRestoreResult>('/backup/restore', {
      method: 'POST',
      body: JSON.stringify(backupPayload),
    }),
  exportCsvUrl: `${API_BASE}/export/csv`,
  exportJsonUrl: `${API_BASE}/export/json`,
  backupSqliteUrl: `${API_BASE}/backup/sqlite`,
};
