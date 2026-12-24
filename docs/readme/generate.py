#!/usr/bin/env python3
"""Regenerates the animated SVGs used by the top-level README. Stdlib only.

    python docs/readme/generate.py
"""
import math
import random
from html import escape
from pathlib import Path

OUT = Path(__file__).parent
SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Helvetica,Arial,sans-serif"
MONO = "ui-monospace,SFMono-Regular,'Cascadia Code',Menlo,Consolas,monospace"
THEMES = {
    "dark": dict(bg="#0a0a0a", ink="#ffffff", mute="#8f8f8f", line="#262626", card="#101010", accent="#4f94ff", soft="#8db8ff"),
    "light": dict(bg="#f6f5f1", ink="#0a0a0a", mute="#6b6962", line="#dedcd4", card="#ffffff", accent="#1f5fe0", soft="#3f74e0"),
}
GLYPHS = {
    "N": ["#...#", "##..#", "##..#", "#.#.#", "#.#.#", "#.#.#", "#..##", "#..##", "#...#"],
    "I": ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
    "R": ["####.", "#...#", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#", "#...#"],
    "A": ["..#..", ".#.#.", "#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "Y": ["#...#", "#...#", ".#.#.", ".#.#.", "..#..", "..#..", "..#..", "..#..", "..#.."],
}
REDUCED = "@media (prefers-reduced-motion:reduce){*{animation:none!important;opacity:1!important;transform:none!important}}"


def svg(w, h, body, style=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
            f"<style>{style}{REDUCED}</style>{body}</svg>\n")


def contour(y, amp, phase, w):
    pts = [f"{x},{y + amp * math.sin(x / 140 + phase) + amp * .5 * math.sin(x / 57 + phase * 2):.1f}" for x in range(-20, w + 21, 20)]
    return "M" + " L".join(pts)


def hero(t):
    W, H, cell = 1200, 420, 26
    rnd = random.Random(7)
    cols = 6 * 5 + 5
    x0, y0 = (W - cols * cell) / 2, 62
    lines = "".join(
        f'<path d="{contour(34 + i * 46, 14 + (i % 3) * 6, i * 1.3, W)}" fill="none" class="c" '
        f'stroke="{t["accent"] if i % 4 == 1 else t["line"]}" stroke-width="1.4" opacity="{.55 if i % 4 == 1 else .8}" '
        f'style="animation-duration:{9 + i % 4 * 3}s"/>' for i in range(9))
    cells, cx = [], 0
    for ch in "NIRNAY":
        for row, bits in enumerate(GLYPHS[ch]):
            for col, b in enumerate(bits):
                if b == "#":
                    x, y = x0 + (cx + col) * cell, y0 + row * cell
                    cells.append(
                        f'<rect x="{x}" y="{y}" width="{cell - 2}" height="{cell - 2}" fill="{t["ink"]}" class="p" '
                        f'style="--dx:{rnd.randint(-240, 240)}px;--dy:{rnd.randint(-160, 160)}px;'
                        f'animation-delay:{.15 + (cx + col) * .025 + rnd.random() * .5:.2f}s"/>')
        cx += 6
    style = (
        ".p{animation:in 1.4s cubic-bezier(.22,1,.36,1) both}"
        "@keyframes in{from{opacity:0;transform:translate(var(--dx),var(--dy))}to{opacity:1;transform:none}}"
        ".c{stroke-dasharray:420 60;animation:flow linear infinite}@keyframes flow{to{stroke-dashoffset:-960}}"
        ".s{animation:scan 5s ease-in-out 2.4s infinite;opacity:0}"
        "@keyframes scan{0%{transform:translateY(0);opacity:0}10%,90%{opacity:1}100%{transform:translateY(230px);opacity:0}}"
        ".t{animation:up .9s ease-out 1.5s both}@keyframes up{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}"
    )
    body = (
        f'<rect width="{W}" height="{H}" rx="18" fill="{t["bg"]}"/>{lines}{"".join(cells)}'
        f'<g class="s"><rect x="{x0 - 20}" y="{y0}" width="{cols * cell + 40}" height="3" fill="{t["accent"]}"/>'
        f'<rect x="{x0 - 20}" y="{y0 - 9}" width="{cols * cell + 40}" height="21" fill="{t["accent"]}" opacity=".18"/></g>'
        f'<g class="t" font-family="{SANS}" text-anchor="middle">'
        f'<text x="{W / 2}" y="350" font-size="30" font-weight="600" fill="{t["ink"]}">The alert fires where the fault isn’t.</text>'
        f'<text x="{W / 2}" y="386" font-size="17" fill="{t["mute"]}" font-family="{MONO}" letter-spacing="3">'
        "READ-ONLY · EVIDENCE-GROUNDED · HUMAN-APPROVED</text></g>")
    return svg(W, H, body, style)


def pipeline(t):
    W, H = 1200, 250
    names = ["Detect", "Investigate", "Hypothesize", "Challenge", "Verify", "Root cause", "Remediate", "Approve"]
    subs = ["severity", "read-only tools", "2–3 causes", "try to disprove", "score + loop", "cite or drop", "propose only", "human gate"]
    step, x0, y = 146, 86, 92
    body = [f'<rect width="{W}" height="{H}" rx="18" fill="{t["bg"]}"/>',
            f'<line x1="{x0}" y1="{y}" x2="{x0 + 7 * step}" y2="{y}" stroke="{t["line"]}" stroke-width="2"/>',
            f'<line x1="{x0}" y1="{y}" x2="{x0 + 7 * step}" y2="{y}" stroke="{t["accent"]}" stroke-width="2" class="f"/>']
    for i, (n, s) in enumerate(zip(names, subs)):
        x = x0 + i * step
        body.append(
            f'<circle cx="{x}" cy="{y}" r="25" fill="{t["card"]}" stroke="{t["line"]}" stroke-width="2"/>'
            f'<circle cx="{x}" cy="{y}" r="25" fill="none" stroke="{t["accent"]}" stroke-width="3" class="n" style="animation-delay:{i * .8}s"/>'
            f'<g font-family="{SANS}" text-anchor="middle"><text x="{x}" y="{y + 5}" font-size="14" font-family="{MONO}" fill="{t["ink"]}">{i + 1:02d}</text>'
            f'<text x="{x}" y="{y + 56}" font-size="16" font-weight="600" fill="{t["ink"]}">{n}</text>'
            f'<text x="{x}" y="{y + 77}" font-size="12" fill="{t["mute"]}">{s}</text></g>')
    a, b = x0 + 4 * step, x0 + step
    body.append(
        f'<path d="M{a},{y - 28} C{a},18 {b},18 {b},{y - 31}" fill="none" stroke="{t["soft"]}" stroke-width="2" stroke-dasharray="6 7" class="l"/>'
        f'<path d="M{b - 6},{y - 39} L{b},{y - 29} L{b + 6},{y - 39}" fill="none" stroke="{t["soft"]}" stroke-width="2"/>'
        f'<text x="{(a + b) / 2}" y="26" text-anchor="middle" font-family="{MONO}" font-size="12" fill="{t["mute"]}">thin or conflicting evidence → loop (max 3)</text>')
    style = (".f{stroke-dasharray:60 1100;animation:run 6.4s linear infinite}@keyframes run{from{stroke-dashoffset:60}to{stroke-dashoffset:-1022}}"
             ".n{opacity:0;animation:on 6.4s linear infinite}@keyframes on{0%,10%{opacity:1}18%,100%{opacity:0}}"
             ".l{animation:dash 1.2s linear infinite}@keyframes dash{to{stroke-dashoffset:-26}}")
    return svg(W, H, "".join(body), style)


# Lines copied from a real `nirnay investigate` run (offline evaluation mode), shortened to fit.
SESSION = [
    ("cmd", "nirnay investigate ./incident.json"),
    ("dim", "Validation: Passed   Alerts: 2   Evidence items: 9"),
    ("ok", "✓ Detection      SEV1 · first affected: dbt_finance_orders_mart"),
    ("tool", "    ↳ tool      query_logs (READ_ONLY) -> 2 evidence item(s)"),
    ("tool", "    ↳ tool      read_git_diff (READ_ONLY) -> 1 evidence item(s)"),
    ("tool", "    ↳ evidence  EV-003: Git change a94c21f8 in schemas/orders_v2.avsc"),
    ("ok", "✓ Hypotheses     3 competing hypotheses"),
    ("ok", "✓ Challenger     adversarial challenge completed"),
    ("ok", "✓ Verifier       Confidence=85%, Evidence coverage=100%"),
    ("ok", "✓ Remediation    code_change, STATUS: NOT APPLIED"),
    ("ok", "✓ Approval gate  stopped at mandatory human approval"),
    ("out", "Root cause: schema change in 'orders_cdc_ingest' (85% confidence)"),
]


def terminal(os_name):
    W, H = 900, 450
    mac = os_name == "mac"
    bg, bar = ("#0d0d0f", "#1b1b1e") if mac else ("#0c0c0c", "#202020")
    body = [f'<rect width="{W}" height="{H}" rx="{12 if mac else 8}" fill="{bg}" stroke="#333"/>',
            f'<path d="M0 40V{12 if mac else 8}Q0 0 {12 if mac else 8} 0H{W - (12 if mac else 8)}Q{W} 0 {W} {12 if mac else 8}V40Z" fill="{bar}"/>']
    if mac:
        body += [f'<circle cx="{22 + i * 20}" cy="20" r="6" fill="{c}"/>' for i, c in enumerate(["#ff5f57", "#febc2e", "#28c840"])]
        body.append(f'<text x="{W / 2}" y="25" text-anchor="middle" font-family="{SANS}" font-size="13" fill="#9a9a9a">nirnay — zsh</text>')
        prompt = "➜ ~ "
    else:
        body.append(f'<path d="M10 40V14q0-6 6-6h210q6 0 6 6v26Z" fill="{bg}"/>'
                    f'<text x="24" y="28" font-family="{SANS}" font-size="12" fill="#ddd">&gt;_  Windows PowerShell</text>'
                    f'<g stroke="#bbb" stroke-width="1" fill="none"><path d="M{W - 112} 20h10"/><rect x="{W - 72}" y="15" width="10" height="10"/>'
                    f'<path d="M{W - 32} 15l10 10M{W - 22} 15l-10 10"/></g>')
        prompt = "PS C:\\nirnay&gt; "
    colors = dict(cmd="#ffffff", dim="#8a8a8a", ok="#d6d6d6", tool="#7d8ea8", out="#8db8ff")
    total, css = 14.0, []
    for i, (kind, text) in enumerate(SESSION):
        y = 74 + i * 29 + (8 if kind == "out" else 0)
        at = (0.4 if i == 0 else 2.4 + (i - 1) * .6) / total * 100
        css.append(f".l{i}{{animation:k{i} {total}s infinite}}@keyframes k{i}{{0%,{at:.2f}%{{opacity:0}}{at + 1:.2f}%,96%{{opacity:1}}100%{{opacity:0}}}}")
        t = escape(text)
        if t.startswith("✓"):
            t = f'<tspan fill="#3fd07a">✓</tspan>{t[1:]}'
        pre = f'<tspan fill="#4f94ff">{prompt}</tspan>' if kind == "cmd" else ""
        body.append(f'<text class="l{i}" x="22" y="{y}" xml:space="preserve" font-family="{MONO}" font-size="14.5" fill="{colors[kind]}">{pre}{t}</text>')
    return svg(W, H, "".join(body), "".join(css))


if __name__ == "__main__":
    for name, theme in THEMES.items():
        (OUT / f"hero-{name}.svg").write_text(hero(theme), encoding="utf-8")
        (OUT / f"pipeline-{name}.svg").write_text(pipeline(theme), encoding="utf-8")
    for os_name in ("mac", "windows"):
        (OUT / f"terminal-{os_name}.svg").write_text(terminal(os_name), encoding="utf-8")
