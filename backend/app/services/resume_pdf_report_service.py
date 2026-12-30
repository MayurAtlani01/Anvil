from datetime import timezone
import io
from pathlib import Path
import re
import threading
from typing import Iterable, List, Optional, Sequence
from xml.sax.saxutils import escape as xml_escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, StyleSheet1, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfbase.ttfonts import TTFont, makeShapedFragWord, shapeFragWord
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    HRFlowable,
    KeepTogether,
    LongTable,
    Paragraph as _BaseParagraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from reportlab.platypus.paragraph import _getFragWords, _processed_frags

from app.schemas.resume import (
    SCORE_DIMENSION_WEIGHTS,
    CandidateEducation,
    CandidateExperience,
    CandidateProject,
    CandidateSkill,
    ImprovementRecommendation,
    InterviewQuestionRecommendation,
    LearningRoadmapItem,
    RequirementMatch,
    ResumeAnalysisResponse,
    ResumeEvidence,
    ResumeObservation,
    ScoreDimension,
)

# XML 1.0 forbids C0 control characters except \t (0x09), \n (0x0A), \r (0x0D).
_ILLEGAL_XML_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_DEVANAGARI_CHAR_RE = re.compile(r"[\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF]")
# Contiguous Devanagari script run (keeps base letters, matras, virama, nukta, ZWJ/ZWNJ together).
_DEVANAGARI_SCRIPT_RUN_RE = re.compile(r"([\u0900-\u097F\uA8E0-\uA8FF\u1CD0-\u1CFF\u200C\u200D]+)")

_FONTS_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
_FONT_LOCK = threading.Lock()
_FONT_FAMILY_LATIN = "NotoSans"
_FONT_FAMILY_DEVANAGARI = "NotoSansDevanagari"
_FONT_ASSETS = (
    ("NotoSans", "NotoSans-Regular.ttf"),
    ("NotoSans-Bold", "NotoSans-Bold.ttf"),
    ("NotoSans-Italic", "NotoSans-Italic.ttf"),
    ("NotoSans-BoldItalic", "NotoSans-BoldItalic.ttf"),
    ("NotoSansDevanagari", "NotoSansDevanagari-Regular.ttf"),
    ("NotoSansDevanagari-Bold", "NotoSansDevanagari-Bold.ttf"),
)

# Consistent ANVIL corporate palette
_COLOR_ACCENT = colors.HexColor("#E94F2F")
_COLOR_INK = colors.HexColor("#111827")
_COLOR_BODY = colors.HexColor("#374151")
_COLOR_MUTED = colors.HexColor("#6B7280")
_COLOR_SURFACE = colors.HexColor("#F9FAFB")
_COLOR_BORDER = colors.HexColor("#D1D5DB")
_COLOR_HEADER_BG = colors.HexColor("#1F2937")
_COLOR_SUCCESS = colors.HexColor("#065F46")
_COLOR_WARN = colors.HexColor("#92400E")
_COLOR_DANGER = colors.HexColor("#991B1B")

_DIMENSION_ORDER = (
    "required_skill_coverage",
    "technical_evidence",
    "project_relevance",
    "education_experience_relevance",
    "resume_readability",
)


class ResumePDFReportError(Exception):
    """Controlled error raised when generating an in-memory Resume ATS PDF report fails."""

    def __init__(
        self,
        message: str = "Failed to generate the Resume ATS PDF report.",
    ) -> None:
        super().__init__(message)
        self.message = message


def _ensure_unicode_fonts_registered() -> None:
    """Register bundled Noto Unicode TrueType fonts idempotently without falling back to Helvetica."""
    with _FONT_LOCK:
        registered = set(pdfmetrics.getRegisteredFontNames())
        for font_name, filename in _FONT_ASSETS:
            font_path = _FONTS_DIR / filename
            if not font_path.is_file():
                raise ResumePDFReportError("Required PDF font assets could not be loaded.")
            if font_name in registered:
                continue
            try:
                pdfmetrics.registerFont(TTFont(font_name, str(font_path)))
            except Exception as exc:
                raise ResumePDFReportError("Required PDF font assets could not be loaded.") from exc

        pdfmetrics.registerFontFamily(
            _FONT_FAMILY_LATIN,
            normal="NotoSans",
            bold="NotoSans-Bold",
            italic="NotoSans-Italic",
            boldItalic="NotoSans-BoldItalic",
        )
        pdfmetrics.registerFontFamily(
            _FONT_FAMILY_DEVANAGARI,
            normal="NotoSansDevanagari",
            bold="NotoSansDevanagari-Bold",
            italic="NotoSansDevanagari",
            boldItalic="NotoSansDevanagari-Bold",
        )


def _get_devanagari_cmap() -> dict:
    """Return the character-to-glyph map of the registered NotoSansDevanagari font."""
    _ensure_unicode_fonts_registered()
    return pdfmetrics.getFont(_FONT_FAMILY_DEVANAGARI).face.charToGlyph


