from __future__ import annotations

from pathlib import Path
from typing import Iterable, Sequence

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parents[2]
OUTPUT_DIR = PROJECT_DIR / "output" / "documents"
OUTPUT_FILE = OUTPUT_DIR / "SWE_Fall_2026_Assignment_2_Solutions.docx"

NAVY = "17365D"
PALE_BLUE = "EAF2F8"
LIGHT_GRAY = "D9D9D9"
TEXT_GRAY = RGBColor(75, 85, 99)
BLACK = RGBColor(0, 0, 0)


def font_path(name: str) -> Path:
    candidate = Path("C:/Windows/Fonts") / name
    if not candidate.exists():
        raise FileNotFoundError(f"Required font was not found: {candidate}")
    return candidate


def load_font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont:
    if mono:
        filename = "consolab.ttf" if bold else "consola.ttf"
    else:
        filename = "arialbd.ttf" if bold else "arial.ttf"
    return ImageFont.truetype(str(font_path(filename)), size=size)


def draw_arrow(
    draw: ImageDraw.ImageDraw,
    start: tuple[int, int],
    end: tuple[int, int],
    color: str = "#17365D",
    width: int = 5,
) -> None:
    draw.line([start, end], fill=color, width=width)
    x2, y2 = end
    x1, y1 = start
    dx = x2 - x1
    dy = y2 - y1
    length = max((dx * dx + dy * dy) ** 0.5, 1)
    ux = dx / length
    uy = dy / length
    px = -uy
    py = ux
    head_length = 18
    head_width = 10
    p1 = (x2 - ux * head_length + px * head_width, y2 - uy * head_length + py * head_width)
    p2 = (x2 - ux * head_length - px * head_width, y2 - uy * head_length - py * head_width)
    draw.polygon([end, p1, p2], fill=color)


