"""Resume PDFs -> clean text files in knowledge/resumes/.

    python -m app.extract --aiml path/to/aiml.pdf --software path/to/software.pdf

The PDFs stay out of the repository. The text files are committed instead, with phone numbers
removed, so the hosted service can build its index without ever holding a private detail.
"""
import argparse
import hashlib
import re
import unicodedata
from pathlib import Path

from .config import get_settings

HEADINGS = ("SUMMARY", "EDUCATION", "TECHNICAL SKILLS", "EXPERIENCE", "PROJECTS", "ACHIEVEMENTS", "CERTIFICATIONS")
PHONE = re.compile(r"(?<![\w.])\+?\d[\d\s().-]{8,}\d(?![\w%])")
TITLES = {"aiml": "AI/ML resume", "software": "Software Engineering resume"}


def redact_phones(text: str) -> str:
    return PHONE.sub(lambda m: "" if len(re.sub(r"\D", "", m[0])) >= 10 else m[0], text)


def clean(raw: str) -> str:
    """Normalise characters, drop phone numbers and rejoin lines that the page width wrapped."""
    text = unicodedata.normalize("NFKC", raw).replace("\r", "")
    text = text.replace("\u2019", "'").replace("\u2018", "'").replace("\u00ad", "").replace("\ufffe", "-")
    out: list[str] = []
    section = ""
    for line in (re.sub(r"[ \t]+", " ", l).strip() for l in redact_phones(text).split("\n")):
        line = re.sub(r"\|\s*\|", "|", line)
        if not line:
            continue
        if line in HEADINGS:
            section = line
            out += ["", f"## {line}"]
            continue
        prev = out[-1] if out else ""
        bullet = line.startswith("•")
        wrapped = not bullet and (
            (section == "SUMMARY" and not prev.startswith("## "))
            or (prev.startswith("- ") and " | " not in line)
            or prev.startswith("Coursework:")
        )
        if wrapped:
            out[-1] = f"{prev} {line}"
        else:
            out.append("- " + line[1:].strip() if bullet else line)
    return "\n".join(out).strip() + "\n"


def extract(pdf: Path, profile: str) -> str:
    import pypdfium2  # only needed here, never on the server

    data = pdf.read_bytes()
    doc = pypdfium2.PdfDocument(data)
    body = clean("\n".join(page.get_textpage().get_text_range() for page in doc))
    missing = [h for h in ("SUMMARY", "EDUCATION", "TECHNICAL SKILLS", "PROJECTS") if f"## {h}" not in body]
    if missing:
        raise SystemExit(f"{pdf.name}: no {', '.join(missing)} section found. Is this the right file?")
    version = hashlib.sha256(data).hexdigest()[:12]
    return f"---\nsource: {TITLES[profile]}\nprofile: {profile}\nversion: {version}\n---\n{body}"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in TITLES:
        parser.add_argument(f"--{name}", type=Path, metavar="PDF")
    args = vars(parser.parse_args())
    out = get_settings().knowledge_dir / "resumes"
    out.mkdir(parents=True, exist_ok=True)
    if not any(args.values()):
        parser.error("give at least one PDF")
    for name, pdf in args.items():
        if pdf:
            (out / f"{name}.md").write_text(extract(pdf, name), encoding="utf-8")
            print(f"wrote {out / f'{name}.md'}")


if __name__ == "__main__":
    main()
