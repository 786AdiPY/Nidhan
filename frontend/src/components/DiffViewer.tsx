import React from "react";
import { ShieldCheck } from "lucide-react";

export function DiffViewer({ diff, title }: { diff: string; title?: string }) {
  const lines = (diff || "").split("\n");
  return (
    <div className="rounded-xl border border-slate-800 bg-[#070B12] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-[#0B111D]">
        <span className="font-mono text-xs text-slate-300">{title || "Proposed Patch Preview"}</span>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40">
          <ShieldCheck className="w-3 h-3" />
          PROPOSED — NOT APPLIED
        </span>
      </div>
      <div className="p-3 overflow-x-auto font-mono text-xs leading-6">
        {lines.map((line, i) => {
          let cls = "text-slate-300";
          if (line.startsWith("+") && !line.startsWith("+++")) {
            cls = "bg-emerald-500/10 text-emerald-300";
          } else if (line.startsWith("-") && !line.startsWith("---")) {
            cls = "bg-rose-500/10 text-rose-300";
          } else if (line.startsWith("@@") || line.startsWith("#")) {
            cls = "text-cyan-400/90";
          }
          return (
            <div key={i} className={`px-2 rounded ${cls} whitespace-pre`}>
              {line || " "}
            </div>
          );
        })}
      </div>
    </div>
  );
}