def _shape_frag_word_per_font(word):
    """Shape mixed-font FragWords per contiguous font run so HarfBuzz uses each run's own font."""
    frags = word[1:]
    if len(frags) <= 1 or any(hasattr(frag, "cbDefn") for frag, _ in frags):
        return shapeFragWord(word)

    runs = []
    for frag, segment in frags:
        if (
            runs
            and runs[-1][0].fontName == frag.fontName
            and runs[-1][0].fontSize == frag.fontSize
        ):
            runs[-1] = (runs[-1][0], runs[-1][1] + segment)
        else:
            runs.append((frag, segment))

    if len(runs) <= 1:
        return shapeFragWord(word)

    shaped_cls = makeShapedFragWord(word)
    combined = shaped_cls()
    total_width = 0.0
    for frag, segment in runs:
        sub_width = stringWidth(segment, frag.fontName, frag.fontSize)
        shaped_sub = shapeFragWord([sub_width, (frag, segment)], force=True)
        total_width += shaped_sub[0]
        combined.extend(shaped_sub[1:])
    combined.insert(0, total_width)
    return combined


class Paragraph(_BaseParagraph):
    """Paragraph subclass that shapes mixed-script FragWords per font run safely."""

    def breakLines(self, width):
        max_w = width[0] if isinstance(width, (tuple, list)) else width
        if (
            self.style.shaping
            and len(self.frags) > 1
            and not _processed_frags(self.frags)
        ):
            words = _getFragWords(self.frags, max_w)
            if any(
                len({frag.fontName for frag, _ in word[1:] if not hasattr(frag, "cbDefn")}) > 1
                for word in words
            ):
                self.frags = [_shape_frag_word_per_font(word) for word in words]
        return super().breakLines(width)


def _escape_markup(value: object) -> str:
    """Sanitize, XML-escape untrusted dynamic text, and wrap Devanagari runs for Paragraph shaping."""
    text = "" if value is None else str(value)
    cleaned = _ILLEGAL_XML_CHARS_RE.sub("", text).replace("\r\n", "\n").replace("\r", "\n")

    parts = re.split(r"(\n|[ \t]+)", cleaned)
    deva_cmap: Optional[dict] = None
    rendered_parts: List[str] = []
    for part in parts:
        if not part:
            continue
        if part == "\n":
            rendered_parts.append("<br/>")
            continue
        if part.isspace():
            rendered_parts.append(part)
            continue

        if _DEVANAGARI_CHAR_RE.search(part):
            if deva_cmap is None:
                deva_cmap = _get_devanagari_cmap()
            if all(ord(ch) in deva_cmap for ch in part):
                escaped_part = xml_escape(part, {'"': "&quot;", "'": "&#x27;"})
                rendered_parts.append(
                    f'<font name="{_FONT_FAMILY_DEVANAGARI}">{escaped_part}</font>'
                )
            else:
                # Token mixes Devanagari with characters outside NotoSansDevanagari's cmap (e.g.
                # Latin letters, '@', '&'): split by contiguous script runs without fragmenting
                # Devanagari clusters or inserting spaces; Paragraph.breakLines shapes each run.
                sub_tokens = _DEVANAGARI_SCRIPT_RUN_RE.split(part)
                for sub in sub_tokens:
                    if not sub:
                        continue
                    escaped_sub = xml_escape(sub, {'"': "&quot;", "'": "&#x27;"})
                    if _DEVANAGARI_CHAR_RE.search(sub):
                        rendered_parts.append(
                            f'<font name="{_FONT_FAMILY_DEVANAGARI}">{escaped_sub}</font>'
                        )
                    else:
                        rendered_parts.append(escaped_sub)
        else:
            rendered_parts.append(xml_escape(part, {'"': "&quot;", "'": "&#x27;"}))

    return "".join(rendered_parts)


def _format_utc_timestamp(analysis: ResumeAnalysisResponse) -> str:
    dt = analysis.generated_at
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%d %H:%M UTC")


def _format_assessment_type(assessment_type: str) -> str:
    return "Job Match" if assessment_type == "job_match" else "Role Readiness"


def _format_label(value: str) -> str:
    return value.replace("_", " ").strip().title()


class _NumberedReportCanvas(canvas.Canvas):
    """Canvas adding repeating subtle headers/footers and 'Page X of Y' numbering."""

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        self._saved_page_states: List[dict] = []
        self.setFont(_FONT_FAMILY_LATIN, 9.5)

    def showPage(self) -> None:
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()
        self.setFont(_FONT_FAMILY_LATIN, 9.5)

    def save(self) -> None:
        page_count = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(page_count)
            super().showPage()
        super().save()

    def _draw_chrome(self, page_count: int) -> None:
        page_num = self._pageNumber
        width, height = self._pagesize
        margin = 0.65 * inch

        self.saveState()
        # Top running header from page 2 onwards
        if page_num > 1:
            self.setFont("NotoSans-Bold", 8)
            self.setFillColor(_COLOR_MUTED)
            self.drawString(margin, height - 0.45 * inch, "ANVIL Resume ATS Assessment Report")
            self.setStrokeColor(_COLOR_BORDER)
            self.setLineWidth(0.5)
            self.line(margin, height - 0.52 * inch, width - margin, height - 0.52 * inch)

        # Bottom running footer on every page
        self.setStrokeColor(_COLOR_BORDER)
        self.setLineWidth(0.5)
        self.line(margin, 0.55 * inch, width - margin, 0.55 * inch)
        self.setFont("NotoSans", 8)
        self.setFillColor(_COLOR_MUTED)
        self.drawString(
            margin,
            0.38 * inch,
            "ANVIL Resume ATS | Deterministic evidence-backed assessment",
        )
        self.drawRightString(
            width - margin,
            0.38 * inch,
            f"Page {page_num} of {page_count}",
        )
        self.restoreState()


