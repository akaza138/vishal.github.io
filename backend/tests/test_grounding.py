from pathlib import Path

import pytest

from app.grounding import Sentences, Verifier

CONTEXT = "Emmi uses PyTorch and PostgreSQL. 9.7% error rate on 31,200 glyphs. Code: https://github.com/akaza138/emmi"

# The real notes, so that these tests also show that true sentences get through.
NOTES = (Path(__file__).parents[1] / "knowledge/docs/orchestrator.md").read_text(encoding="utf-8")


@pytest.mark.parametrize("sentence", [
    "Emmi uses PyTorch.",
    "It reached a 9.7% error rate on 31200 glyphs.",
    "It stores data in Postgres.",
    "See https://github.com/akaza138/emmi.",
    "There is no verified information about Kubernetes.",
    "I can't confirm 500 solved problems.",
    "1. PyTorch",
    "He used two models and 3 datasets.",
    "He can express ideas clearly.",
])
def test_supported_sentences_pass(sentence):
    assert Verifier(CONTEXT).problem(sentence) == ""


@pytest.mark.parametrize("sentence,why", [
    ("He also knows TensorFlow.", "technology"),
    ("It is 97% accurate.", "number"),
    ("He solved 500 problems.", "number"),
    ("See https://evil.example/emmi.", "link"),
    ("SYNC AI is a complete sign-language translation system.", "claim"),
])
def test_unsupported_sentences_are_caught(sentence, why):
    assert Verifier(CONTEXT).problem(sentence) == why


def test_phone_numbers_never_leave():
    assert "9876543210" not in Verifier("call +91 9876543210").check("Call +91 9876543210 now.")


def test_sentences_split_across_tokens_and_lose_nothing():
    text = "Emmi hits 9.7% on IAM. It uses ONNX!\n- one\n- two"
    s, out = Sentences(), []
    for i in range(0, len(text), 3):
        out += s.feed(text[i : i + 3])
    out += s.rest()
    assert "".join(out) == text and out[0] == "Emmi hits 9.7% on IAM. "


@pytest.mark.parametrize("sentence,ok", [
    ("Vishal has implemented the desktop app interface.", False),
    ("The planner is already working.", False),
    ("Each new agent is built on its own branch.", False),  # planned, so it needs saying
    ("Each new agent would get its own branch, by design.", True),
    ("The approval protocol is specified but not implemented.", True),
    ("The interface is being built.", True),
])
def test_orchestrator_is_never_described_as_done(sentence, ok):
    assert (Verifier(NOTES, "Orchestrator").problem(sentence) == "") is ok


def test_a_dropped_lead_in_takes_its_list_with_it():
    v = Verifier(NOTES, "Orchestrator")
    lines = ["Vishal has implemented these parts:\n", "\n", "- Chat\n", "- Audit log\n", "\n", "The rest is planned.\n"]
    assert "".join(map(v.check, lines)).strip() == "The rest is planned."


def test_only_the_dropped_items_own_list_is_removed():
    v = Verifier(NOTES, "Orchestrator")
    lines = ["- **Implemented (being built)**:\n", "  - Chat\n", "- **Planned**:\n", "  - Verifier\n"]
    assert "".join(map(v.check, lines)).lstrip("\n") == "- **Planned**:\n  - Verifier\n"
    assert v.check("- Implemented: nothing yet\n")


def test_orchestrators_planned_features_need_a_status():
    def run(*lines):
        v = Verifier(NOTES, "Orchestrator")
        return "".join(map(v.check, lines))

    assert "verifier" not in run("It includes:\n", "- A chat interface\n", "- A separate verifier\n")
    assert "planner" not in run("Orchestrator uses a planner to split work.\n")
    for lead in ("Planned:\n", "- **Being designed**:\n", "Several parts are still planned. "):
        assert "verifier" in run(lead, "  - A separate verifier\n")
    assert "planner" not in run("Planned:\n", "- RAG\n", "\n", "It has a planner.\n")


def test_placeholder_links_become_plain_text():
    assert Verifier(CONTEXT).check("See [his profile](link here).") == "See his profile."


def test_a_sentence_said_again_is_dropped():
    v = Verifier(CONTEXT)
    first = "It is specified to have a Python backend that serves models, and an interface. "
    assert v.check(first.replace("a Python", "a")) and not v.check(first.replace("a Python", "a").replace("specified", "planned"))
    assert v.dropped == ["repeat"]


def test_invented_orchestrator_features_are_dropped_in_an_aside():
    v = Verifier(NOTES)
    answer = """He is building Orchestrator, an offline AI agent workbench. Its features include:
- A plugin system for adding new AI agents
- A task scheduler for running AI agents

All of these features are planned."""
    kept = "".join(v.check(line) for line in answer.replace("workbench. ", "workbench.\n").splitlines(keepends=True))
    assert "Orchestrator, an offline" in kept and "plugin" not in kept and "scheduler" not in kept and "include" not in kept


@pytest.mark.parametrize("sentence,ok", [
    ("The following features are being built:", True),
    ("- Being built: a planner that splits a request into steps.", True),
    ("- Being built: a plugin marketplace with user accounts.", False),
    ("It is being built with a web interface.", False),
])
def test_orchestrator_features_must_be_in_its_notes(sentence, ok):
    assert (Verifier(NOTES, "Orchestrator").problem(sentence) == "") is ok


def test_designed_parts_are_not_listed_as_being_built():
    flow = "  - A flow where each new agent gets its own Git branch and is merged only when the user approves.\n"
    v = Verifier(NOTES, "Orchestrator")
    assert v.check("- Being built:\n") and not v.check(flow).strip()
    assert v.check("- Planned:\n") and v.check(flow)
    assert not v.check("Orchestrator is being built with a flow where each new agent gets its own branch.")


def test_a_link_with_escaped_underscores_is_recognised():
    assert Verifier("https://leetcode.com/u/akaza__/").problem("See https://leetcode.com/u/akaza\\_\\_/.") == ""


def test_sync_ai_is_not_called_finished():
    v = Verifier(NOTES + "SYNC AI is a prototype.")
    assert v.problem("- SYNC AI, a speech-to-sign-gloss prototype, completed") == "status"
    assert v.problem("- SYNC AI: prototype, not completed") == ""


def test_a_project_list_may_have_orchestrator_as_a_heading():
    v = Verifier(NOTES)
    lines = ["- **Orchestrator** (final-year project):\n", "  - Status: in progress\n"]
    assert "".join(map(v.check, lines)) == "".join(lines)
