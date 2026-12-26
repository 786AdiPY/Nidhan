"""PDF rendering of the structured incident report (same data as the CLI/web report, nothing extra).

Styled like the NIRNAY design document: monochrome, small-caps eyebrow, large heading, grey cards, black table headers
and a footer only. Uses the Vera fonts that ship with reportlab, so the output is identical on Windows, macOS and Linux.
"""
from __future__ import annotations

import io
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from backend.models import IncidentRecord
from backend.report_format import build_incident_report

_SUBS = {"→": "->", "↳": ">", "…": "...", "✓": "yes", "✗": "no", "≈": "~", "−": "-", "\u00a0": " ", "\u200b": ""}
_FONTS_READY = False
_GLYPHS: set[int] = set()


def _register_fonts() -> None:
    global _FONTS_READY, _GLYPHS
    if _FONTS_READY:
        return
    import reportlab
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.pdfmetrics import registerFontFamily
    from reportlab.pdfbase.ttfonts import TTFont

    fdir = Path(reportlab.__file__).parent / "fonts"
    for name, f in (("Vera", "Vera.ttf"), ("Vera-B", "VeraBd.ttf"), ("Vera-I", "VeraIt.ttf"), ("Vera-BI", "VeraBI.ttf")):
        pdfmetrics.registerFont(TTFont(name, str(fdir / f)))
    registerFontFamily("Vera", normal="Vera", bold="Vera-B", italic="Vera-I", boldItalic="Vera-BI")
    _GLYPHS = set(pdfmetrics.getFont("Vera").face.charToGlyph.keys())
    _FONTS_READY = True


def _t(text: Any) -> str:
    """XML-escape and replace characters the bundled font cannot draw."""
    s = str(text)
    for k, v in _SUBS.items():
        s = s.replace(k, v)
    s = "".join(ch if (ch in "\n\t" or ord(ch) in _GLYPHS) else "?" for ch in s)
    return escape(s)


def _mono_text(text: Any) -> str:
    """Courier (a built-in Type 1 font) only draws Latin-1."""
    s = str(text)
    for k, v in _SUBS.items():
        s = s.replace(k, v)
    return s.encode("latin-1", "replace").decode("latin-1")