def _build_styles() -> StyleSheet1:
    styles = getSampleStyleSheet()

    styles.add(
        ParagraphStyle(
            name="AnvilBrand",
            fontName="NotoSans-Bold",
            fontSize=9,
            leading=12,
            textColor=_COLOR_ACCENT,
            spaceAfter=2,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilTitle",
            fontName="NotoSans-Bold",
            fontSize=20,
            leading=24,
            textColor=_COLOR_INK,
            spaceAfter=6,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilSectionHeading",
            fontName="NotoSans-Bold",
            fontSize=13,
            leading=17,
            textColor=_COLOR_INK,
            spaceBefore=12,
            spaceAfter=4,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilSubHeading",
            fontName="NotoSans-Bold",
            fontSize=10.5,
            leading=14,
            textColor=_COLOR_INK,
            spaceBefore=7,
            spaceAfter=3,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilBody",
            fontName="NotoSans",
            fontSize=9.5,
            leading=13.5,
            textColor=_COLOR_BODY,
            spaceAfter=4,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilMuted",
            fontName="NotoSans-Italic",
            fontSize=8.5,
            leading=12,
            textColor=_COLOR_MUTED,
            spaceAfter=3,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilBullet",
            fontName="NotoSans",
            fontSize=9,
            leading=12.5,
            leftIndent=12,
            firstLineIndent=-8,
            textColor=_COLOR_BODY,
            spaceAfter=2.5,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilTableHeader",
            fontName="NotoSans-Bold",
            fontSize=8.5,
            leading=11.5,
            textColor=colors.white,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilTableCell",
            fontName="NotoSans",
            fontSize=8.5,
            leading=11.5,
            textColor=_COLOR_BODY,
            shaping=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="AnvilTableCellBold",
            fontName="NotoSans-Bold",
            fontSize=8.5,
            leading=11.5,
            textColor=_COLOR_INK,
            shaping=True,
        )
    )
    return styles


def _section_header(title: str, styles: StyleSheet1) -> List:
    return [
        Paragraph(_escape_markup(title), styles["AnvilSectionHeading"]),
        HRFlowable(width="100%", thickness=0.75, color=_COLOR_BORDER, spaceAfter=6),
    ]


def _bullet(markup_html: str, styles: StyleSheet1) -> Paragraph:
    return Paragraph(f"&#8226; {markup_html}", styles["AnvilBullet"])


def _format_evidence_bullets(
    evidence_items: Sequence[ResumeEvidence],
    styles: StyleSheet1,
    *,
    empty_text: Optional[str] = None,
) -> List[Paragraph]:
    if not evidence_items:
        return [Paragraph(_escape_markup(empty_text), styles["AnvilMuted"])] if empty_text else []

    items: List[Paragraph] = []
    for ev in evidence_items:
        status_color = "#065F46" if ev.is_verified else "#92400E"
        status_label = "Verified" if ev.is_verified else "Unverified"
        quoted_quote = _escape_markup(f'"{ev.quote}"')
        section_label = _escape_markup(f"({ev.source_section})")
        line = (
            f'<font color="{status_color}"><b>[{status_label}]</b></font> '
            f"{quoted_quote} "
            f'<font color="#6B7280">{section_label}</font>'
        )
        items.append(_bullet(line, styles))
    return items


def _ordered_dimensions(dimensions: Iterable[ScoreDimension]) -> List[ScoreDimension]:
    by_key = {dim.key: dim for dim in dimensions}
    ordered = [by_key[key] for key in _DIMENSION_ORDER if key in by_key]
    for dim in dimensions:
        if dim.key not in _DIMENSION_ORDER:
            ordered.append(dim)
    return ordered


