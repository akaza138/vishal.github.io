import pytest

from app.chunking import Chunk, dedupe, load_knowledge
from app.config import Settings
from app.extract import clean, redact_phones
from app.index import Index

FOLDER = Settings(_env_file=None).knowledge_dir


def chunk(text, profile="aiml", source="A"):
    return Chunk(text, profile, "skills", "", source, "v1", "t")


def test_phone_numbers_are_removed_but_other_numbers_stay():
    text = "Coimbatore | +91 9876543210 | a@b.co, 31,200 glyphs, 784–192–60, 2026, (987) 654-3210"
    out = redact_phones(text)
    assert "9876543210" not in out and "654-3210" not in out
    assert "31,200" in out and "784–192–60" in out and "2026" in out


def test_wrapped_resume_lines_are_rejoined():
    raw = "EXPERIENCE\r\nEngineer | ACME Feb 2026\r\n• Built a thing that\r\nspans two lines.\r\n• Second."
    assert clean(raw) == "## EXPERIENCE\nEngineer | ACME Feb 2026\n- Built a thing that spans two lines.\n- Second.\n"


def test_knowledge_holds_no_phone_number():
    for path in FOLDER.rglob("*.md"):
        text = path.read_text(encoding="utf-8")
        assert redact_phones(text) == text, path


def test_every_chunk_has_full_metadata():
    chunks = load_knowledge(FOLDER)
    assert len({c.chunk_id for c in chunks}) == len(chunks) > 30
    for c in chunks:
        assert c.profile_type in ("aiml", "software", "shared")
        assert c.section and c.source_document and c.source_version and c.title and len(c.text) < 1000
    assert {"Emmi", "Orchestrator", "SYNC AI", "ELLIE"} <= {c.project_name for c in chunks}


def test_identical_facts_in_both_resumes_become_one_shared_chunk():
    one, other = chunk("Python, SQL"), chunk("Python,  sql", "software", "B")
    merged = dedupe([one, other, chunk("Java")])
    assert len(merged) == 2
    assert merged[0].profile_type == "shared" and merged[0].source_document == "A and B"


def fake_embed(texts):
    return [[float(len(t)), 1.0, 0.5] for t in texts]


def test_reindex_is_skipped_when_unchanged_and_keeps_the_live_index_on_failure(tmp_path):
    knowledge = tmp_path / "k"
    (knowledge / "docs").mkdir(parents=True)
    doc = knowledge / "docs" / "a.md"
    doc.write_text("---\nsource: Doc\nprofile: shared\n---\n## Title\nsection: profile\nHello there.\n")
    ix = Index(Settings(_env_file=None, knowledge_dir=knowledge, data_dir=tmp_path / "d"), embed=fake_embed)
    assert ix.build()["status"] == "indexed"
    assert ix.build()["status"] == "unchanged"
    assert ix.build(force=True)["status"] == "indexed"

    doc.write_text(doc.read_text() + "## Second\nsection: profile\nMore.\n")

    def broken(texts):
        raise OSError("no model")

    ix.embed = broken
    with pytest.raises(OSError):
        ix.build()
    assert ix.count == 1 and ix.collection.count() == 1
    ix.embed = fake_embed
    assert ix.build()["chunks"] == 2
    assert len(ix.client.list_collections()) == 1
