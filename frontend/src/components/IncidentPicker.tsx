import React from "react";
import type { IncidentRecord } from "../types";

/** A compact selector for pages that act on one investigation (Resolution, Approvals). */
export function IncidentPicker({
  incidents,
  value,
  onChange,
}: {
  incidents: IncidentRecord[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (incidents.length === 0) return null;
  return (
    <label className="flex items-center gap-2 text-xs text-mute-2">
      <span className="font-mono uppercase">Investigation</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-[28rem] truncate rounded-lg border border-line-strong bg-inset px-3 py-2 text-[13px] text-ink focus:border-accent focus:outline-none"
      >
        {incidents.map((i) => (
          <option key={i.incident_id} value={i.incident_id}>
            {i.incident_id} · {i.title}
          </option>
        ))}
      </select>
    </label>
  );
}
