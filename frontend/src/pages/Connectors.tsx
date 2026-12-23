import React, { useState } from "react";
import { CheckCircle2, Database, Eye, Lock, Plug, RefreshCcw, ShieldAlert, XCircle } from "lucide-react";
import type { ConnectorConfig } from "../types";

export function Connectors({
  connectors,
  onTestConnector,
}: {
  connectors: ConnectorConfig[];
  onTestConnector: (id: string, operation?: string) => Promise<void>;
}) {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<ConnectorConfig | null>(null);

  const connectedCount = connectors.filter((c) => c.status === "CONNECTED").length;
  const disconnectedCount = connectors.length - connectedCount;

  const runProbe = async (id: string, op = "write_table") => {
    setTestingId(id);
    try {
      await onTestConnector(id, op);
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#162544] tracking-tight flex items-center gap-2.5">
            <Plug className="w-5 h-5 text-[#2C4A8F]" />
            Read-Only Connectors
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            All integrations enforce strict READ_ONLY scopes and report actual local configuration state. Disconnected integrations never appear as connected.
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-xs">
          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
            {connectedCount} Connected
          </span>
          <span className="px-3 py-1.5 rounded-lg bg-[#FAFBF5] border border-[#CBD8E6] text-[#475569] font-semibold">
            {disconnectedCount} Not Connected
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {connectors.map((c) => {
          const isConnected = c.status === "CONNECTED";
          const isDegraded = c.status === "DEGRADED";
          const badgeClass = isConnected
            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
            : isDegraded
              ? "bg-amber-50 border-amber-200 text-amber-800"
              : "bg-slate-100 border-slate-300 text-slate-700";
          const statusLabel = isConnected ? "CONNECTED" : isDegraded ? "DEGRADED" : "NOT CONNECTED";

          return (
            <div key={c.connector_id} className="p-6 rounded-xl panel-surface space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-bold text-[#162544]">{c.name}</h3>
                    <span className={`px-2.5 py-0.5 rounded-full border font-mono text-xs font-semibold ${badgeClass}`}>
                      {statusLabel}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-[#526580] mt-1">{c.endpoint}</div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#84D8EB]/30 border border-[#4489BE]/35 text-[#2C4A8F] font-mono text-xs font-semibold shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                  {c.access_mode}
                </span>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-mono font-semibold uppercase text-[#526580]">Enforced Read-Only Scopes</div>
                <div className="flex flex-wrap gap-1.5">
                  {c.scopes.map((sc) => (
                    <span key={sc} className="px-2.5 py-1 rounded-lg panel-inset font-mono text-xs text-[#162544]">
                      {sc}
                    </span>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl panel-inset text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[#526580]">
                  <span>Credential Ref: {c.credential_hint}</span>
                  <span>Tested: {c.last_tested_at ?? "Never"}</span>
                </div>
                <div
                  className={`font-medium flex items-start gap-2 text-[13px] ${
                    isConnected ? "text-emerald-800" : isDegraded ? "text-amber-800" : "text-slate-700"
                  }`}
                >
                  {isConnected ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                  ) : isDegraded ? (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  ) : (
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" />
                  )}
                  <span>{c.last_probe_result}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={testingId === c.connector_id}
                  onClick={() => runProbe(c.connector_id, "commit_patch")}
                  className="px-3.5 py-2 rounded-xl bg-[#2C4A8F] hover:bg-[#223B75] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 ${testingId === c.connector_id ? "animate-spin" : ""}`} />
                  Test Connection & Write-Block
                </button>
                <button
                  type="button"
                  onClick={() => setInspecting(inspecting?.connector_id === c.connector_id ? null : c)}
                  className="px-3.5 py-2 rounded-xl bg-[#F7F8F0] hover:bg-[#EAEAD8] border border-[#CBD8E6] text-[#162544] text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Eye className="w-3.5 h-3.5 text-[#4489BE]" />
                  Inspect Readable Assets ({c.sample_resources.length})
                </button>
              </div>

              {inspecting?.connector_id === c.connector_id && (
                <div className="p-4 rounded-xl bg-[#FAFAF4] border border-[#DCE5EE] space-y-2 text-xs font-mono">
                  <div className="text-xs font-bold text-[#2C4A8F] uppercase flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5" />
                    Readable Assets Snapshot
                  </div>
                  {c.sample_resources.length > 0 ? (
                    c.sample_resources.map((r, i) => (
                      <div key={i} className="text-[#334155] break-all">
                        {JSON.stringify(r)}
                      </div>
                    ))
                  ) : (
                    <div className="text-[#526580]">
                      No live resources retrieved while connector is disconnected.
                    </div>
                  )}
                  <div className="text-xs text-amber-800 font-medium flex items-center gap-1.5 pt-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Write/DDL/IAM mutation APIs disabled by ReadOnlyToolkit.
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