def render_report_pdf(inc: IncidentRecord) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import (BaseDocTemplate, Frame, KeepTogether, PageTemplate, Paragraph, Preformatted, Spacer, Table,
                                    TableStyle)

    _register_fonts()
    rep = build_incident_report(inc)

    BLACK, INK, MUTE = colors.HexColor("#0b0b0b"), colors.HexColor("#1a1a1a"), colors.HexColor("#666666")
    CARD, LINE = colors.HexColor("#ededed"), colors.HexColor("#d6d6d6")
    PW, PH = A4
    MX, MT, MB = 17 * mm, 15 * mm, 16 * mm
    CW = PW - 2 * MX

    def S(name: str, **kw: Any) -> ParagraphStyle:
        base: dict[str, Any] = dict(fontName="Vera", fontSize=8.4, leading=11.4, textColor=INK)
        base.update(kw)
        return ParagraphStyle(name, **base)

    body = S("body")
    small = S("small", fontSize=7.6, leading=10.2)
    cap = S("cap", fontSize=7, leading=9, textColor=MUTE)
    cell = S("cell", fontSize=7.6, leading=9.8)
    cellb = S("cellb", parent=cell, fontName="Vera-B")
    head = S("head", fontName="Vera-B", fontSize=7.6, leading=9.4, textColor=colors.white)
    eyebrow = S("eyebrow", fontName="Vera-B", fontSize=7.2, leading=9, charSpace=0.6)
    h1 = S("h1", fontName="Vera-B", fontSize=21, leading=25)
    lede = S("lede", fontSize=10, leading=14, textColor=MUTE)
    h3 = S("h3", fontName="Vera-B", fontSize=10.4, leading=13, spaceBefore=11, spaceAfter=4, keepWithNext=1)
    lab = S("lab", fontName="Vera-B", fontSize=7.4, leading=9.4, textColor=MUTE, spaceBefore=6, spaceAfter=2, keepWithNext=1, charSpace=0.4)
    bullet = S("bullet", fontSize=8.2, leading=11, leftIndent=9, bulletIndent=0, spaceAfter=1.5)
    big = S("big", fontName="Vera-B", fontSize=12, leading=15)
    bigs = S("bigs", fontName="Vera-B", fontSize=9.4, leading=12)
    cardlab = S("cardlab", fontSize=7, leading=9, textColor=MUTE)
    mono = S("mono", fontName="Courier", fontSize=7.4, leading=9.6)

    def P(text: Any, style: ParagraphStyle = body) -> Paragraph:
        return Paragraph(_t(text), style)

    def bullets(items: list[str]) -> list:
        return [Paragraph(_t(i), bullet, bulletText="\u2022") for i in items]

    def table(rows: list[list[Any]], widths: list[float]) -> Table:
        data: list[list[Any]] = []
        for r, row in enumerate(rows):
            out = []
            for c, v in enumerate(row):
                if r == 0:
                    out.append(Paragraph(_t(v), head))
                elif c == 0:
                    out.append(Paragraph(_t(v), cellb))
                else:
                    out.append(Paragraph(_t(v), cell))
            data.append(out)
        t = Table(data, colWidths=widths, repeatRows=1)
        t.setStyle(TableStyle([
            ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 3.4), ("BOTTOMPADDING", (0, 0), (-1, -1), 3.4),
            ("LINEBELOW", (0, 1), (-1, -1), 0.4, LINE), ("BACKGROUND", (0, 0), (-1, 0), BLACK),
            ("LINEAFTER", (0, 0), (-2, 0), 1.2, colors.white),
        ]))
        return t

    def stats(items: list[tuple[str, str]]) -> Table:
        gap = 3 * mm
        w = (CW - gap * (len(items) - 1)) / len(items)
        row: list[Any] = []
        widths: list[float] = []
        for i, (v, label) in enumerate(items):
            row.append([P(v, big if len(v) <= 14 else bigs), Spacer(1, 1), P(label, cardlab)])
            widths.append(w)
            if i < len(items) - 1:
                row.append("")
                widths.append(gap)
        tb = Table([row], colWidths=widths)
        st = [("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
              ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7)]
        for i in range(0, len(row), 2):
            st.append(("BACKGROUND", (i, 0), (i, 0), CARD))
        tb.setStyle(TableStyle(st))
        return tb

    def callout(title: str, text: str, glyph: str = "i") -> Table:
        ic = Paragraph(f"<font name='Vera-B' size='12' color='white'>{_t(glyph)}</font>", S("ic", alignment=1))
        tb = Table([[ic, [P(title, S("ct", fontName="Vera-B", fontSize=8.8, leading=11)), Spacer(1, 1.5), P(text, small)]]],
                   colWidths=[11 * mm, CW - 11 * mm])
        tb.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (0, 0), BLACK), ("BACKGROUND", (1, 0), (1, 0), CARD), ("VALIGN", (0, 0), (0, 0), "MIDDLE"),
            ("VALIGN", (1, 0), (1, 0), "TOP"), ("LEFTPADDING", (1, 0), (1, 0), 8), ("RIGHTPADDING", (1, 0), (1, 0), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        return tb

    d, rc, ev, iv = rep["detection"], rep["root_cause"], rep["evidence"], rep["investigation"]
    unverified = rc["hypothesis_unverified"]
    verdict = d.get("verdict", "")

    story: list = [
        P(f"INCIDENT REPORT  \u00b7  {rep['incident_id']}", eyebrow), Spacer(1, 3),
        P(rep["title"], h1), Spacer(1, 3),
        P(f"{verdict}, {d['severity']}, {d['failure_domain']}. "
          + (f"Probable root cause at {rc['confidence_pct']}% confidence." if unverified else f"Root cause at {rc['confidence_pct']}% confidence."), lede),
        Spacer(1, 4),
    ]

    # 1 ----------------------------------------------------------------------------------------------------------
    story.append(P("1  Incident detection", h3))
    story.append(stats([(verdict or "-", "Verdict"), (d["severity"], "Severity"), (d["failure_domain"], "Failure domain"),
                        (f"{rc['confidence_pct']}%", "Confidence")]))
    if d["status"] != "Confirmed":
        story += [Spacer(1, 3), P(f"Detection status: {d['status']}", small)]

    # 2 ----------------------------------------------------------------------------------------------------------
    story.append(P("2  Root cause", h3))
    story.append(callout(f"Probable root cause  \u00b7  {rc['confidence_pct']}%" if unverified else f"Root cause  \u00b7  {rc['confidence_pct']}%",
                         rc["finding"], glyph="!" if unverified else "i"))
    if rc["causal_chain"]:
        story += [P("CAUSAL CHAIN", lab),
                  table([["Step", "Detail"]] + [[c["step"], c["detail"]] for c in rc["causal_chain"]], [CW * 0.2, CW * 0.8])]
    if rc["observed_facts"]:
        story += [P("OBSERVED FACTS", lab), *bullets(rc["observed_facts"])]
    if rc.get("to_confirm_next"):
        story += [P("TO CONFIRM NEXT", lab), *bullets(rc["to_confirm_next"])]

    # 3 ----------------------------------------------------------------------------------------------------------
    story.append(P("3  Investigation evidence", h3))
    if ev["key"]:
        story.append(table([["Evidence", "Source", "What it shows"]] + [[k["evidence_id"], k["source"], k["text"]] for k in ev["key"]],
                           [CW * 0.10, CW * 0.32, CW * 0.58]))
    if ev["timeline"]:
        story += [P("TIMELINE", lab),
                  table([["Time", "Component", "Event", "Evidence"]]
                        + [[t["timestamp"][:19].replace("T", " "), t["component"], t["event"][:160], t["evidence_id"]] for t in ev["timeline"]],
                        [CW * 0.21, CW * 0.26, CW * 0.41, CW * 0.12])]
    facts = []
    if ev["dependency_chain"]:
        facts.append("<b>Dependency chain:</b> " + _t("  ->  ".join(ev["dependency_chain"])))
    facts.append("<b>Affected components:</b> " + _t(", ".join(ev["affected_components"]) or "unknown"))
    if ev.get("further_downstream"):
        facts.append(f"<b>Surfaced at</b> {_t(ev['surfaced_at'])}<b>; further downstream:</b> " + _t(", ".join(ev["further_downstream"])))
    story += [Spacer(1, 5), *[Paragraph(f, small) for f in facts]]

    # 4 ----------------------------------------------------------------------------------------------------------
    story.append(P("4  Investigation status", h3))
    story.append(callout(f"Conclusion  \u00b7  {iv['conclusion']}", "Next step: " + iv["next_step"], glyph="i"))
    if iv["missing_evidence"]:
        story += [P("MISSING EVIDENCE", lab), *bullets(iv["missing_evidence"])]
    if iv.get("loop_record"):
        story += [P("INVESTIGATION LOOPS", lab), *bullets(iv["loop_record"])]
    if iv.get("rejected_claims"):
        story += [P("CLAIMS REJECTED FOR LACKING CITATIONS", lab), *bullets(iv["rejected_claims"])]
    if iv.get("llm_timings"):
        story += [Spacer(1, 3), P("LLM calls: " + "; ".join(iv["llm_timings"]), cap)]

    # 5 ----------------------------------------------------------------------------------------------------------
    rem = rep.get("remediation")
    h5 = P("5  Proposed remediation (not applied)", h3)
    if not rem:
        story.append(KeepTogether([h5, callout("No remediation proposed", "The root cause is not established well enough to suggest a safe change.", glyph="i")]))
    else:
        block: list = [h5, P(rem["title"], S("rt", fontName="Vera-B", fontSize=9.2, leading=12)), Spacer(1, 2), P(rem["change"]),
                       Spacer(1, 2), P(f"File / resource: {rem['file']}", cap)]
        patch_lines = [ln for ln in rem["patch"] if ln.strip() and ln.strip().upper() != "N/A"]
        if patch_lines:
            patch = Preformatted(_mono_text("\n".join(patch_lines)), mono)
            box = Table([[patch]], colWidths=[CW])
            box.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), CARD), ("LEFTPADDING", (0, 0), (-1, -1), 8), ("TOPPADDING", (0, 0), (-1, -1), 6),
                                     ("BOTTOMPADDING", (0, 0), (-1, -1), 6)]))
            block += [P("PROPOSED PATCH", lab), box]
        story += [KeepTogether(block)]
        rows = [["Area", "Detail"]]
        for label, key in (("Recommendation", "recommendation"), ("Impact", "impact"), ("Data reload", "data_reload"), ("Risk", "risks"),
                           ("Validation", "validation"), ("Rollback", "rollback"), ("Review", "review")):
            if rem.get(key):
                rows.append([label, " \u2022 ".join(rem[key])])
        if len(rows) > 1:
            story += [Spacer(1, 6), table(rows, [CW * 0.2, CW * 0.8])]
        story += [Spacer(1, 6), callout("Human approval required",
                                        f"Approval status: {rem['approval_status']}. NIRNAY only proposes; nothing is applied automatically.", glyph="!")]

    def footer(c, doc) -> None:
        c.saveState()
        c.setFont("Vera-B", 6.8)
        c.setFillColor(MUTE)
        c.drawString(MX, 9 * mm, f"NIRNAY  \u00b7  INCIDENT REPORT  \u00b7  {rep['incident_id']}  \u00b7  read-only advisor, no production changes were made")
        c.setFillColor(INK)
        c.drawRightString(PW - MX, 9 * mm, str(doc.page))
        c.restoreState()

    buf = io.BytesIO()
    doc = BaseDocTemplate(buf, pagesize=A4, leftMargin=MX, rightMargin=MX, topMargin=MT, bottomMargin=MB,
                          title=f"NIRNAY incident report {rep['incident_id']}", author="NIRNAY")
    frame = Frame(MX, MB, CW, PH - MT - MB, leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0, id="f")
    doc.addPageTemplates([PageTemplate(id="p", frames=[frame], onPage=footer)])
    doc.build(story)
    return buf.getvalue()
