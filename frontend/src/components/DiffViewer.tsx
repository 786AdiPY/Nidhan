import React, { useState } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";

export function DiffViewer({ diff, title }: { diff: string; title?: string }) {
  const [copied, setCopied] = useState(false);
  const lines = (diff || "").split("\n");

  const copyDiff = async () => {
    try {
      await navigator.clipboard.writeText(diff || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#060911] overflow-hidden shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-white/[0.07] bg-[#0B111E]">
        <span className="font-mono text-xs text-slate-300">{title || "Proposed Patch Preview"}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={copyDiff}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-slate-300 font-mono text-[10px] cursor-pointer"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            {copied ? "Copied" : "Copy Patch"}
          </button>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40">
            <ShieldCheck className="w-3 h-3" />
            PROPOSED — NOT APPLIED
          </span>
        </div>
      </div>
      <div className="p-3 overflow-x-auto font-mono text-xs leading-6">
        {lines.map((line, i) => {
          let cls = "text-slate-300";
          if (line.startsWith("+") && !line.startsWith("+++")) {
            cls = "bg-emerald-500/12 text-emerald-300 border-l-2 border-emerald-400/70";
          } else if (line.startsWith("-") && !line.startsWith("---")) {
            cls = "bg-rose-500/12 text-rose-300 border-l-2 border-rose-400/70";
          } else if (line.startsWith("@@") || line.startsWith("#")) {
            cls = "text-cyan-400/90";
          }
          return (
            <div key={i} className={`flex items-start gap-3 px-2 rounded ${cls} whitespace-pre`}>
              <span className="select-none text-[10px] text-slate-600 w-6 text-right shrink-0">{i + 1}</span>
              <span>{line || " "}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