def create_linked_list_diagram(
    values: Sequence[int],
    addresses: Sequence[str],
    next_addresses: Sequence[str],
    title: str,
    output_path: Path,
) -> None:
    width = 2000
    height = 430
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    title_font = load_font(34, bold=True)
    label_font = load_font(23, bold=True)
    body_font = load_font(22)
    small_font = load_font(19, mono=True)

    draw.text((width // 2, 30), title, font=title_font, fill="#000000", anchor="ma")

    count = len(values)
    node_width = 170
    node_height = 86
    gap = 70
    total_width = count * node_width + (count - 1) * gap
    start_x = (width - total_width) // 2
    y = 165

    head_x = start_x + node_width // 2
    draw.text((head_x, 92), "HEAD", font=label_font, fill="#17365D", anchor="ma")
    draw_arrow(draw, (head_x, 120), (head_x, y - 10), width=4)

    for index, (value, address, next_address) in enumerate(
        zip(values, addresses, next_addresses)
    ):
        x = start_x + index * (node_width + gap)
        split_x = x + 64

        draw.rounded_rectangle(
            [x, y, x + node_width, y + node_height],
            radius=8,
            outline="#17365D",
            width=5,
            fill="#F7FAFC",
        )
        draw.line(
            [(split_x, y), (split_x, y + node_height)],
            fill="#17365D",
            width=4,
        )
        draw.text(
            (x + 32, y + node_height // 2),
            str(value),
            font=label_font,
            fill="#000000",
            anchor="mm",
        )
        pointer_text = "NULL" if next_address == "NULL" else next_address
        pointer_font = body_font if pointer_text == "NULL" else small_font
        draw.text(
            (split_x + (node_width - 64) // 2, y + node_height // 2),
            pointer_text,
            font=pointer_font,
            fill="#000000",
            anchor="mm",
        )
        draw.text(
            (x + node_width // 2, y + node_height + 38),
            f"Address {address}",
            font=small_font,
            fill="#4B5563",
            anchor="mm",
        )

        if index < count - 1:
            draw_arrow(
                draw,
                (x + node_width + 7, y + node_height // 2),
                (x + node_width + gap - 10, y + node_height // 2),
                width=4,
            )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_path, dpi=(220, 220))


def create_bst_diagram(output_path: Path) -> None:
    width = 1500
    height = 860
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    title_font = load_font(38, bold=True)
    node_font = load_font(31, bold=True)
    label_font = load_font(23)

    draw.text(
        (width // 2, 38),
        "Binary Search Tree Constructed in the Given Insertion Order",
        font=title_font,
        fill="#000000",
        anchor="ma",
    )

    positions = {
        56: (750, 150),
        43: (455, 330),
        76: (1045, 330),
        6: (290, 535),
        234: (1210, 535),
        34: (455, 730),
        87: (1045, 730),
    }
    edges = [(56, 43), (56, 76), (43, 6), (6, 34), (76, 234), (234, 87)]
    radius = 50

    for parent, child in edges:
        x1, y1 = positions[parent]
        x2, y2 = positions[child]
        dx = x2 - x1
        dy = y2 - y1
        length = (dx * dx + dy * dy) ** 0.5
        start = (int(x1 + dx * radius / length), int(y1 + dy * radius / length))
        end = (int(x2 - dx * radius / length), int(y2 - dy * radius / length))
        draw.line([start, end], fill="#17365D", width=6)

    for value, (x, y) in positions.items():
        draw.ellipse(
            [x - radius, y - radius, x + radius, y + radius],
            fill="#EAF2F8",
            outline="#17365D",
            width=6,
        )
        draw.text((x, y), str(value), font=node_font, fill="#000000", anchor="mm")

    draw.text(
        (width // 2, 820),
        "Smaller values are placed to the left; larger values are placed to the right.",
        font=label_font,
        fill="#4B5563",
        anchor="mm",
    )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_path, dpi=(220, 220))


def set_cell_shading(cell, fill: str) -> None:
    properties = cell._tc.get_or_add_tcPr()
    shading = properties.find(qn("w:shd"))
    if shading is None:
        shading = OxmlElement("w:shd")
        properties.append(shading)
    shading.set(qn("w:fill"), fill)


def set_cell_margins(cell, top: int = 100, start: int = 110, bottom: int = 100, end: int = 110) -> None:
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for margin_name, margin_value in (
        ("top", top),
        ("start", start),
        ("bottom", bottom),
        ("end", end),
    ):
        node = tc_mar.find(qn(f"w:{margin_name}"))
        if node is None:
            node = OxmlElement(f"w:{margin_name}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(margin_value))
        node.set(qn("w:type"), "dxa")


def set_table_borders(table, color: str = LIGHT_GRAY, size: str = "6") -> None:
    table_properties = table._tbl.tblPr
    borders = table_properties.first_child_found_in("w:tblBorders")
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        table_properties.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = borders.find(qn(f"w:{edge}"))
        if tag is None:
            tag = OxmlElement(f"w:{edge}")
            borders.append(tag)
        tag.set(qn("w:val"), "single")
        tag.set(qn("w:sz"), size)
        tag.set(qn("w:space"), "0")
        tag.set(qn("w:color"), color)


def set_repeat_table_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    header = OxmlElement("w:tblHeader")
    header.set(qn("w:val"), "true")
    tr_pr.append(header)


def set_run_font(run, name: str, size: float, bold: bool | None = None) -> None:
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold


def add_page_number(paragraph) -> None:
    run = paragraph.add_run()
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instruction = OxmlElement("w:instrText")
    instruction.set(qn("xml:space"), "preserve")
    instruction.text = " PAGE "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    text = OxmlElement("w:t")
    text.text = "1"
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.extend([begin, instruction, separate, text, end])


def configure_document(doc: Document) -> None:
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(0.72)
    section.bottom_margin = Inches(0.68)
    section.left_margin = Inches(0.75)
    section.right_margin = Inches(0.75)

    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Arial"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Arial")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Arial")
    normal.font.size = Pt(11)
    normal.font.color.rgb = BLACK
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.12

    title = styles["Title"]
    title.font.name = "Arial"
    title._element.rPr.rFonts.set(qn("w:ascii"), "Arial")
    title._element.rPr.rFonts.set(qn("w:hAnsi"), "Arial")
    title.font.size = Pt(24)
    title.font.bold = True
    title.font.color.rgb = BLACK
    title.paragraph_format.space_after = Pt(12)

    for style_name, size, before, after in (
        ("Heading 1", 16, 14, 7),
        ("Heading 2", 13, 10, 5),
        ("Heading 3", 11.5, 8, 4),
    ):
        style = styles[style_name]
        style.font.name = "Arial"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Arial")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Arial")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = BLACK
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True

    if "Code" not in [style.name for style in styles]:
        code_style = styles.add_style("Code", 1)
    else:
        code_style = styles["Code"]
    code_style.font.name = "Consolas"
    code_style._element.rPr.rFonts.set(qn("w:ascii"), "Consolas")
    code_style._element.rPr.rFonts.set(qn("w:hAnsi"), "Consolas")
    code_style.font.size = Pt(8.4)
    code_style.font.color.rgb = RGBColor(31, 41, 55)
    code_style.paragraph_format.left_indent = Inches(0.12)
    code_style.paragraph_format.right_indent = Inches(0.05)
    code_style.paragraph_format.space_before = Pt(3)
    code_style.paragraph_format.space_after = Pt(8)
    code_style.paragraph_format.line_spacing_rule = WD_LINE_SPACING.SINGLE
    code_style.paragraph_format.keep_together = False
    code_style.paragraph_format.widow_control = False

    footer = section.footer
    footer_distance = Inches(0.3)
    footer.is_linked_to_previous = False
    paragraph = footer.paragraphs[0]
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("SWE Fall 2026 Assignment 2   |   Hubert Lubula   |   Page ")
    set_run_font(run, "Arial", 8.5)
    run.font.color.rgb = TEXT_GRAY
    add_page_number(paragraph)

    properties = doc.core_properties
    properties.title = "SWE Fall 2026 Assignment 2 Solutions"
    properties.subject = "Linked lists, sorting algorithms, and binary search trees"
    properties.author = "Hubert Lubula"
    properties.keywords = "C++, linked list, quicksort, merge sort, binary search tree"


def add_body_paragraph(doc: Document, text: str, bold_lead: str | None = None):
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    if bold_lead and text.startswith(bold_lead):
        lead = paragraph.add_run(bold_lead)
        lead.bold = True
        paragraph.add_run(text[len(bold_lead):])
    else:
        paragraph.add_run(text)
    return paragraph


def add_bullet(doc: Document, text: str, level: int = 0):
    style = "List Bullet" if level == 0 else "List Bullet 2"
    paragraph = doc.add_paragraph(text, style=style)
    paragraph.paragraph_format.space_after = Pt(3)
    return paragraph


def add_numbered_step(doc: Document, label: str, explanation: str) -> None:
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.left_indent = Inches(0.15)
    paragraph.paragraph_format.first_line_indent = Inches(-0.15)
    run = paragraph.add_run(label)
    run.bold = True
    paragraph.add_run(explanation)


def add_caption(doc: Document, text: str) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.keep_with_next = True
    paragraph.paragraph_format.space_before = Pt(4)
    paragraph.paragraph_format.space_after = Pt(4)
    run = paragraph.add_run(text)
    run.italic = True
    run.font.size = Pt(9.5)
    run.font.color.rgb = TEXT_GRAY


def add_picture(doc: Document, path: Path, width_inches: float = 7.0) -> None:
    paragraph = doc.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    paragraph.paragraph_format.space_after = Pt(7)
    run = paragraph.add_run()
    run.add_picture(str(path), width=Inches(width_inches))


def add_table(
    doc: Document,
    headers: Sequence[str],
    rows: Iterable[Sequence[str]],
    widths: Sequence[float] | None = None,
    alignments: Sequence[int] | None = None,
) -> None:
    rows = list(rows)
    table = doc.add_table(rows=1, cols=len(headers))
    table.autofit = False
    table.alignment = 1
    table.style = "Table Grid"
    set_table_borders(table)
    set_repeat_table_header(table.rows[0])

    for index, header in enumerate(headers):
        cell = table.rows[0].cells[index]
        cell.text = header
        set_cell_shading(cell, NAVY)
        set_cell_margins(cell, top=120, bottom=120)
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        paragraph = cell.paragraphs[0]
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
        paragraph.paragraph_format.space_after = Pt(0)
        for run in paragraph.runs:
            set_run_font(run, "Arial", 9.5, bold=True)
            run.font.color.rgb = RGBColor(255, 255, 255)
        if widths:
            cell.width = Inches(widths[index])

    for row_index, values in enumerate(rows):
        cells = table.add_row().cells
        for column_index, value in enumerate(values):
            cell = cells[column_index]
            cell.text = str(value)
            set_cell_margins(cell)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            if row_index % 2 == 1:
                set_cell_shading(cell, PALE_BLUE)
            if widths:
                cell.width = Inches(widths[column_index])
            paragraph = cell.paragraphs[0]
            if alignments:
                paragraph.alignment = alignments[column_index]
            else:
                paragraph.alignment = WD_ALIGN_PARAGRAPH.LEFT
            paragraph.paragraph_format.space_after = Pt(0)
            paragraph.paragraph_format.line_spacing = 1.05
            for run in paragraph.runs:
                set_run_font(run, "Arial", 9.2)

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(2)


def add_code_block(doc: Document, code: str) -> None:
    paragraph = doc.add_paragraph(style="Code")
    paragraph.add_run(code.rstrip())


def add_sample_output(doc: Document, text: str) -> None:
    heading = doc.add_paragraph()
    heading.paragraph_format.keep_with_next = True
    run = heading.add_run("Expected output")
    run.bold = True
    add_code_block(doc, text)


def read_code(filename: str) -> str:
    return (BASE_DIR / filename).read_text(encoding="utf-8")


def build_document() -> Path:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    addresses = ["0x1000", "0x1010", "0x1020", "0x1030", "0x1040", "0x1050", "0x1060"]
    values = [56, 76, 43, 6, 234, 87, 34]
    original_diagram = BASE_DIR / "linked_list_original.png"
    beginning_diagram = BASE_DIR / "linked_list_beginning.png"
    middle_diagram = BASE_DIR / "linked_list_middle.png"
    end_diagram = BASE_DIR / "linked_list_end.png"
    bst_diagram = BASE_DIR / "binary_search_tree.png"

    create_linked_list_diagram(
        values,
        addresses,
        addresses[1:] + ["NULL"],
        "Original Singly Linked List",
        original_diagram,
    )
    create_linked_list_diagram(
        [89] + values,
        ["0x0FF0"] + addresses,
        ["0x1000"] + addresses[1:] + ["NULL"],
        "Insert 89 at the Beginning",
        beginning_diagram,
    )
    create_linked_list_diagram(
        [56, 76, 43, 89, 6, 234, 87, 34],
        ["0x1000", "0x1010", "0x1020", "0x1028", "0x1030", "0x1040", "0x1050", "0x1060"],
        ["0x1010", "0x1020", "0x1028", "0x1030", "0x1040", "0x1050", "0x1060", "NULL"],
        "Insert 89 Between 43 and 6",
        middle_diagram,
    )
    create_linked_list_diagram(
        values + [89],
        addresses + ["0x1070"],
        addresses[1:] + ["0x1070", "NULL"],
        "Insert 89 at the End",
        end_diagram,
    )
    create_bst_diagram(bst_diagram)

    doc = Document()
    configure_document(doc)

    # Cover page
    for _ in range(3):
        doc.add_paragraph()
    title = doc.add_paragraph(style="Title")
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.add_run("SWE Fall 2026 Assignment 2 Solutions")

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle.paragraph_format.space_after = Pt(24)
    run = subtitle.add_run("Linked Lists Sorting Algorithms and Binary Search Trees")
    set_run_font(run, "Arial", 14, bold=True)

    details = [
        ("Student", "Hubert Lubula"),
        ("Course", "Software Engineering"),
        ("Assessment", "Assignment 2"),
        ("Marks", "30"),
        ("Date", "21 November 2026"),
    ]
    cover_table = doc.add_table(rows=len(details), cols=2)
    cover_table.alignment = 1
    cover_table.autofit = False
    for row, (label, value) in zip(cover_table.rows, details):
        row.cells[0].width = Inches(1.7)
        row.cells[1].width = Inches(3.5)
        for cell in row.cells:
            set_cell_margins(cell, top=110, bottom=110)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        p0 = row.cells[0].paragraphs[0]
        p0.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r0 = p0.add_run(label)
        set_run_font(r0, "Arial", 10.5, bold=True)
        p1 = row.cells[1].paragraphs[0]
        p1.alignment = WD_ALIGN_PARAGRAPH.LEFT
        r1 = p1.add_run(value)
        set_run_font(r1, "Arial", 10.5)
    cover_table._tbl.tblPr.remove(cover_table._tbl.tblPr.first_child_found_in("w:tblBorders")) if cover_table._tbl.tblPr.first_child_found_in("w:tblBorders") is not None else None

    intro = doc.add_paragraph()
    intro.alignment = WD_ALIGN_PARAGRAPH.CENTER
    intro.paragraph_format.space_before = Pt(28)
    intro.paragraph_format.left_indent = Inches(0.65)
    intro.paragraph_format.right_indent = Inches(0.65)
    intro_run = intro.add_run(
        "This submission explains the required data structures and sorting methods, "
        "demonstrates each operation with the supplied data, and provides complete C++ programs."
    )
    set_run_font(intro_run, "Arial", 10.5)
    intro_run.font.color.rgb = TEXT_GRAY
    doc.add_page_break()

    # Question 1
    doc.add_heading("Question 1 Single Linked List and Array", level=1)
    add_body_paragraph(
        doc,
        "An array stores elements in one contiguous block of memory and accesses them by index. "
        "A singly linked list stores each element in a separate node containing data and one pointer "
        "to the next node. The final node points to NULL.",
    )
    comparison_rows = [
        ("Memory layout", "Contiguous locations", "Nodes may be stored in different locations"),
        ("Element access", "Direct access by index in O(1)", "Sequential access in O(n)"),
        ("Size", "Usually fixed when created", "Grows or shrinks dynamically"),
        ("Insertion at beginning", "O(n) because elements shift", "O(1) when the head pointer is known"),
        ("Insertion at end", "O(1) amortized for a dynamic array", "O(n), or O(1) when a tail pointer is maintained"),
        ("Deletion", "May require shifting elements", "Updates pointers after locating the node"),
        ("Extra memory", "Little structural overhead", "One next pointer is stored in every node"),
        ("Cache performance", "Usually strong due to locality", "Usually weaker because nodes may be scattered"),
    ]
    add_table(
        doc,
        ["Feature", "Array", "Singly Linked List"],
        comparison_rows,
        widths=[1.45, 2.55, 3.0],
    )

    # Question 2
    doc.add_heading("Question 2 Singly Linked List Sketch", level=1)
    add_body_paragraph(
        doc,
        "The following memory addresses are illustrative. Each node stores a data value and the address "
        "of the next node. The head pointer contains 0x1000, and the final node contains NULL as its next pointer.",
    )
    add_caption(doc, "Figure 1 Original singly linked list using illustrative memory addresses")
    add_picture(doc, original_diagram)
    memory_rows = [
        (address, str(value), next_address)
        for address, value, next_address in zip(
            addresses,
            values,
            addresses[1:] + ["NULL"],
        )
    ]
    add_table(
        doc,
        ["Node Address", "Data", "Next Pointer"],
        memory_rows,
        widths=[2.2, 1.4, 2.2],
        alignments=[WD_ALIGN_PARAGRAPH.CENTER] * 3,
    )

    # Question 3
    doc.add_heading("Question 3 Inserting the Value 89", level=1)
    add_body_paragraph(
        doc,
        "Each insertion below is demonstrated independently from the original list in Question 2. "
        "This makes the pointer changes for each position clear.",
    )

    doc.add_heading("Question 3 i Insert at the Beginning", level=2)
    add_numbered_step(doc, "1. ", "Create a new node at address 0x0FF0 and store 89 in it.")
    add_numbered_step(doc, "2. ", "Set the new node's next pointer to the old head address 0x1000.")
    add_numbered_step(doc, "3. ", "Update head so that it contains 0x0FF0.")
    add_caption(doc, "Figure 2 Inserting 89 before the original head node")
    add_picture(doc, beginning_diagram)

    doc.add_heading("Question 3 ii Insert Between Nodes", level=2)
    add_body_paragraph(
        doc,
        "This example inserts 89 between the nodes containing 43 and 6. The new node uses address 0x1028.",
    )
    add_numbered_step(doc, "1. ", "Create the new node and set its next pointer to 0x1030, the address of the node containing 6.")
    add_numbered_step(doc, "2. ", "Change the next pointer of the node containing 43 from 0x1030 to 0x1028.")
    add_caption(doc, "Figure 3 Inserting 89 after 43 and before 6")
    add_picture(doc, middle_diagram)

    doc.add_heading("Question 3 iii Insert at the End", level=2)
    add_numbered_step(doc, "1. ", "Create a new node at address 0x1070, store 89, and set its next pointer to NULL.")
    add_numbered_step(doc, "2. ", "Change the next pointer of the old last node, which contains 34, from NULL to 0x1070.")
    add_caption(doc, "Figure 4 Inserting 89 after the original last node")
    add_picture(doc, end_diagram)

    # Question 4
    doc.add_page_break()
    doc.add_heading("Question 4 C++ Program for the Linked List Operations", level=1)
    add_body_paragraph(
        doc,
        "The program builds the original list and creates three independent demonstrations: insertion at the "
        "beginning, insertion after the node containing 43, and insertion at the end. Dynamic memory is released "
        "by the class destructor.",
    )
    add_code_block(doc, read_code("linked_list_insertions.cpp"))
    add_sample_output(
        doc,
        "Original list:             56 -> 76 -> 43 -> 6 -> 234 -> 87 -> 34 -> NULL\n"
        "Insert 89 at beginning:    89 -> 56 -> 76 -> 43 -> 6 -> 234 -> 87 -> 34 -> NULL\n"
        "Insert 89 after 43:        56 -> 76 -> 43 -> 89 -> 6 -> 234 -> 87 -> 34 -> NULL\n"
        "Insert 89 at end:          56 -> 76 -> 43 -> 6 -> 234 -> 87 -> 34 -> 89 -> NULL",
    )

    # Question 5
    doc.add_page_break()
    doc.add_heading("Question 5 Quicksort and Merge Sort", level=1)
    add_body_paragraph(
        doc,
        "Both algorithms use divide and conquer, but they divide and combine the data differently. "
        "Quicksort partitions around a pivot, while merge sort divides the sequence into halves and merges sorted halves.",
    )
    sort_comparison_rows = [
        ("Main idea", "Partition around a pivot", "Split into halves, sort, then merge"),
        ("Best time", "O(n log n)", "O(n log n)"),
        ("Average time", "O(n log n)", "O(n log n)"),
        ("Worst time", "O(n^2)", "O(n log n)"),
        ("Extra space", "Usually O(log n) average recursion stack", "Usually O(n) auxiliary space for arrays"),
        ("Stability", "Usually not stable", "Stable when equal elements are merged in order"),
        ("Typical use", "Fast in-memory array sorting", "Predictable sorting and external data; suitable for linked lists"),
    ]
    add_table(
        doc,
        ["Criterion", "Quicksort", "Merge Sort"],
        sort_comparison_rows,
        widths=[1.55, 2.55, 2.9],
    )

    # Question 6
    doc.add_heading("Question 6 Sorting Demonstrations", level=1)
    doc.add_heading("Question 6 i Quicksort", level=2)
    add_body_paragraph(
        doc,
        "The demonstration uses Lomuto partitioning and selects the last element of each active subarray as the pivot.",
    )
    quick_rows = [
        ("Start", "Initial array", "[56, 76, 43, 6, 234, 87, 34]"),
        ("1", "Pivot 34", "[6, 34, 43, 56, 234, 87, 76]"),
        ("2", "Pivot 76 on the right subarray", "[6, 34, 43, 56, 76, 87, 234]"),
        ("3", "Pivot 56 on [43, 56]", "[6, 34, 43, 56, 76, 87, 234]"),
        ("4", "Pivot 234 on [87, 234]", "[6, 34, 43, 56, 76, 87, 234]"),
        ("Final", "All subarrays have at most one item", "[6, 34, 43, 56, 76, 87, 234]"),
    ]
    add_table(
        doc,
        ["Step", "Partition Action", "Array State"],
        quick_rows,
        widths=[0.75, 2.6, 3.65],
    )
    add_body_paragraph(
        doc,
        "After the first partition, 34 is in its final position. Recursive calls sort the left portion [6] "
        "and the right portion [43, 56, 234, 87, 76]. The remaining pivots place every value in ascending order.",
    )

    doc.add_heading("Question 6 ii Merge Sort", level=2)
    merge_rows = [
        ("Split 1", "[56, 76, 43, 6] and [234, 87, 34]"),
        ("Split 2", "[56, 76], [43, 6], [234, 87], and [34]"),
        ("Split 3", "[56], [76], [43], [6], [234], [87], and [34]"),
        ("Merge 1", "[56, 76], [6, 43], [87, 234], and [34]"),
        ("Merge 2", "[6, 43, 56, 76] and [34, 87, 234]"),
        ("Final merge", "[6, 34, 43, 56, 76, 87, 234]"),
    ]
    add_table(
        doc,
        ["Phase", "Result"],
        merge_rows,
        widths=[1.25, 5.75],
    )
    add_body_paragraph(
        doc,
        "The merge step repeatedly compares the first unmerged value in each sorted half and copies the smaller value "
        "into the result. This produces the final ascending sequence.",
    )

    # Question 7A
    doc.add_page_break()
    doc.add_heading("Question 7A C++ Program for Quicksort and Merge Sort", level=1)
    add_body_paragraph(
        doc,
        "The program copies the original data so that both algorithms receive the same unsorted input. "
        "It then prints the original sequence and both sorted results.",
    )
    add_code_block(doc, read_code("sorting_algorithms.cpp"))
    add_sample_output(
        doc,
        "Original data:  56 76 43 6 234 87 34\n"
        "Quicksort:      6 34 43 56 76 87 234\n"
        "Merge sort:     6 34 43 56 76 87 234",
    )

    # Question 7B
    doc.add_page_break()
    doc.add_heading("Question 7B Definition of a Binary Search Tree", level=1)
    add_body_paragraph(
        doc,
        "A binary search tree is a binary tree in which every node has at most two children. For each node, "
        "all values in the left subtree are smaller than the node's value, while all values in the right subtree "
        "are larger. This ordering supports efficient searching, insertion, and deletion when the tree remains balanced.",
    )
    add_bullet(doc, "The left subtree of a node contains smaller values.")
    add_bullet(doc, "The right subtree of a node contains larger values.")
    add_bullet(doc, "Each left and right subtree must also satisfy the same binary search tree rule.")

    # Question 8
    doc.add_heading("Question 8 Constructing the Binary Search Tree", level=1)
    add_body_paragraph(
        doc,
        "Insert the values in the given order: 56, 76, 43, 6, 234, 87, and 34. The first value, 56, becomes the root.",
    )
    construction_rows = [
        ("56", "Becomes the root"),
        ("76", "Greater than 56, so it becomes the right child of 56"),
        ("43", "Less than 56, so it becomes the left child of 56"),
        ("6", "Less than 56 and 43, so it becomes the left child of 43"),
        ("234", "Greater than 56 and 76, so it becomes the right child of 76"),
        ("87", "Greater than 56 and 76 but less than 234, so it becomes the left child of 234"),
        ("34", "Less than 56 and 43 but greater than 6, so it becomes the right child of 6"),
    ]
    add_table(
        doc,
        ["Inserted Value", "Placement"],
        construction_rows,
        widths=[1.45, 5.55],
    )
    add_caption(doc, "Figure 5 Binary search tree after all seven insertions")
    add_picture(doc, bst_diagram, width_inches=6.4)

    # Question 9
    doc.add_heading("Question 9 Tree Traversals", level=1)
    traversal_rows = [
        ("Preorder", "Root, left, right", "56, 43, 6, 34, 76, 234, 87"),
        ("Inorder", "Left, root, right", "6, 34, 43, 56, 76, 87, 234"),
        ("Postorder", "Left, right, root", "34, 6, 43, 87, 234, 76, 56"),
    ]
    add_table(
        doc,
        ["Traversal", "Visit Rule", "Result"],
        traversal_rows,
        widths=[1.3, 2.0, 3.7],
    )
    add_body_paragraph(
        doc,
        "The inorder traversal produces ascending order because the structure satisfies the binary search tree property.",
    )

    # Question 10
    doc.add_page_break()
    doc.add_heading("Question 10 C++ Program for the Binary Search Tree", level=1)
    add_body_paragraph(
        doc,
        "The program inserts the values recursively, performs preorder, inorder, and postorder traversals, "
        "and releases all dynamically allocated nodes before termination.",
    )
    add_code_block(doc, read_code("binary_search_tree.cpp"))
    add_sample_output(
        doc,
        "Preorder:  56 43 6 34 76 234 87\n"
        "Inorder:   6 34 43 56 76 87 234\n"
        "Postorder: 34 6 43 87 234 76 56",
    )

    # Conclusion
    doc.add_heading("Conclusion", level=1)
    add_body_paragraph(
        doc,
        "The linked-list examples show how pointer updates support flexible insertion without shifting elements. "
        "The sorting demonstrations show that quicksort partitions around pivots while merge sort combines sorted halves. "
        "The binary search tree preserves an ordering rule that makes inorder traversal return the values in ascending order.",
    )

    doc.save(OUTPUT_FILE)
    return OUTPUT_FILE


if __name__ == "__main__":
    created = build_document()
    print(created)