def _build_cover_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
    content_width: float,
) -> List:
    flowables: List = []
    doc_info = analysis.document
    assessment = analysis.role_assessment
    assessment_label = _format_assessment_type(assessment.assessment_type)
    generated_str = _format_utc_timestamp(analysis)

    flowables.append(Paragraph("ANVIL RESUME ATS", styles["AnvilBrand"]))
    flowables.append(Paragraph("Resume ATS Assessment Report", styles["AnvilTitle"]))
    flowables.append(
        HRFlowable(width="100%", thickness=1.5, color=_COLOR_ACCENT, spaceAfter=8)
    )

    score_label_style = ParagraphStyle(
        name="AnvilCoverScoreLabel",
        parent=styles["AnvilMuted"],
        fontName="NotoSans-Bold",
        fontSize=8,
        leading=11,
        textColor=_COLOR_MUTED,
        spaceAfter=2,
    )
    score_value_style = ParagraphStyle(
        name="AnvilCoverScoreValue",
        parent=styles["AnvilBody"],
        fontSize=20,
        leading=25,
        spaceAfter=2,
    )
    score_banner_data = [
        [
            [
                Paragraph("OVERALL SCORE", score_label_style),
                Paragraph(
                    f'<font color="#E94F2F"><b>{assessment.overall_score}</b></font>'
                    f'<font color="#6B7280" size="11"> / 100</font>',
                    score_value_style,
                ),
                Paragraph(
                    f'<b>{_escape_markup(assessment.score_label)}</b>',
                    styles["AnvilBody"],
                ),
            ],
            Paragraph(
                f'<b>Target Role:</b> {_escape_markup(assessment.target_role)}<br/>'
                f'<b>Assessment Type:</b> {_escape_markup(assessment_label)}<br/>'
                f'<b>Resume File:</b> {_escape_markup(doc_info.file_name)} '
                f'({_escape_markup(doc_info.file_type)})<br/>'
                f'<b>Generated:</b> {_escape_markup(generated_str)}',
                styles["AnvilBody"],
            ),
        ]
    ]
    banner_table = Table(
        score_banner_data,
        colWidths=[content_width * 0.34, content_width * 0.66],
    )
    banner_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), _FONT_FAMILY_LATIN),
                ("BACKGROUND", (0, 0), (-1, -1), _COLOR_SURFACE),
                ("BOX", (0, 0), (-1, -1), 0.75, _COLOR_BORDER),
                ("LINEAFTER", (0, 0), (0, -1), 0.75, _COLOR_BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 10),
                ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                ("TOPPADDING", (0, 0), (-1, -1), 8),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    flowables.append(banner_table)
    flowables.append(Spacer(1, 8))

    flowables.append(Paragraph("Executive Summary", styles["AnvilSubHeading"]))
    flowables.append(
        Paragraph(_escape_markup(analysis.final_conclusion.overall_summary), styles["AnvilBody"])
    )
    return flowables


