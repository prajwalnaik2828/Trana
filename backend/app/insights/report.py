"""Situation report generation service.
Owner: Person C (Command).

Generates in-memory PDF and CSV situation reports from current state and plan data.
Uses ReportLab Platypus for PDF and standard csv module for CSV.
Never writes generated report files to repository disk.
"""

import csv
import io
from typing import Any, Dict, List, Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def generate_csv_report(state: Dict[str, Any], plan: Dict[str, Any]) -> bytes:
    """Generate CSV situation report containing recommended aid allocation lines.

    Columns:
    camp_id, camp_name, tier, item, quantity, unit, provisional, from_depot_id, reasons, data_label
    """
    camps = state.get("camps", [])
    camp_map = {c.get("camp_id"): c for c in camps}

    allocations = plan.get("allocations", [])

    output = io.StringIO()
    writer = csv.writer(output)

    # Comment-free header row
    headers = [
        "camp_id",
        "camp_name",
        "tier",
        "item",
        "quantity",
        "unit",
        "provisional",
        "from_depot_id",
        "reasons",
        "data_label",
    ]
    writer.writerow(headers)

    for alloc in allocations:
        cid = alloc.get("camp_id", "")
        camp_obj = camp_map.get(cid, {})
        camp_name = camp_obj.get("name") or cid
        tier = alloc.get("tier", "")
        item = alloc.get("item", "")
        quantity = alloc.get("quantity", 0)
        unit = alloc.get("unit", "")
        provisional = alloc.get("provisional", False)
        from_depot = alloc.get("from_depot_id") or ""
        reasons_list = alloc.get("reasons", [])
        reasons_str = " | ".join(reasons_list)

        writer.writerow([
            cid,
            camp_name,
            tier,
            item,
            quantity,
            unit,
            provisional,
            from_depot,
            reasons_str,
            "SIMULATED",
        ])

    return output.getvalue().encode("utf-8")


