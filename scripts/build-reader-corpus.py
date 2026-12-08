"""Extract the pinned Gutenberg HTML and Bordeaux Wikisource EPUB into reader sections."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import unicodedata
from zipfile import ZipFile
from lxml import html

books = [
    dict(id="kant", title="순수이성비판", author="임마누엘 칸트", projectId="00000000-0000-4000-8000-000000000036"),
    dict(id="nietzsche", title="차라투스트라는 이렇게 말했다", author="프리드리히 니체", projectId="00000000-0000-4000-8000-000000000037"),
    dict(id="montaigne", title="수상록", author="미셸 드 몽테뉴", projectId="00000000-0000-4000-8000-000000000038"),
]
sources = [
    (6342, "kant-a", "kant", "독일어 원전 · A판", "de", "1781", ""),
    (6343, "kant-b", "kant", "독일어 원전 · B판", "de", "1787", ""),
    (4280, "kant-en", "kant", "영어 · Meiklejohn", "en", "1855", "J. M. D. Meiklejohn"),
    (7205, "nietzsche-de", "nietzsche", "독일어 원전", "de", "1883–1885", ""),
    (1998, "nietzsche-en", "nietzsche", "영어 · Common", "en", "1909", "Thomas Common"),
    (3600, "montaigne-en", "montaigne", "영어 · Cotton / Hazlitt", "en", "1877", "Charles Cotton (편집 William Carew Hazlitt)"),
]
french_url = "https://fr.wikisource.org/wiki/Essais/exemplaire_de_Bordeaux,_1588-1592"
acquired = "2026-12-08"
section_limit = 85000

def clean(value):
    return re.sub(r"\s+", " ", value).strip()

def display(node):
    return clean(node.text_content())

def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()

def split_sections(sections):
    for section in sections:
        paragraphs = section["paragraphs"]
        if not paragraphs:
            paragraphs = [section["title"]]
        chunks = [[]]
        size = 0
        for paragraph in paragraphs:
            pieces = [paragraph]
            if len(paragraph) > section_limit:
                # The source paragraph stays intact unless it exceeds a section.
                pieces = [paragraph[i:i + section_limit] for i in range(0, len(paragraph), section_limit)]
            for piece in pieces:
                if chunks[-1] and size + len(piece) > section_limit:
                    chunks.append([])
                    size = 0
                chunks[-1].append(piece)
                size += len(piece)
        for index, chunk in enumerate(chunks):
            title = section["title"] if len(chunks) == 1 else f'{section["title"]} · {index + 1}/{len(chunks)}'
            notes = []
            offset = sum(len(previous) for previous in chunks[:index])
            for note in section.get("notes", []):
                located = note.get("paragraph")
                if located is None and index == 0:
                    notes.append(note)
                elif located is not None and offset <= located < offset + len(chunk):
                    notes.append(dict(note, paragraph=located - offset))
            subset = dict(title=title, source=section.get("source"), parallel=section.get("parallel") if index == 0 else None,
                          paragraphs=chunk, notes=notes)
            yield subset

def pg_extract(file, number):
    root = html.fromstring(file.read_text(encoding="utf-8-sig"))
    body = root.find("body")
    nodes = list(body.iter())
    start = nodes.index(root.get_element_by_id("pg-start-separator"))
    end = nodes.index(root.get_element_by_id("pg-end-separator"))
    headings = []
    current = dict(title="표제 및 차례", paragraphs=[], notes=[])
    part = ""
    count = 0
    for node in nodes[start + 1:end]:
        if not isinstance(node.tag, str):
            continue
        value = display(node) if node.tag in ("h1","h2","h3","h4","p","pre","li","td") else ""
        if not value:
            continue
        heading = (
            number in (6342,6343) and node.tag == "p" and re.search(r"margin-top: [34]em", node.get("style", "")) and len(value) < 240
            or number == 4280 and node.tag in ("h2","h3","h4") and not node.xpath("ancestor::table")
            or number == 7205 and node.tag in ("h2","h3") and not node.xpath("ancestor::table")
            or number in (1998,3600) and node.tag == "h2"
        )
        if heading:
            if current["paragraphs"] or current["notes"]:
                headings.append(current)
            if number == 7205 and node.xpath('./a[starts-with(@id,"part")]'):
                part = value
            if number == 1998 and (re.search(r"(FIRST|SECOND|THIRD|FOURTH(?: AND LAST)?) PART\.", value) or value == "APPENDIX."):
                part = value.removeprefix("THUS SPAKE ZARATHUSTRA. ").rstrip(".")
            if number == 3600 and not part:
                part = "BOOK THE FIRST"
            if number == 3600 and re.match(r"BOOK (THE )?(FIRST|SECOND|THIRD)", value):
                part = value
            name = part + " · " + value if part and part != value else value
            label = value.rstrip(".").lower()
            comparison = {"zarathustra’s vorrede":"prologue","zarathustra’s prologue":"prologue",
                          "von den drei verwandlungen":"metamorphoses","i. the three metamorphoses":"metamorphoses"}
            anchor = node.get("id") or next(iter(node.xpath("./a/@id")), None)
            current = dict(title=name, paragraphs=[], notes=[], parallel=comparison.get(label),
                           source=f"https://www.gutenberg.org/cache/epub/{number}/pg{number}-images.html#{anchor}" if anchor else None)
            continue
        if node.tag in ("td","li") and node.xpath(".//p|.//li|.//td|.//pre"):
            continue
        if node.tag in ("p","pre","td","li","h1","h2","h3","h4"):
            if node.get("class") == "footnote":
                label = re.match(r"\[(\d+)\]", value)
                note_id = label[1] if label else str(len(current["notes"]) + 1)
                role = "translator" if re.search(r"(?:—|–|--|\[)\s*(?:Tr\.|Translator)", value) else "edition"
                if number == 4280 and note_id in {"1", "3", "8"}:
                    role = "author"
                note = dict(label=note_id, text=value, role=role)
                reference = "[" + note_id + "]"
                for position, candidate in enumerate(current["paragraphs"]):
                    if reference in candidate:
                        note["paragraph"] = position
                        break
                current["notes"].append(note)
            else:
                current["paragraphs"].append(value)
            count += 1
    if current["paragraphs"] or current["notes"]:
        headings.append(current)
    if count < 1100:
        raise ValueError(f"Source {number} is missing most body blocks")
    return list(split_sections(headings))

def french_extract(file):
    results = []
    count = Counter()
    with ZipFile(file) as zip:
        for name in zip.namelist():
            match = re.fullmatch(r"OPS/c\d+_Essais_Livre_(I{1,3})_Chapitre_(\d+)\.xhtml", name)
            preface = name.endswith("Essais_Au_lecteur.xhtml")
            if not match and not preface:
                continue
            doc = html.fromstring(zip.read(name))
            title = next((display(x) for x in doc.xpath("//body//h3|//body//h2") if display(x)), "Au lecteur")
            source = "https://fr.wikisource.org/wiki/Essais/Au_lecteur"
            if match:
                book, chapter = match.groups()
                source = f"https://fr.wikisource.org/wiki/Essais/Livre_{book}/Chapitre_{chapter}"
                title = f"Livre {book}, chapitre {chapter} · {title}"
                count[book] += 1
            blocks = []
            notes = []
            for node in doc.xpath("//body//p|//body//pre|//body//li[not(.//p or .//li)]"):
                text = display(node)
                if not text:
                    continue
                if node.xpath('ancestor::*[contains(@class,"references")]'):
                    notes.append(dict(label=str(len(notes) + 1), text=text, role="edition"))
                else:
                    blocks.append(text)
            if not blocks:
                raise ValueError(f"Empty Bordeaux section: {name}")
            results.append(dict(title=title, source=source, paragraphs=blocks, notes=notes))
    if count != {"I":57,"II":37,"III":13}:
        raise ValueError(f"Incomplete Bordeaux chapters: {count}")
    return list(split_sections(results))

def signature(paragraphs):
    result = bytearray(2048)
    for paragraph in paragraphs:
        normalized = clean(unicodedata.normalize("NFKC", paragraph).lower())
        units = [ord(c) for c in normalized]
        for a, b, c in zip(units, units[1:], units[2:]):
            bit = (a * 193 + b * 769 + c * 6151) & 16383
            result[bit >> 3] |= 1 << (bit & 7)
    return result

def add_edition(root, metadata, sections):
    records = []
    indexed = bytearray()
    tree = hashlib.sha256()
    directory = root / metadata["id"]
    directory.mkdir(parents=True, exist_ok=True)
    for index, section in enumerate(sections):
        identifier = str(index + 1)
        body = encode(dict(paragraphs=section["paragraphs"], notes=section["notes"]))
        tree.update(body)
        indexed += signature(section["paragraphs"])
        (directory / (identifier + ".json")).write_bytes(body)
        characters = sum(len(p.encode("utf-16-le")) // 2 for p in section["paragraphs"])
        record = dict(id=identifier, title=section["title"], characters=characters, paragraphCount=len(section["paragraphs"]))
        record.update({k: section[k] for k in ("source","parallel") if section.get(k)})
        records.append(record)
    version = tree.hexdigest()
    (directory / "search.bin").write_bytes(indexed)
    (directory / "edition.json").write_bytes(encode(dict(metadata, version=version, chapters=records)))
    print(metadata["id"], len(records), f"{sum(r['characters'] for r in records):,} UTF-16 units", version[:12])
    return dict(metadata, version=version)

def main(input_path):
    root = Path("public/reader-corpus")
    editions = []
    for number, edition_id, book, label, lang, year, translator in sources:
        metadata = dict(id=edition_id, bookId=book, label=label, language=lang, year=year, translator=translator,
                        source=f"https://www.gutenberg.org/ebooks/{number}",
                        license="퍼블릭 도메인 원전·역문 · Project Gutenberg 전자본에서 발행 정보와 라이선스 안내 분리",
                        acquired=acquired, coverage="출처 전문 (삽화 제외)")
        editions.append(add_edition(root, metadata, pg_extract(input_path / f"{number}.book.html", number)))
    editions.append(add_edition(root, dict(id="montaigne-fr", bookId="montaigne", label="프랑스어 원전 · 보르도본", language="fr",
        year="1588–1592", translator="", source=french_url, license="원전 퍼블릭 도메인 · 위키문헌 기여자의 전사 CC BY-SA 4.0",
        acquired=acquired, coverage="3권 107장 및 독자에게 (이미지 제외)"), french_extract(input_path / "bordeaux.epub")))
    Path("library/catalog.json").write_text(json.dumps(dict(books=books, editions=editions), ensure_ascii=False, indent=2) + "\n")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("sources", type=Path, help="Directory containing pinned Gutenberg HTML and Bordeaux EPUB")
    main(parser.parse_args().sources)