def _build_score_breakdown_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
    content_width: float,
) -> List:
    flowables = _section_header("1. Overall Score Breakdown", styles)
    assessment = analysis.role_assessment
    assessment_label = _format_assessment_type(assessment.assessment_type)
    dimensions = _ordered_dimensions(assessment.dimensions)

    flowables.append(
        Paragraph(
            f"<b>Overall Assessment Score:</b> {assessment.overall_score} / 100 "
            f"({_escape_markup(assessment.score_label)}) &nbsp;|&nbsp; "
            f"<b>Assessment Mode:</b> {_escape_markup(assessment_label)}",
            styles["AnvilBody"],
        )
    )

    table_rows = [
        [
            Paragraph("Scoring Dimension", styles["AnvilTableHeader"]),
            Paragraph("Weight", styles["AnvilTableHeader"]),
            Paragraph("Score", styles["AnvilTableHeader"]),
            Paragraph("Summary Rationale", styles["AnvilTableHeader"]),
        ]
    ]
    for dim in dimensions:
        expected_weight = SCORE_DIMENSION_WEIGHTS.get(dim.key, dim.weight)
        table_rows.append(
            [
                Paragraph(_escape_markup(dim.label), styles["AnvilTableCellBold"]),
                Paragraph(f"{dim.weight}%", styles["AnvilTableCell"]),
                Paragraph(f"<b>{dim.score} / 100</b>", styles["AnvilTableCell"]),
                Paragraph(_escape_markup(dim.rationale), styles["AnvilTableCell"]),
            ]
        )
        _ = expected_weight  # Preserves exact reported weight without recalculation.

    dim_table = LongTable(
        table_rows,
        colWidths=[
            content_width * 0.25,
            content_width * 0.10,
            content_width * 0.12,
            content_width * 0.53,
        ],
        repeatRows=1,
    )
    dim_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), _FONT_FAMILY_LATIN),
                ("BACKGROUND", (0, 0), (-1, 0), _COLOR_HEADER_BG),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, _COLOR_SURFACE]),
                ("GRID", (0, 0), (-1, -1), 0.5, _COLOR_BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    flowables.append(dim_table)
    flowables.append(Spacer(1, 6))

    flowables.append(Paragraph("Dimension Details, Evidence & Scorer Feedback", styles["AnvilSubHeading"]))
    for dim in dimensions:
        dim_block: List = [
            Paragraph(
                f"{_escape_markup(dim.label)} &mdash; {dim.score} / 100 ({dim.weight}% weight)",
                styles["AnvilSubHeading"],
            ),
            Paragraph(f"<b>Rationale:</b> {_escape_markup(dim.rationale)}", styles["AnvilBody"]),
        ]
        if dim.evidence:
            dim_block.append(Paragraph("<b>Supporting Evidence:</b>", styles["AnvilBody"]))
            dim_block.extend(_format_evidence_bullets(dim.evidence, styles))
        if dim.improvements:
            dim_block.append(Paragraph("<b>Suggested Scorer Improvements:</b>", styles["AnvilBody"]))
            for imp in dim.improvements:
                dim_block.append(_bullet(_escape_markup(imp), styles))
        flowables.append(KeepTogether(dim_block[:2]))
        flowables.extend(dim_block[2:])

    return flowables


def _build_candidate_profile_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
    content_width: float,
) -> List:
    flowables = _section_header("2. Candidate Profile", styles)
    profile = analysis.candidate_profile

    # Skills
    flowables.append(Paragraph("Technical Skills", styles["AnvilSubHeading"]))
    if profile.skills:
        rows = [
            [
                Paragraph("Skill", styles["AnvilTableHeader"]),
                Paragraph("Category", styles["AnvilTableHeader"]),
                Paragraph("Evidence Level", styles["AnvilTableHeader"]),
                Paragraph("Supporting Evidence", styles["AnvilTableHeader"]),
            ]
        ]
        for skill in profile.skills:
            ev_parts: List[str] = []
            for ev in skill.supporting_evidence:
                tag = "Verified" if ev.is_verified else "Unverified"
                quoted_quote = _escape_markup(f'"{ev.quote}"')
                section_label = _escape_markup(f"({ev.source_section})")
                ev_parts.append(f"[{tag}] {quoted_quote} {section_label}")
            ev_html = "<br/>".join(ev_parts) if ev_parts else "No supporting quote attached."
            rows.append(
                [
                    Paragraph(_escape_markup(skill.name), styles["AnvilTableCellBold"]),
                    Paragraph(_escape_markup(_format_label(skill.category)), styles["AnvilTableCell"]),
                    Paragraph(_escape_markup(_format_label(skill.evidence_level)), styles["AnvilTableCell"]),
                    Paragraph(ev_html, styles["AnvilTableCell"]),
                ]
            )
        skills_table = LongTable(
            rows,
            colWidths=[
                content_width * 0.18,
                content_width * 0.18,
                content_width * 0.16,
                content_width * 0.48,
            ],
            repeatRows=1,
        )
        skills_table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (-1, -1), _FONT_FAMILY_LATIN),
                    ("BACKGROUND", (0, 0), (-1, 0), _COLOR_HEADER_BG),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, _COLOR_SURFACE]),
                    ("GRID", (0, 0), (-1, -1), 0.5, _COLOR_BORDER),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        flowables.append(skills_table)
    else:
        flowables.append(Paragraph("No technical skills were identified in the analysis.", styles["AnvilMuted"]))

    # Projects
    flowables.append(Paragraph("Projects", styles["AnvilSubHeading"]))
    if profile.projects:
        for proj in profile.projects:
            flowables.append(_project_heading(proj, styles))
            flowables.append(Paragraph(_escape_markup(proj.description_summary), styles["AnvilBody"]))
            if proj.technologies_used:
                techs = ", ".join(_escape_markup(t) for t in proj.technologies_used)
                flowables.append(Paragraph(f"<b>Technologies:</b> {techs}", styles["AnvilBody"]))
            if proj.contributions:
                flowables.append(Paragraph("<b>Contributions:</b>", styles["AnvilBody"]))
                for contrib in proj.contributions:
                    flowables.append(_bullet(_escape_markup(contrib), styles))
            if proj.outcomes:
                flowables.append(Paragraph("<b>Documented Outcomes:</b>", styles["AnvilBody"]))
                for outcome in proj.outcomes:
                    flowables.append(_bullet(_escape_markup(outcome), styles))
            if proj.supporting_evidence:
                flowables.append(Paragraph("<b>Supporting Evidence:</b>", styles["AnvilBody"]))
                flowables.extend(_format_evidence_bullets(proj.supporting_evidence, styles))
            if proj.improvement_observations:
                flowables.append(Paragraph("<b>Improvement Observations:</b>", styles["AnvilBody"]))
                for obs in proj.improvement_observations:
                    flowables.append(_bullet(_escape_markup(obs), styles))
            flowables.append(Spacer(1, 4))
    else:
        flowables.append(Paragraph("No project entries were extracted from the resume.", styles["AnvilMuted"]))

    # Experience
    flowables.append(Paragraph("Experience", styles["AnvilSubHeading"]))
    if profile.experience:
        for exp in profile.experience:
            flowables.extend(_render_experience_entry(exp, styles))
    else:
        flowables.append(
            Paragraph("No work experience entries were extracted from the resume.", styles["AnvilMuted"])
        )

    # Education
    flowables.append(Paragraph("Education", styles["AnvilSubHeading"]))
    if profile.education:
        for edu in profile.education:
            flowables.extend(_render_education_entry(edu, styles))
    else:
        flowables.append(
            Paragraph("No education entries were extracted from the resume.", styles["AnvilMuted"])
        )

    return flowables


def _project_heading(proj: CandidateProject, styles: StyleSheet1) -> Paragraph:
    return Paragraph(f"<b>Project:</b> {_escape_markup(proj.name)}", styles["AnvilSubHeading"])


