import JSZip from "jszip";
import type { SubmissionPayload } from "../types";

/** Mirrors the backend's text-adapter extensions; anything else is reported, never silently dropped. */
const TEXT_EXTS = new Set([".json", ".jsonl", ".yaml", ".yml", ".csv", ".log", ".txt", ".diff", ".patch", ".md"]);

/** Backend rejects request bodies above NIRNAY_MAX_INGEST_BYTES (2 MB default); stay under it. */
export const MAX_BUNDLE_BYTES = 1_800_000;
const MAX_FILES = 400;

export interface ReadResult {
  files: Record<string, string>;
  skipped: string[];
  totalBytes: number;
  errors: string[];
}

function extOf(name: string): string {
  const base = name.split("/").pop() ?? name;
  const i = base.lastIndexOf(".");
  return i <= 0 ? "" : base.slice(i).toLowerCase();
}

function cleanPath(path: string): string {
  return path
    .replaceAll("\\", "/")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .join("/");
}

function isNoise(path: string): boolean {
  return path.startsWith("__MACOSX/") || path.split("/").some((s) => s === ".DS_Store" || s === ".git");
}

/** Read dropped/selected files (loose files, a folder, or ZIP archives) into the backend's virtual file map. */
export async function readSubmittedFiles(list: File[]): Promise<ReadResult> {
  const out: ReadResult = { files: {}, skipped: [], totalBytes: 0, errors: [] };

  const add = (rawPath: string, text: string) => {
    const path = cleanPath(rawPath);
    if (!path || isNoise(path)) return;
    const bytes = new Blob([text]).size;
    if (Object.keys(out.files).length >= MAX_FILES) {
      out.skipped.push(`${path} (file-count limit ${MAX_FILES})`);
      return;
    }
    if (out.totalBytes + bytes > MAX_BUNDLE_BYTES) {
      out.skipped.push(`${path} (bundle size limit ${(MAX_BUNDLE_BYTES / 1e6).toFixed(1)} MB)`);
      return;
    }
    let key = path;
    for (let n = 2; key in out.files; n++) key = `${path} (${n})`;
    out.files[key] = text;
    out.totalBytes += bytes;
  };

  for (const file of list) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    try {
      if (extOf(file.name) === ".zip") {
        const zip = await JSZip.loadAsync(file);
        for (const entry of Object.values(zip.files)) {
          if (entry.dir) continue;
          const path = cleanPath(entry.name);
          if (!path || isNoise(path)) continue;
          const ext = extOf(path);
          if (ext && !TEXT_EXTS.has(ext)) {
            out.skipped.push(`${path} (unsupported type ${ext})`);
            continue;
          }
          add(`${file.name.replace(/\.zip$/i, "")}/${path}`, await entry.async("string"));
        }
      } else {
        const ext = extOf(file.name);
        if (ext && !TEXT_EXTS.has(ext)) {
          out.skipped.push(`${rel} (unsupported type ${ext})`);
          continue;
        }
        add(rel, await file.text());
      }
    } catch (err) {
      out.errors.push(`${file.name}: ${err instanceof Error ? err.message : "could not be read"}`);
    }
  }
  return out;
}

/** Build the payload for /ingest-flexible. Files + description may be combined; either alone is valid. */
export function buildPayload(sub: SubmissionPayload): unknown {
  const hasFiles = Object.keys(sub.files).length > 0;
  const description = sub.description?.trim();
  if (!hasFiles) return description ?? "";
  const payload: Record<string, unknown> = { files: sub.files };
  if (description) payload.description = description;
  if (sub.title?.trim()) payload.title = sub.title.trim();
  return payload;
}

export function hasInput(sub: SubmissionPayload): boolean {
  return Object.keys(sub.files).length > 0 || Boolean(sub.description?.trim());
}

export async function sha256Hex(text: string): Promise<string> {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "unavailable";
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
