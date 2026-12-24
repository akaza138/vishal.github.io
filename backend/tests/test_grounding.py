import pytest

from app.grounding import Sentences, Verifier

CONTEXT = "Emmi uses PyTorch and PostgreSQL. 9.7% error rate on 31,200 glyphs. Code: https://github.com/akaza138/emmi"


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
    assert (Verifier(CONTEXT, "Orchestrator").problem(sentence) == "") is ok


def test_a_dropped_lead_in_takes_its_list_with_it():
    v = Verifier(CONTEXT, "Orchestrator")
    lines = ["Vishal has implemented these parts:\n", "\n", "- Chat\n", "- Audit log\n", "\n", "The rest is planned.\n"]
    assert "".join(map(v.check, lines)).strip() == "The rest is planned."


def test_only_the_dropped_items_own_list_is_removed():
    v = Verifier(CONTEXT, "Orchestrator")
    lines = ["- **Implemented (being built)**:\n", "  - Chat\n", "- **Planned**:\n", "  - Verifier\n"]
    assert "".join(map(v.check, lines)).lstrip("\n") == "- **Planned**:\n  - Verifier\n"
    assert v.check("- Implemented: nothing yet\n")


def test_orchestrators_planned_features_need_a_status():
    def run(*lines):
        v = Verifier(CONTEXT, "Orchestrator")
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