def _render_experience_entry(exp: CandidateExperience, styles: StyleSheet1) -> List:
    header_parts = [_escape_markup(exp.role_title)]
    if exp.organization:
        header_parts.append(_escape_markup(exp.organization))
    if exp.duration:
        header_parts.append(_escape_markup(f"({exp.duration})"))
    items: List = [Paragraph(" &mdash; ".join(header_parts), styles["AnvilBody"])]
    if exp.responsibilities:
        items.append(Paragraph("<b>Responsibilities:</b>", styles["AnvilBody"]))
        for resp in exp.responsibilities:
            items.append(_bullet(_escape_markup(resp), styles))
    if exp.achievements:
        items.append(Paragraph("<b>Achievements:</b>", styles["AnvilBody"]))
        for ach in exp.achievements:
            items.append(_bullet(_escape_markup(ach), styles))
    if exp.evidence:
        items.append(Paragraph("<b>Supporting Evidence:</b>", styles["AnvilBody"]))
        items.extend(_format_evidence_bullets(exp.evidence, styles))
    return items


def _render_education_entry(edu: CandidateEducation, styles: StyleSheet1) -> List:
    line_parts = [f"<b>{_escape_markup(edu.qualification)}</b>", _escape_markup(edu.institution)]
    if edu.field_of_study:
        line_parts.append(_escape_markup(edu.field_of_study))
    if edu.graduation_year:
        line_parts.append(f"Class of {_escape_markup(edu.graduation_year)}")
    items: List = [Paragraph(" &mdash; ".join(line_parts), styles["AnvilBody"])]
    if edu.supporting_evidence:
        items.extend(_format_evidence_bullets(edu.supporting_evidence, styles))
    return items


def _build_requirement_group(
    title: str,
    requirements: Sequence[RequirementMatch],
    styles: StyleSheet1,
    empty_note: str,
) -> List:
    flowables: List = [Paragraph(title, styles["AnvilSubHeading"])]
    if not requirements:
        flowables.append(Paragraph(_escape_markup(empty_note), styles["AnvilMuted"]))
        return flowables

    for req in requirements:
        block: List = [
            Paragraph(f"<b>{_escape_markup(req.requirement)}</b>", styles["AnvilBody"]),
            Paragraph(_escape_markup(req.explanation), styles["AnvilBody"]),
        ]
        if req.supporting_evidence:
            block.extend(_format_evidence_bullets(req.supporting_evidence, styles))
        else:
            block.append(Paragraph("No supporting evidence excerpt attached.", styles["AnvilMuted"]))
        flowables.append(KeepTogether(block[:2]))
        flowables.extend(block[2:])
    return flowables


def _build_jd_matching_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
) -> List:
    flowables = _section_header("3. Job Description Matching", styles)
    assessment = analysis.role_assessment

    if assessment.assessment_type != "job_match":
        flowables.append(
            Paragraph(
                "No job description was supplied for this analysis. This assessment evaluates "
                "general role readiness for the requested target role rather than job-specific "
                "requirement matching.",
                styles["AnvilBody"],
            )
        )
        return flowables

    matches = assessment.requirement_matches
    flowables.extend(
        _build_requirement_group(
            "Matched Requirements",
            matches.matched,
            styles,
            "No fully matched requirements were recorded.",
        )
    )
    flowables.extend(
        _build_requirement_group(
            "Partially Matched Requirements",
            matches.partial,
            styles,
            "No partially matched requirements were recorded.",
        )
    )
    flowables.extend(
        _build_requirement_group(
            "Not Detected Requirements",
            matches.not_detected,
            styles,
            "No missing or not-detected requirements were recorded.",
        )
    )
    return flowables


def _build_observations_section(
    section_title: str,
    observations: Sequence[ResumeObservation],
    empty_message: str,
    styles: StyleSheet1,
) -> List:
    flowables = _section_header(section_title, styles)
    if not observations:
        flowables.append(Paragraph(_escape_markup(empty_message), styles["AnvilMuted"]))
        return flowables

    for obs in observations:
        header = Paragraph(
            f"<b>{_escape_markup(obs.title)}</b> "
            f'<font color="#6B7280">{_escape_markup(f"({obs.source_section})")}</font>',
            styles["AnvilBody"],
        )
        desc = Paragraph(_escape_markup(obs.description), styles["AnvilBody"])
        flowables.append(KeepTogether([header, desc]))
        if obs.supporting_evidence:
            flowables.extend(_format_evidence_bullets(obs.supporting_evidence, styles))
        else:
            flowables.append(Paragraph("No direct resume quote attached.", styles["AnvilMuted"]))
    return flowables


def _build_recommendations_section(
    recommendations: Sequence[ImprovementRecommendation],
    styles: StyleSheet1,
) -> List:
    flowables = _section_header("6. Actionable Recommendations", styles)
    if not recommendations:
        flowables.append(Paragraph("No specific recommendations were generated.", styles["AnvilMuted"]))
        return flowables

    for idx, rec in enumerate(recommendations, start=1):
        prio_color = (
            "#991B1B"
            if rec.priority == "high"
            else "#92400E"
            if rec.priority == "medium"
            else "#065F46"
        )
        header = Paragraph(
            f'{idx}. <b>{_escape_markup(_format_label(rec.category))}</b> '
            f'<font color="{prio_color}"><b>[Priority: {_escape_markup(rec.priority)}]</b></font>',
            styles["AnvilSubHeading"],
        )
        issue = Paragraph(
            f"<b>Identified Issue:</b> {_escape_markup(rec.identified_issue)}",
            styles["AnvilBody"],
        )
        action = Paragraph(
            f"<b>Recommended Action:</b> {_escape_markup(rec.recommended_action)}",
            styles["AnvilBody"],
        )
        why = Paragraph(
            f"<b>Why It Matters:</b> {_escape_markup(rec.why_it_matters)}",
            styles["AnvilBody"],
        )
        flowables.append(KeepTogether([header, issue]))
        flowables.extend([action, why])
        if rec.suggested_concepts:
            concepts = ", ".join(_escape_markup(c) for c in rec.suggested_concepts)
            flowables.append(Paragraph(f"<b>Suggested Concepts:</b> {concepts}", styles["AnvilBody"]))
    return flowables


