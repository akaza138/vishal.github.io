"""Knowledge files -> chunks with metadata."""
import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

MAX_CHARS = 800  # the embedding model reads about 256 tokens

RESUME_SECTIONS = {
    "SUMMARY": "summary",
    "EDUCATION": "education",
    "TECHNICAL SKILLS": "skills",
    "EXPERIENCE": "experience",
    "PROJECTS": "project",
    "ACHIEVEMENTS": "achievements",
    "CERTIFICATIONS": "certifications",
}
PROJECT_KIND = {"aiml": "ai_ml_project", "software": "software_project"}
PROJECTS = {"emmi": "Emmi", "orchestrator": "Orchestrator", "sync": "SYNC AI", "ellie": "ELLIE"}


@dataclass
class Chunk:
    text: str
    profile_type: str  # aiml | software | shared
    section: str
    project_name: str
    source_document: str
    source_version: str
    title: str
    url: str = ""
    chunk_id: str = field(default="")

    def __post_init__(self):
        if not self.chunk_id:
            key = f"{self.profile_type}|{self.source_document}|{normal(self.text)}"
            self.chunk_id = hashlib.sha256(key.encode()).hexdigest()[:16]

    def metadata(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if k != "text"}


def normal(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def project_in(text: str) -> str:
    head = text.lower()
    return next((name for key, name in PROJECTS.items() if re.search(rf"\b{key}\b", head)), "")


def split_long(header: str, lines: list[str]) -> list[str]:
    """Pack lines into pieces under MAX_CHARS, never cutting a line, each starting with the header."""
    pieces, current = [], header
    for line in lines:
        if current != header and len(current) + len(line) + 1 > MAX_CHARS:
            pieces.append(current)
            current = header
        current += "\n" + line
    return pieces + [current]


def parse_front(text: str) -> tuple[dict, str]:
    _, front, body = text.split("---\n", 2)
    return dict(l.split(": ", 1) for l in front.strip().split("\n")), body


def resume_chunks(text: str) -> list[Chunk]:
    front, body = parse_front(text)
    base = dict(source_document=front["source"], source_version=front["version"])
    label = "AI/ML" if front["profile"] == "aiml" else "Software Engineering"
    chunks: list[Chunk] = []

    def add(header: str, lines: list[str], section: str, title: str, project: str = "", profile: str = ""):
        for piece in split_long(header, lines):
            chunks.append(Chunk(piece, profile or front["profile"], section, project, title=title, **base))

    for part in re.split(r"^## ", body, flags=re.M)[1:]:
        heading, *lines = part.strip().split("\n")
        section = RESUME_SECTIONS[heading.strip()]
        if section in ("experience", "project"):
            entries: list[list[str]] = []
            for line in lines:
                if " | " in line and not line.startswith("- "):
                    entries.append([line])
                elif entries:
                    entries[-1].append(line)
            for head, *rest in entries:
                project = project_in(head)
                kind = section
                if section == "project":
                    academic = "final-year project" in head.lower()
                    kind = "academic_project" if academic else PROJECT_KIND[front["profile"]]
                if rest and not rest[0].startswith("- "):
                    rest[0] = f"Technologies: {rest[0]}"
                add(head, rest, kind, project or head.split(" | ")[0], project)
        elif section in ("education", "achievements", "certifications"):
            # The same facts sit in both resumes; identical text collapses into one shared chunk later.
            facts = [l for l in lines if not l.startswith("Coursework")]
            add(f"Vishal's {section}:", facts, section, section.capitalize(), profile="shared")
            for line in lines:
                if line.startswith("Coursework"):
                    add("Vishal's degree coursework:", [line], section, "Coursework")
        else:
            add(f"Vishal's {section} ({label} profile):", lines, section, f"{section.capitalize()}, {label}")
    return chunks


def doc_chunks(text: str) -> list[Chunk]:
    front, body = parse_front(text)
    version = hashlib.sha256(text.encode()).hexdigest()[:12]
    chunks = []
    for part in re.split(r"^## ", body, flags=re.M)[1:]:
        title, *lines = part.strip().split("\n")
        meta = dict(front)
        while lines and re.match(r"(section|project|url): ", lines[0]):
            key, value = lines.pop(0).split(": ", 1)
            meta[key] = value
        for piece in split_long(title, lines):
            chunks.append(
                Chunk(piece, meta["profile"], meta["section"], meta.get("project", ""), meta["source"], version, title, meta.get("url", ""))
            )
    return chunks


def dedupe(chunks: list[Chunk]) -> list[Chunk]:
    """Keep one copy of identical text. A fact stated by two sources names both."""
    kept: dict[str, Chunk] = {}
    for c in chunks:
        first = kept.setdefault(normal(c.text), c)
        if first is c:
            continue
        if c.source_document not in first.source_document:
            first.source_document += f" and {c.source_document}"
            first.source_version += f"+{c.source_version}"
        if c.profile_type != first.profile_type:
            first.profile_type = "shared"
    return list(kept.values())


def load_knowledge(folder: Path) -> list[Chunk]:
    chunks: list[Chunk] = []
    for path in sorted((folder / "resumes").glob("*.md")):
        chunks += resume_chunks(path.read_text(encoding="utf-8"))
    for path in sorted((folder / "docs").glob("*.md")):
        chunks += doc_chunks(path.read_text(encoding="utf-8"))
    return dedupe(chunks)
