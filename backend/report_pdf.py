"""PDF rendering of the structured incident report (same data as the CLI/web report, nothing extra)."""
from __future__ import annotations

import io
from typing import Any
from xml.sax.saxutils import escape

from backend.models import IncidentRecord
from backend.report_format import build_incident_report

_SUBS = {"→": "->", "—": "-", "–": "-", "·": "-", "…": "...", "’": "'", "‘": "'", "“": '"', "”": '"', "≥": ">=", "≤": "<="}


def _t(text: Any) -> str:
    s = str(text)
    for k, v in _SUBS.items():
        s = s.replace(k, v)
    return escape(s.encode("latin-1", "replace").decode("latin-1"))


def render_report_pdf(inc: IncidentRecord) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import HRFlowable, KeepTogether, Paragraph, Preformatted, SimpleDocTemplate, Spacer, Table, TableStyle

    rep = build_incident_report(inc)
    base = getSampleStyleSheet()
    ink, mute, accent = colors.HexColor("#111827"), colors.HexColor("#6B7280"), colors.HexColor("#2563EB")
    body = ParagraphStyle("b", parent=base["BodyText"], fontName="Helvetica", fontSize=9.5, leading=13.5, textColor=ink)
    small = ParagraphStyle("s", parent=body, fontSize=8.5, leading=12, textColor=mute)
    h1 = ParagraphStyle("h1", parent=body, fontName="Helvetica-Bold", fontSize=17, leading=21, spaceAfter=2)
    h2 = ParagraphStyle("h2", parent=body, fontName="Helvetica-Bold", fontSize=11, leading=14, textColor=accent, spaceBefore=12, spaceAfter=4)
    label = ParagraphStyle("l", parent=small, fontName="Helvetica-Bold", textColor=mute, spaceBefore=4)
    bullet = ParagraphStyle("bl", parent=body, leftIndent=12, bulletIndent=2)
    mono = ParagraphStyle("m", parent=body, fontName="Courier", fontSize=8.5, leading=11)

    def P(text: str, style=body) -> Paragraph:
        return Paragraph(_t(text), style)

    def bullets(items: list[str]) -> list:
        return [Paragraph(_t(i), bullet, bulletText="\u2022") for i in items]

    d, rc, ev, iv = rep["detection"], rep["root_cause"], rep["evidence"], rep["investigation"]
    story: list = [P("NIRNAY - Incident Report", h1), P(f"{rep['incident_id']}  |  {rep['title']}", small), HRFlowable(width="100%", color=colors.HexColor("#E5E7EB"), spaceBefore=6)]

    story.append(P("1. Incident detection", h2))
    t = Table([["Verdict", d.get("verdict", "")], ["Status", d["status"]], ["Severity", d["severity"]], ["Failure domain", d["failure_domain"]]], colWidths=[34 * mm, 120 * mm])
    t.setStyle(TableStyle([("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"), ("FONTSIZE", (0, 0), (-1, -1), 9.5), ("TEXTCOLOR", (0, 0), (0, -1), mute), ("BOTTOMPADDING", (0, 0), (-1, -1), 3), ("TOPPADDING", (0, 0), (-1, -1), 3)]))
    story.append(t)

    story.append(P("2. Root cause", h2))
    if rc["hypothesis_unverified"]:
        story.append(P(f"PROBABLE ROOT CAUSE - {rc['confidence_pct']}%", ParagraphStyle("flag", parent=small, textColor=colors.HexColor("#B45309"), fontName="Helvetica-Bold")))
    story.append(P(rc["finding"]))
    if rc["causal_chain"]:
        story.append(P("Causal chain", label))
        story += [Paragraph(f"<b>{_t(c['step'])}:</b> {_t(c['detail'])}", bullet, bulletText="\u2022") for c in rc["causal_chain"]]
    story.append(P(f"Confidence: {rc['confidence_pct']}%", small))
    if rc["observed_facts"]:
        story += [P("Observed facts", label), *bullets(rc["observed_facts"])]
    if rc.get("to_confirm_next"):
        story += [P("To confirm next", label), *bullets(rc["to_confirm_next"])]

    story.append(P("3. Investigation evidence", h2))
    story.append(P("Key supporting evidence", label))
    story += [Paragraph(f"<b>{_t(k['evidence_id'])}</b> <font color='#6B7280'>[{_t(k['source'])}]</font> {_t(k['text'])}", bullet, bulletText="\u2022") for k in ev["key"]]
    if ev["timeline"]:
        story.append(P("Timeline", label))
        rows = [[t_["timestamp"][:19].replace("T", " "), t_["component"], _t(t_["event"])[:90], t_["evidence_id"]] for t_ in ev["timeline"]]
        tl = Table([[Paragraph(_t(c), small) for c in r] for r in rows], colWidths=[34 * mm, 32 * mm, 80 * mm, 16 * mm])
        tl.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("BOTTOMPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 0), (-1, -1), 2), ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#E5E7EB"))]))
        story.append(tl)
    if ev["dependency_chain"]:
        story.append(P("Dependency chain: " + " -> ".join(ev["dependency_chain"]), small))
    story.append(P("Affected components: " + (", ".join(ev["affected_components"]) or "unknown"), small))
    if ev.get("further_downstream"):
        story.append(P(f"Surfaced at {ev['surfaced_at']}; further downstream: " + ", ".join(ev["further_downstream"]), small))

    story.append(P("4. Investigation status", h2))
    story.append(Paragraph(f"<b>Conclusion:</b> {_t(iv['conclusion'])}", body))
    if iv["missing_evidence"]:
        story += [P("Missing evidence", label), *bullets(iv["missing_evidence"])]
    story.append(Paragraph(f"<b>Next step:</b> {_t(iv['next_step'])}", body))
    if iv.get("loop_record"):
        story += [P("Investigation loops", label), *bullets(iv["loop_record"])]
    if iv.get("rejected_claims"):
        story += [P("Claims rejected for lacking citations", label), *bullets(iv["rejected_claims"])]
    if iv.get("llm_timings"):
        story.append(P("LLM calls: " + "; ".join(iv["llm_timings"]), small))

    rem = rep.get("remediation")
    if not rem:
        story += [P("5. Proposed remediation (NOT applied)", h2), P("None proposed: the root cause is not established well enough to suggest a safe change.")]
    if rem:
        block: list = [P("5. Proposed remediation (NOT applied)", h2), P(rem["title"]), P(_t(rem["change"])), P(f"File / resource: {rem['file']}", small)]
        if rem["patch"]:
            block += [P("Proposed patch", label), Preformatted("\n".join(_t(x) for x in rem["patch"]).replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">"), mono)]
        for lab, key in (("Data reload", "data_reload"), ("Risk", "risks"), ("Validation", "validation"), ("Rollback", "rollback")):
            if rem[key]:
                block += [P(lab, label), *bullets(rem[key])]
        block.append(P(f"Approval status: {rem['approval_status']}. A human must approve; nothing is applied automatically.", small))
        story.append(KeepTogether(block))

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm, title=f"NIRNAY incident report {rep['incident_id']}", author="NIRNAY")

    def footer(canvas, _doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(mute)
        canvas.drawString(18 * mm, 9 * mm, f"NIRNAY read-only advisor - {rep['incident_id']} - no production changes were made")
        canvas.drawRightString(A4[0] - 18 * mm, 9 * mm, f"Page {_doc.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