def _build_learning_roadmap_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
    content_width: float,
) -> List:
    flowables = _section_header("7. Personalized Learning Roadmap", styles)
    roadmap = analysis.learning_roadmap
    flowables.append(Paragraph(_escape_markup(roadmap.summary), styles["AnvilBody"]))

    if not roadmap.items:
        flowables.append(Paragraph("No roadmap items were generated.", styles["AnvilMuted"]))
        return flowables

    rows = [
        [
            Paragraph("#", styles["AnvilTableHeader"]),
            Paragraph("Topic & Priority", styles["AnvilTableHeader"]),
            Paragraph("Reason & Expected Outcome", styles["AnvilTableHeader"]),
            Paragraph("Practical Activity", styles["AnvilTableHeader"]),
        ]
    ]
    for idx, item in enumerate(roadmap.items, start=1):
        rows.append(_roadmap_row(idx, item, styles))

    roadmap_table = LongTable(
        rows,
        colWidths=[
            content_width * 0.06,
            content_width * 0.24,
            content_width * 0.40,
            content_width * 0.30,
        ],
        repeatRows=1,
    )
    roadmap_table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, -1), _FONT_FAMILY_LATIN),
                ("BACKGROUND", (0, 0), (-1, 0), _COLOR_HEADER_BG),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, _COLOR_SURFACE]),
                ("GRID", (0, 0), (-1, -1), 0.5, _COLOR_BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    flowables.append(roadmap_table)
    return flowables


def _roadmap_row(idx: int, item: LearningRoadmapItem, styles: StyleSheet1) -> List[Paragraph]:
    return [
        Paragraph(str(idx), styles["AnvilTableCellBold"]),
        Paragraph(
            f"<b>{_escape_markup(item.topic)}</b><br/>"
            f'<font color="#6B7280">Priority: {_escape_markup(item.priority)}</font>',
            styles["AnvilTableCell"],
        ),
        Paragraph(
            f"<b>Why:</b> {_escape_markup(item.reason)}<br/>"
            f"<b>Outcome:</b> {_escape_markup(item.expected_outcome)}",
            styles["AnvilTableCell"],
        ),
        Paragraph(_escape_markup(item.practice_activity), styles["AnvilTableCell"]),
    ]


def _build_interview_prep_section(
    questions: Sequence[InterviewQuestionRecommendation],
    styles: StyleSheet1,
) -> List:
    flowables = _section_header("8. Interview Preparation Questions", styles)
    if not questions:
        flowables.append(
            Paragraph("No interview preparation questions were generated.", styles["AnvilMuted"])
        )
        return flowables

    for idx, q in enumerate(questions, start=1):
        heading = Paragraph(
            f"<b>Q{idx}. {_escape_markup(q.question)}</b>",
            styles["AnvilSubHeading"],
        )
        meta = Paragraph(
            f"<b>Category:</b> {_escape_markup(q.category)} &nbsp;|&nbsp; "
            f"<b>Difficulty:</b> {_escape_markup(_format_label(q.difficulty))}",
            styles["AnvilBody"],
        )
        rationale = Paragraph(
            f"<b>Why This Question Matters:</b> {_escape_markup(q.rationale)}",
            styles["AnvilBody"],
        )
        flowables.append(KeepTogether([heading, meta]))
        flowables.append(rationale)
        flowables.extend(_format_evidence_bullets(q.supporting_evidence, styles))
    return flowables


def _build_conclusion_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
) -> List:
    flowables = _section_header("9. Final Conclusion", styles)
    conclusion = analysis.final_conclusion

    flowables.append(
        Paragraph(f"<b>Overall Summary:</b> {_escape_markup(conclusion.overall_summary)}", styles["AnvilBody"])
    )

    if conclusion.highest_priority_improvements:
        flowables.append(Paragraph("<b>Highest-Priority Improvements:</b>", styles["AnvilBody"]))
        for item in conclusion.highest_priority_improvements:
            flowables.append(_bullet(_escape_markup(item), styles))

    if conclusion.skills_to_learn:
        has_unlearned_jd_gaps = bool(
            analysis.role_assessment.job_description_provided
            and analysis.role_assessment.requirement_matches.not_detected
        )
        heading_label = (
            "Skills to Learn &amp; Evidence to Strengthen:"
            if has_unlearned_jd_gaps
            else "Evidence to Strengthen &amp; Skills to Validate:"
        )
        flowables.append(Paragraph(f"<b>{heading_label}</b>", styles["AnvilBody"]))
        for skill in conclusion.skills_to_learn:
            flowables.append(_bullet(_escape_markup(skill), styles))

    if conclusion.interview_prep_focus:
        flowables.append(Paragraph("<b>Interview Preparation Focus:</b>", styles["AnvilBody"]))
        for focus in conclusion.interview_prep_focus:
            flowables.append(_bullet(_escape_markup(focus), styles))

    flowables.append(
        Paragraph(
            f"<b>Final Recommendation:</b> {_escape_markup(conclusion.final_recommendation)}",
            styles["AnvilBody"],
        )
    )
    return flowables


