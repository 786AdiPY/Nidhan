import React, { useMemo, useState } from "react";
import { Lock, Plug, RefreshCcw } from "lucide-react";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import type { ConnectorConfig } from "../types";

type Category = ConnectorConfig["category"];

/** Tabs group connectors by what an investigator uses them for. */
const TABS: Array<{ id: string; label: string; categories: Category[] }> = [
  { id: "all", label: "All", categories: [] },
  { id: "code", label: "Source control", categories: ["github"] },
  { id: "telemetry", label: "Telemetry", categories: ["logs_metrics", "kubernetes"] },
  { id: "data", label: "Data platform", categories: ["data_platform"] },
  { id: "cloud", label: "Cloud", categories: ["cloud_gcp", "cloud_aws", "cloud_azure"] },
  { id: "collab", label: "Ticketing & chat", categories: ["ticketing_chat"] },
];

const STATUS: Record<ConnectorConfig["status"], { label: string; dot: string }> = {
  CONNECTED: { label: "Connected", dot: "bg-emerald-500" },
  DEGRADED: { label: "Degraded", dot: "bg-amber-500" },
  DISCONNECTED: { label: "Not connected", dot: "bg-mute-3" },
};

function formatTested(ts?: string | null): string {
  if (!ts) return "Never tested";
  return `Tested ${ts.replace("T", " ").slice(0, 16)}Z`;
}

export function Connectors({
  connectors,
  onTestConnector,
}: {
  connectors: ConnectorConfig[];
  onTestConnector: (id: string, operation?: string) => Promise<void>;
}) {
  const [tab, setTab] = useState("all");
  const [testingId, setTestingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const connected = connectors.filter((c) => c.status === "CONNECTED").length;

  const tabs = useMemo(
    () =>
      TABS.map((t) => ({
        ...t,
        count: t.id === "all" ? connectors.length : connectors.filter((c) => t.categories.includes(c.category)).length,
      })).filter((t) => t.id === "all" || t.count > 0),
    [connectors]
  );

  const visible = useMemo(() => {
    const cats = TABS.find((t) => t.id === tab)?.categories ?? [];
    return tab === "all" ? connectors : connectors.filter((c) => cats.includes(c.category));
  }, [connectors, tab]);

  const test = async (id: string) => {
    setTestingId(id);
    setError(null);
    try {
      await onTestConnector(id);
    } catch (err) {
      setError(err instanceof Error ? err.message.slice(0, 200) : "Connection test failed");
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        page="connectors"
        section="System"
        title="Connectors"
        icon={<Plug className="size-6 text-mute-2" />}
        description="Systems the agents can read from during an investigation."
        actions={
          <span className="inline-flex items-center gap-2 text-xs text-mute-2">
            <Lock className="w-3.5 h-3.5" />
            Read-only · {connected} of {connectors.length} connected
          </span>
        }
      />

      <div role="tablist" aria-label="Connector categories" className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 -mb-px text-[13px] font-medium border-b-2 cursor-pointer transition-colors ${
              tab === t.id ? "border-accent text-strong" : "border-transparent text-mute hover:text-ink"
            }`}
          >
            {t.label} <span className="font-mono text-[11px] text-mute-3">{t.count}</span>
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-sm text-rose-400">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <EmptyState title="No connectors" hint="Nothing is registered in this category." />
      ) : (
        <ul className="rounded-xl panel-surface divide-y divide-line-soft">
          {visible.map((c) => {
            const st = STATUS[c.status];
            const live = c.status === "CONNECTED";
            return (
              <li key={c.connector_id} className="p-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div className="min-w-0 flex-1 basis-80 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="text-[15px] font-semibold text-strong">{c.name}</h3>
                    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
                      <span className={`size-1.5 rounded-full ${st.dot}`} />
                      {st.label}
                    </span>
                  </div>

                  <p className="text-[13px] text-mute leading-relaxed">{c.last_probe_result}</p>

                  <div className="flex flex-wrap gap-1.5">
                    {c.scopes.map((sc) => (
                      <span key={sc} className="px-2 py-0.5 rounded-md bg-inset border border-line font-mono text-[11px] text-ink-2">
                        {sc}
                      </span>
                    ))}
                  </div>

                  <div className="font-mono text-[11px] text-mute-3 break-all">
                    {c.endpoint}
                    {live && c.credential_hint ? ` · ${c.credential_hint}` : ""} · {formatTested(c.last_tested_at)}
                  </div>

                  {live && c.sample_resources.length > 0 && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-accent-soft">Readable resources ({c.sample_resources.length})</summary>
                      <ul className="mt-2 space-y-1 font-mono text-ink-2 break-all">
                        {c.sample_resources.map((r, i) => (
                          <li key={i}>{JSON.stringify(r)}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </div>

                <button
                  type="button"
                  disabled={testingId === c.connector_id}
                  onClick={() => test(c.connector_id)}
                  className="shrink-0 px-3.5 py-2 rounded-lg border border-line-strong text-[13px] font-medium text-ink hover:bg-hover disabled:opacity-50 flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 ${testingId === c.connector_id ? "animate-spin" : ""}`} />
                  {testingId === c.connector_id ? "Testing…" : "Test connection"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