def generate_pdf_report(
    state: Dict[str, Any],
    plan: Dict[str, Any],
    equity_data: Dict[str, Any],
    decisions: List[Dict[str, Any]],
) -> bytes:
    """Generate PDF situation report using ReportLab Platypus.

    Includes:
    - Title: "TRANA Situation Report"
    - Visible disclaimer line: "SIMULATED DATA: demo scenario"
    - As of timestamp
    - Camps status summary table
    - Recommended aid allocations with reasons
    - Equity metrics (TRANA vs Baseline)
    - Decision log
    """
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=36,
        leftMargin=36,
        topMargin=36,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()

    # Custom styles
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontSize=20,
        leading=24,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=4,
    )
    simulated_style = ParagraphStyle(
        "SimulatedLabel",
        parent=styles["Normal"],
        fontSize=10,
        leading=12,
        textColor=colors.HexColor("#d97706"),  # Amber
        fontName="Helvetica-Bold",
        spaceAfter=8,
    )
    meta_style = ParagraphStyle(
        "MetaText",
        parent=styles["Normal"],
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#64748b"),
        spaceAfter=14,
    )
    section_heading = ParagraphStyle(
        "SectionHeading",
        parent=styles["Heading2"],
        fontSize=12,
        leading=15,
        textColor=colors.HexColor("#1e293b"),
        spaceBefore=10,
        spaceAfter=6,
    )
    cell_style = ParagraphStyle(
        "CellNormal",
        parent=styles["Normal"],
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#1e293b"),
    )
    cell_bold = ParagraphStyle(
        "CellBold",
        parent=styles["Normal"],
        fontSize=8,
        leading=10,
        fontName="Helvetica-Bold",
        textColor=colors.HexColor("#0f172a"),
    )

    story = []

    # 1. Header
    story.append(Paragraph("TRANA Situation Report", title_style))
    story.append(Paragraph("SIMULATED DATA: demo scenario", simulated_style))
    as_of = state.get("as_of") or plan.get("generated_at") or "Unknown"
    story.append(Paragraph(f"<b>As of:</b> {as_of} &nbsp;|&nbsp; <b>Plan ID:</b> {plan.get('plan_id', 'None')}", meta_style))

    # 2. Camps Summary Table
    story.append(Paragraph("Camp Conditions & Supply Status", section_heading))
    camp_headers = ["Camp Name", "Status", "Conf.", "Tier", "Flags", "Water Days"]
    camp_rows = [[Paragraph(h, cell_bold) for h in camp_headers]]

    camps = state.get("camps", [])
    camp_map = {c.get("camp_id"): c for c in camps}

    for c in camps:
        name = c.get("name") or c.get("camp_id")
        status = c.get("status") or "normal"
        conf = f"{round(float(c.get('confidence', 0.0)) * 100)}%" if c.get("confidence") is not None else "—"
        tier = (c.get("priority", {}).get("tier") or c.get("tier") or "low").upper()

        flags_list = []
        if c.get("silent"):
            flags_list.append("SILENT")
        if c.get("open_task_id"):
            flags_list.append("TASK_OPEN")
        flags_str = ", ".join(flags_list) if flags_list else "—"

        stock_w = c.get("stock", {}).get("water", {}) if isinstance(c.get("stock"), dict) else {}
        days_left = stock_w.get("days_left")
        days_str = f"{days_left:.1f}d" if isinstance(days_left, (int, float)) else "—"

        camp_rows.append([
            Paragraph(name, cell_bold),
            Paragraph(status.capitalize(), cell_style),
            Paragraph(conf, cell_style),
            Paragraph(tier, cell_style),
            Paragraph(flags_str, cell_style),
            Paragraph(days_str, cell_style),
        ])

    camp_table = Table(camp_rows, colWidths=[110, 80, 50, 70, 110, 80])
    camp_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
    ]))
    story.append(camp_table)
    story.append(Spacer(1, 10))

    # 3. Recommended Plan Allocations Table
    story.append(Paragraph("Recommended Aid Allocations", section_heading))
    alloc_headers = ["Camp", "Tier", "Item", "Quantity", "From", "Provisional", "Reasons"]
    alloc_rows = [[Paragraph(h, cell_bold) for h in alloc_headers]]

    for a in plan.get("allocations", []):
        cid = a.get("camp_id")
        cname = camp_map.get(cid, {}).get("name") or cid
        tier = (a.get("tier") or "").upper()
        item = (a.get("item") or "").capitalize()
        qty = f"{a.get('quantity', 0):,} {a.get('unit', '')}"
        depot = a.get("from_depot_id") or "—"
        prov = "YES" if a.get("provisional") else "No"
        reasons = " • ".join(a.get("reasons", [])) or "—"

        alloc_rows.append([
            Paragraph(cname, cell_bold),
            Paragraph(tier, cell_style),
            Paragraph(item, cell_style),
            Paragraph(qty, cell_style),
            Paragraph(depot, cell_style),
            Paragraph(prov, cell_style),
            Paragraph(reasons, cell_style),
        ])

    if len(alloc_rows) == 1:
        alloc_rows.append([Paragraph("No allocations", cell_style)] + [Paragraph("—", cell_style)] * 6)

    alloc_table = Table(alloc_rows, colWidths=[80, 55, 60, 80, 60, 65, 140])
    alloc_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
    ]))
    story.append(alloc_table)
    story.append(Spacer(1, 10))

    # 4. Four Core Equity Metrics: TRANA vs Baseline
    story.append(Paragraph("Equity Metrics: TRANA vs Request-Count Baseline", section_heading))
    trana_eq = equity_data.get("trana", {})
    base_eq = equity_data.get("baseline", {})

    eq_headers = ["Equity Metric", "TRANA Engine", "Baseline", "Description"]
    eq_rows = [
        [Paragraph(h, cell_bold) for h in eq_headers],
        [
            Paragraph("Min Guarantee Coverage", cell_bold),
            Paragraph(f"{trana_eq.get('min_guarantee_coverage', 0.0):.2f}", cell_style),
            Paragraph(f"{base_eq.get('min_guarantee_coverage', 0.0):.2f}", cell_style),
            Paragraph("Share of high/override camps receiving minimum 1-day guarantee.", cell_style),
        ],
        [
            Paragraph("Worst Days of Supply", cell_bold),
            Paragraph(f"{trana_eq.get('worst_days_of_supply', 0.0):.2f}", cell_style),
            Paragraph(f"{base_eq.get('worst_days_of_supply', 0.0):.2f}", cell_style),
            Paragraph("Days of drinking water at the most underserved camp.", cell_style),
        ],
        [
            Paragraph("Need Ratio Min", cell_bold),
            Paragraph(f"{trana_eq.get('need_ratio_min', 0.0):.2f}", cell_style),
            Paragraph(f"{base_eq.get('need_ratio_min', 0.0):.2f}", cell_style),
            Paragraph("Lowest allocated-to-need ratio across camps.", cell_style),
        ],
        [
            Paragraph("Need Ratio Spread", cell_bold),
            Paragraph(f"{trana_eq.get('need_ratio_spread', 0.0):.2f}", cell_style),
            Paragraph(f"{base_eq.get('need_ratio_spread', 0.0):.2f}", cell_style),
            Paragraph("Disparity gap between highest and lowest served camps.", cell_style),
        ],
    ]

    eq_table = Table(eq_rows, colWidths=[130, 80, 70, 260])
    eq_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
    ]))
    story.append(eq_table)
    story.append(Spacer(1, 10))

    # 5. Coordinator Decision Log
    story.append(Paragraph("Coordinator Decision Log", section_heading))
    dec_headers = ["Timestamp", "Plan ID", "Action", "Approved By", "Reasons"]
    dec_rows = [[Paragraph(h, cell_bold) for h in dec_headers]]

    for d in decisions:
        ts = d.get("timestamp", "")
        pid = d.get("plan_id", "")
        action = (d.get("action") or "").upper()
        approver = d.get("approved_by", "")
        reasons = " • ".join(d.get("reasons", [])) or "—"

        dec_rows.append([
            Paragraph(ts, cell_style),
            Paragraph(pid, cell_style),
            Paragraph(action, cell_style),
            Paragraph(approver, cell_style),
            Paragraph(reasons, cell_style),
        ])

    if len(dec_rows) == 1:
        dec_rows.append([Paragraph("No approval decisions logged yet", cell_style)] + [Paragraph("—", cell_style)] * 4)

    dec_table = Table(dec_rows, colWidths=[100, 75, 55, 75, 235])
    dec_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
    ]))
    story.append(dec_table)

    doc.build(story)
    return buffer.getvalue()
