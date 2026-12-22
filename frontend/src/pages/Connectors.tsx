import React, { useState } from "react";
import { CheckCircle2, Database, Eye, Lock, Plug, RefreshCcw, ShieldAlert } from "lucide-react";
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

  const runProbe = async (id: string, op = "write_table") => {
    setTestingId(id);
    try {
      await onTestConnector(id, op);
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <Plug className="w-5 h-5 text-cyan-400" />
          Read-Only Data & Engineering Connectors
        </h1>
        <p className="text-xs text-slate-400">
          All integrations enforce strict READ_ONLY scopes at both credential and tool-proxy layers. Write probes are actively blocked and audited.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {connectors.map((c) => (
          <div key={c.connector_id} className="p-5 rounded-xl bg-[#0F1623] border border-slate-800 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-100">{c.name}</h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-mono text-[10px]">
                    {c.status}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-1">{c.endpoint}</div>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-mono text-[10px]">
                <Lock className="w-3 h-3" />
                {c.access_mode}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase text-slate-500">Enforced Read-Only Scopes</div>
              <div className="flex flex-wrap gap-1.5">
                {c.scopes.map((sc) => (
                  <span key={sc} className="px-2 py-0.5 rounded bg-[#090D16] border border-slate-800 font-mono text-[11px] text-slate-300">
                    {sc}
                  </span>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#090D16] border border-slate-800 text-xs space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                <span>Credential Ref: {c.credential_hint}</span>
                <span>Tested: {c.last_tested_at ?? "—"}</span>
              </div>
              <div className="text-emerald-300 flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{c.last_probe_result}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={testingId === c.connector_id}
                onClick={() => runProbe(c.connector_id, "commit_patch")}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-cyan-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCcw className={`w-3.5 h-3.5 ${testingId === c.connector_id ? "animate-spin" : ""}`} />
                Test Connection & Write-Block
              </button>
              <button
                type="button"
                onClick={() => setInspecting(inspecting?.connector_id === c.connector_id ? null : c)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                Inspect Available Data ({c.sample_resources.length})
              </button>
            </div>

            {inspecting?.connector_id === c.connector_id && (
              <div className="p-3 rounded-lg bg-[#070B12] border border-slate-800 space-y-1.5 text-xs font-mono">
                <div className="text-[10px] text-slate-400 uppercase flex items-center gap-1.5">
                  <Database className="w-3 h-3 text-cyan-400" />
                  Readable Assets Snapshot
                </div>
                {c.sample_resources.map((r, i) => (
                  <div key={i} className="text-slate-300">
                    {JSON.stringify(r)}
                  </div>
                ))}
                <div className="text-[10px] text-amber-300 flex items-center gap-1 pt-1">
                  <ShieldAlert className="w-3 h-3" />
                  Write/DDL/IAM mutation APIs disabled by ReadOnlyToolkit.
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
