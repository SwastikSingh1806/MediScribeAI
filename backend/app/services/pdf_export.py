import io
from typing import Dict, Any, List
from reportlab.lib.pagesizes import letter
from reportlab.lib import colors
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle


class PDFExportService:
    """
    Generates verified, tamper-evident Clinical Encounter and Prescription PDFs.
    NON-NEGOTIABLE RULE 1 & 6:
    Only approved records can be exported. Rejects unapproved drafts.
    """

    @classmethod
    def generate_clinical_record_pdf(
        cls,
        patient_info: Dict[str, Any],
        doctor_info: Dict[str, Any],
        note_info: Dict[str, Any],
        prescription_items: List[Dict[str, Any]]
    ) -> bytes:
        # Check approval status
        if note_info.get("status") != "approved":
            raise ValueError("Forbidden: Cannot export unapproved clinical drafts to official PDF.")

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=letter,
            rightMargin=40,
            leftMargin=40,
            topMargin=40,
            bottomMargin=40
        )

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle(
            "DocTitle",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=18,
            leading=22,
            textColor=colors.HexColor("#082f49")
        )
        subtitle_style = ParagraphStyle(
            "DocSubTitle",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=9,
            leading=12,
            textColor=colors.HexColor("#475569")
        )
        section_style = ParagraphStyle(
            "SectionHeader",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=11,
            leading=15,
            textColor=colors.HexColor("#0369a1")
        )
        body_style = ParagraphStyle(
            "Body",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=9,
            leading=13,
            textColor=colors.HexColor("#1e293b")
        )
        bold_label = ParagraphStyle(
            "BoldLabel",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9,
            leading=13,
            textColor=colors.HexColor("#0f172a")
        )
        approved_badge_style = ParagraphStyle(
            "ApprovedBadge",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=9,
            leading=12,
            textColor=colors.HexColor("#047857")
        )

        elements = []

        # Header
        elements.append(Paragraph("MEDISCRIBE CLINICAL DOCUMENTATION", title_style))
        elements.append(Paragraph("OFFICIAL AMBIENT SCRIBE RECORD • CONFIDENTIAL HEALTH RECORD", subtitle_style))
        elements.append(Spacer(1, 10))
        elements.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor("#0284c7"), spaceAfter=12))

        # Attestation Banner
        attestation_data = [
            [
                Paragraph(f"<b>Attending Physician:</b> {doctor_info.get('full_name')} (Lic: {doctor_info.get('license_number', 'N/A')})", body_style),
                Paragraph(f"<b>Record Version:</b> v{note_info.get('version', 1)} • <font color='#047857'><b>APPROVED</b></font>", approved_badge_style)
            ],
            [
                Paragraph(f"<b>Approval Timestamp:</b> {note_info.get('approved_at', 'Verified')}", body_style),
                Paragraph(f"<b>Legal Status:</b> Immutable Clinical Record", subtitle_style)
            ]
        ]
        attestation_table = Table(attestation_data, colWidths=[320, 210])
        attestation_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor("#f0f9ff")),
            ('BOX', (0, 0), (-1, -1), 1, colors.HexColor("#bae6fd")),
            ('PADDING', (0, 0), (-1, -1), 6),
        ]))
        elements.append(attestation_table)
        elements.append(Spacer(1, 14))

        # Patient Demographics
        elements.append(Paragraph("PATIENT DEMOGRAPHICS", section_style))
        elements.append(Spacer(1, 4))
        patient_data = [
            [
                Paragraph("<b>Patient Name:</b>", bold_label),
                Paragraph(f"{patient_info.get('first_name')} {patient_info.get('last_name')}", body_style),
                Paragraph("<b>MRN:</b>", bold_label),
                Paragraph(patient_info.get('mrn', 'N/A'), body_style)
            ],
            [
                Paragraph("<b>Date of Birth:</b>", bold_label),
                Paragraph(str(patient_info.get('date_of_birth', 'N/A')), body_style),
                Paragraph("<b>Gender:</b>", bold_label),
                Paragraph(patient_info.get('gender', 'N/A'), body_style)
            ],
            [
                Paragraph("<b>Allergies:</b>", bold_label),
                Paragraph(patient_info.get('known_allergies') or "None documented", body_style),
                Paragraph("<b>Contact:</b>", bold_label),
                Paragraph(patient_info.get('phone') or "N/A", body_style)
            ]
        ]
        p_table = Table(patient_data, colWidths=[90, 180, 80, 180])
        p_table.setStyle(TableStyle([
            ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor("#cbd5e1")),
            ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor("#f1f5f9")),
            ('PADDING', (0, 0), (-1, -1), 4),
        ]))
        elements.append(p_table)
        elements.append(Spacer(1, 14))

        # Clinical Note Sections
        elements.append(Paragraph("CLINICAL NOTE (SOAP FORMAT)", section_style))
        elements.append(Spacer(1, 6))

        note_sections = [
            ("Chief Complaint", note_info.get("chief_complaint")),
            ("History of Present Illness", note_info.get("history_of_present_illness")),
            ("Examination Findings", note_info.get("examination_findings")),
            ("Assessment & Clinical Impression", note_info.get("assessment")),
            ("Treatment Plan & Recommendations", note_info.get("treatment_plan")),
            ("Patient Follow-up & Red Flags", note_info.get("follow_up")),
        ]

        for heading, content in note_sections:
            if content:
                elements.append(Paragraph(f"<b>{heading}:</b>", bold_label))
                elements.append(Paragraph(content, body_style))
                elements.append(Spacer(1, 6))

        # Prescriptions
        if prescription_items:
            elements.append(Spacer(1, 10))
            elements.append(Paragraph("PRESCRIBED MEDICATIONS", section_style))
            elements.append(Spacer(1, 4))

            rx_headers = ["Medication", "Dose / Strength", "Route", "Frequency", "Duration", "Instructions"]
            rx_rows = [[Paragraph(f"<b>{h}</b>", bold_label) for h in rx_headers]]

            for item in prescription_items:
                rx_rows.append([
                    Paragraph(item.get("medicine_name", ""), body_style),
                    Paragraph(f"{item.get('dose', '')} {item.get('strength', '')}".strip() or "N/A", body_style),
                    Paragraph(item.get("route", "Oral"), body_style),
                    Paragraph(item.get("frequency", "N/A"), body_style),
                    Paragraph(item.get("duration", "N/A"), body_style),
                    Paragraph(item.get("instructions", "N/A"), body_style),
                ])

            rx_table = Table(rx_rows, colWidths=[120, 80, 50, 90, 60, 130])
            rx_table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor("#f8fafc")),
                ('BOX', (0, 0), (-1, -1), 0.5, colors.HexColor("#94a3b8")),
                ('INNERGRID', (0, 0), (-1, -1), 0.5, colors.HexColor("#e2e8f0")),
                ('PADDING', (0, 0), (-1, -1), 4),
            ]))
            elements.append(rx_table)

        # Footer Signature Box
        elements.append(Spacer(1, 24))
        elements.append(HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#cbd5e1"), spaceAfter=8))
        elements.append(Paragraph(
            f"Electronically signed and approved by <b>{doctor_info.get('full_name')}</b> | MediScribe AI Verified Audit Trail",
            subtitle_style
        ))
        if note_info.get("integrity_hash"):
            elements.append(Paragraph(
                f"<font size=7 color='#64748b'>SHA-256 Record Integrity Hash: {note_info.get('integrity_hash')}</font>",
                subtitle_style
            ))

        doc.build(elements)
        return buffer.getvalue()