def _build_metadata_disclaimers_section(
    analysis: ResumeAnalysisResponse,
    styles: StyleSheet1,
) -> List:
    flowables = _section_header("10. Document Metadata & Disclaimers", styles)
    doc = analysis.document

    page_info = str(doc.page_count) if doc.page_count is not None else "Not applicable"
    flowables.append(
        Paragraph(
            f"<b>Analysis ID:</b> {_escape_markup(analysis.analysis_id)}<br/>"
            f"<b>Uploaded Document:</b> {_escape_markup(doc.file_name)} "
            f"({_escape_markup(doc.file_type)})<br/>"
            f"<b>Pages:</b> {_escape_markup(page_info)} &nbsp;|&nbsp; "
            f"<b>Extracted Characters:</b> {doc.extracted_characters} &nbsp;|&nbsp; "
            f"<b>Extraction Status:</b> {_escape_markup(_format_label(doc.extraction_status))}",
            styles["AnvilBody"],
        )
    )

    if doc.warnings:
        flowables.append(Paragraph("<b>Document Extraction Warnings:</b>", styles["AnvilBody"]))
        for warning in doc.warnings:
            flowables.append(_bullet(_escape_markup(warning), styles))

    flowables.append(Paragraph("<b>Assessment Scope & Disclaimers:</b>", styles["AnvilBody"]))
    disclaimers = [
        "This report reflects only the uploaded resume document and the target role or job description supplied for this run.",
        "All numerical scores are calculated deterministically by the ANVIL backend rubric and do not guarantee shortlisting, ATS passage, or hiring outcomes.",
        "Quotes labeled [Unverified] could not be matched verbatim against the extracted resume text and are not treated as independently confirmed evidence.",
    ]
    for disclaimer in disclaimers:
        flowables.append(_bullet(_escape_markup(disclaimer), styles))

    return flowables


class ResumePDFReportService:
    """Stateless in-memory Platypus PDF generator for canonical ResumeAnalysisResponse objects."""

    def generate_report(self, analysis: ResumeAnalysisResponse) -> bytes:
        """Render a complete ResumeAnalysisResponse as a multi-section PDF in memory."""
        if not isinstance(analysis, ResumeAnalysisResponse):
            raise ResumePDFReportError("Invalid Resume ATS analysis payload for PDF generation.")

        buffer = io.BytesIO()
        try:
            _ensure_unicode_fonts_registered()
            margin = 0.65 * inch
            page_width, _ = LETTER
            content_width = page_width - (2 * margin)

            doc = SimpleDocTemplate(
                buffer,
                pagesize=LETTER,
                leftMargin=margin,
                rightMargin=margin,
                topMargin=0.72 * inch,
                bottomMargin=0.72 * inch,
                title=f"ANVIL Resume ATS Report - {analysis.role_assessment.target_role}",
                author="ANVIL Resume ATS",
                subject="Stateless Resume ATS Assessment Report",
                invariant=1,
            )

            styles = _build_styles()
            story: List = []
            story.extend(_build_cover_section(analysis, styles, content_width))
            story.extend(_build_score_breakdown_section(analysis, styles, content_width))
            story.extend(_build_candidate_profile_section(analysis, styles, content_width))
            story.extend(_build_jd_matching_section(analysis, styles))
            story.extend(
                _build_observations_section(
                    "4. Key Strengths",
                    analysis.strengths,
                    "No verified candidate strengths were recorded.",
                    styles,
                )
            )
            story.extend(
                _build_observations_section(
                    "5. Improvement Areas",
                    analysis.improvement_areas,
                    "No improvement areas were recorded.",
                    styles,
                )
            )
            story.extend(_build_recommendations_section(analysis.recommendations, styles))
            story.extend(_build_learning_roadmap_section(analysis, styles, content_width))
            story.extend(_build_interview_prep_section(analysis.interview_questions, styles))
            story.extend(_build_conclusion_section(analysis, styles))
            story.extend(_build_metadata_disclaimers_section(analysis, styles))

            doc.build(story, canvasmaker=_NumberedReportCanvas)
            pdf_bytes = buffer.getvalue()
            if not pdf_bytes.startswith(b"%PDF-"):
                raise ResumePDFReportError("Generated output did not produce a valid PDF document.")
            return pdf_bytes
        except ResumePDFReportError:
            raise
        except Exception as exc:
            raise ResumePDFReportError() from exc
        finally:
            buffer.close()


def generate_report(analysis: ResumeAnalysisResponse) -> bytes:
    """Stateless helper rendering a validated ResumeAnalysisResponse into PDF bytes."""
    return ResumePDFReportService().generate_report(analysis)
