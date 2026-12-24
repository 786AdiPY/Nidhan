import type {
  ApprovalDecisionType,
  AuditEntry,
  ConnectorConfig,
  DashboardSummary,
  EvaluationResult,
  HistoricalIncident,
  IncidentRecord,
  IncidentReportData,
  IngestionSummary,
  PlatformConfig,
  PlaybookDefinition,
  SampleBundleItem,
} from "./types";

const DEFAULT_VERCEL_API_BASE = "https://nirnay-1uup.onrender.com";

function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (typeof window !== "undefined" && window.location.hostname.endsWith(".vercel.app")) {
    return DEFAULT_VERCEL_API_BASE;
  }
  return "";
}

export const API_BASE = resolveApiBase();

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(url), {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed?.detail === "string") message = parsed.detail;
    } catch {
      /* plain text error */
    }
    throw new Error(message || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  getSummary: () => req<DashboardSummary>("/api/dashboard/summary"),
  listIncidents: () => req<IncidentRecord[]>("/api/incidents"),
  incidentStamps: () => req<Record<string, string>>("/api/incident-stamps"),
  downloadReportPdf: async (id: string): Promise<Blob> => {
    const res = await fetch(apiUrl(`/api/incidents/${encodeURIComponent(id)}/report.pdf`));
    if (!res.ok) throw new Error((await res.text()) || `PDF export failed (${res.status})`);
    return res.blob();
  },
  getReport: (id: string) => req<IncidentReportData>(`/api/incidents/${encodeURIComponent(id)}/report`),
  getIncident: (id: string) => req<IncidentRecord>(`/api/incidents/${encodeURIComponent(id)}`),
  ingestBundle: (bundle: Record<string, unknown>, sourceBundleId?: string, runAsync = true) =>
    req<IncidentRecord>("/api/incidents/ingest", {
      method: "POST",
      body: JSON.stringify({ bundle, source_bundle_id: sourceBundleId ?? null, run_async: runAsync }),
    }),
  previewFlexible: (payload: unknown, title?: string) =>
    req<IngestionSummary>("/api/incidents/ingest-flexible/preview", {
      method: "POST",
      body: JSON.stringify({ payload, title: title || null }),
    }),
  ingestFlexible: (payload: unknown, title?: string) =>
    req<{ incident: IncidentRecord; ingestion_summary: IngestionSummary }>("/api/incidents/ingest-flexible", {
      method: "POST",
      body: JSON.stringify({ payload, title: title || null, run_async: true }),
    }),
  replayIncident: (id: string, runAsync = true) =>
    req<IncidentRecord>(`/api/incidents/${encodeURIComponent(id)}/replay?run_async=${runAsync}`, {
      method: "POST",
    }),
  submitDecision: (id: string, decision: ApprovalDecisionType, reviewer: string, notes: string) =>
    req<IncidentRecord>(`/api/incidents/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify({ decision, reviewer, notes }),
    }),
  listHistory: (q = "", failureClass = "") =>
    req<HistoricalIncident[]>(
      `/api/history?q=${encodeURIComponent(q)}&failure_class=${encodeURIComponent(failureClass)}`
    ),
  listConnectors: () => req<ConnectorConfig[]>("/api/connectors"),
  testConnector: (id: string, operation = "write_table") =>
    req<ConnectorConfig>(`/api/connectors/${encodeURIComponent(id)}/test`, {
      method: "POST",
      body: JSON.stringify({ operation }),
    }),
  listAudit: (q = "", category = "", incidentId = "") =>
    req<AuditEntry[]>(
      `/api/audit?q=${encodeURIComponent(q)}&category=${encodeURIComponent(category)}&incident_id=${encodeURIComponent(incidentId)}`
    ),
  getConfig: () => req<PlatformConfig>("/api/config"),
  updateConfig: (cfg: PlatformConfig) =>
    req<PlatformConfig>("/api/config", { method: "PUT", body: JSON.stringify(cfg) }),
  getLlmStatus: () =>
    req<import("./types").LlmStatus>("/api/config/llm-status"),
  saveApiKey: (provider: string, api_key: string, switch_to_llm_mode = true) =>
    req<import("./types").LlmStatus>("/api/config/api-key", {
      method: "POST",
      body: JSON.stringify({ provider, api_key, switch_to_llm_mode }),
    }),
  listPlaybooks: () => req<PlaybookDefinition[]>("/api/playbooks"),
  upsertPlaybook: (pb: PlaybookDefinition) =>
    req<PlaybookDefinition>("/api/playbooks", { method: "POST", body: JSON.stringify(pb) }),
  listSampleBundles: () => req<SampleBundleItem[]>("/api/testing/bundles"),
  runEvaluation: (payload: {
    bundle_id?: string;
    custom_bundle?: Record<string, unknown>;
    ground_truth?: Record<string, unknown>;
  }) =>
    req<{ incident: IncidentRecord; evaluation: EvaluationResult | null }>("/api/testing/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  listEvaluations: () => req<EvaluationResult[]>("/api/testing/evaluations"),
};

export function triggerDownload(url: string, filename: string) {
  const resolved = apiUrl(url);
  if (API_BASE) {
    fetch(resolved)
      .then((res) => {
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        return res.blob();
      })
      .then((blob) => {
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = objUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
      })
      .catch(() => {
        window.open(resolved, "_blank", "noopener,noreferrer");
      });
    return;
  }

  const a = document.createElement("a");
  a.href = resolved;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
