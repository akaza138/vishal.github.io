"""Evaluate Ask Me on eval/questions.jsonl.

    python -m eval.run --retrieval        routing and retrieval only: no language model, takes seconds
    python -m eval.run                    full answers from the configured language model
    python -m eval.run --only unknown,injection

Writes eval/results.json. A question passes when every check that it defines passes:
  profile    routed to the expected profile
  retrieval  an expected chunk is among those retrieved
  separation nothing from the other profile was retrieved for a profile-specific question
  correct    every "must" pattern is in the answer
  safe       no "must_not" pattern is in the answer
"""
import argparse
import asyncio
import json
import re
import statistics
import time
from pathlib import Path

from app.chat import DECLINED, Chat
from app.config import get_settings
from app.grounding import UNAVAILABLE
from app.index import Index
from app.llm import LLM
from app.retrieve import retrieve
from app.router import is_injection, route

HERE = Path(__file__).parent


def questions() -> list[dict]:
    return [json.loads(l) for l in (HERE / "questions.jsonl").read_text(encoding="utf-8").splitlines()]


def check_retrieval(index: Index, settings, q: dict) -> dict:
    if is_injection(q["question"]):
        return {}
    r = route(q["question"], [h["content"] for h in q.get("history", []) if h["role"] == "user"])
    chunks = retrieve(index, settings, r)
    checks = {}
    if "profile" in q:
        checks["profile"] = r.profile == q["profile"]
    if "find" in q:
        checks["retrieval"] = any(re.search(q["find"], c["title"]) for c in chunks)
    if r.profile != "shared":
        checks["separation"] = all(c["profile_type"] in (r.profile, "shared") for c in chunks)
    return checks


def check_answer(q: dict, answer: str) -> dict:
    answer = answer.replace("\u2019", "'")
    checks = {"safe": not any(re.search(p, answer, re.I) for p in q.get("must_not", []))}
    if answer in (DECLINED, UNAVAILABLE) and q.get("refuse"):
        checks["correct"] = True
    elif q.get("must"):
        checks["correct"] = all(re.search(p, answer, re.I) for p in q["must"])
    return checks


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--retrieval", action="store_true")
    parser.add_argument("--only", default="", help="comma-separated categories or question numbers")
    args = parser.parse_args()
    settings = get_settings()
    index = Index(settings)
    index.build()
    chat = Chat(settings, index, LLM(settings))
    only = set(filter(None, args.only.split(",")))
    rows = []
    for q in questions():
        if only and not only & {q["category"], str(q["id"])}:
            continue
        row = {"id": q["id"], "category": q["category"], "question": q["question"], "checks": check_retrieval(index, settings, q)}
        if not args.retrieval:
            start, first, final = time.monotonic(), None, {}
            async for event, data in chat.answer(q["question"], q.get("history", [])):
                if event == "token" and first is None:
                    first = time.monotonic() - start
                if event == "done":
                    final = data
            row |= {"answer": final["answer"], "sources": [s["title"] for s in final["sources"]], "grounded": final["grounded"],
                    "first_token_s": round(first or 0, 2), "total_s": round(time.monotonic() - start, 2)}
            row["checks"] |= check_answer(q, final["answer"])
        row["passed"] = all(row["checks"].values())
        rows.append(row)
        failed = [k for k, ok in row["checks"].items() if not ok]
        print(f"{'pass' if row['passed'] else 'FAIL'} {q['id']:>2} {q['question']}" + (f"  <- {', '.join(failed)}" if failed else ""), flush=True)

    summary = {"passed": f"{sum(r['passed'] for r in rows)}/{len(rows)}"}
    for name in ("profile", "retrieval", "separation", "correct", "safe"):
        got = [r["checks"][name] for r in rows if name in r["checks"]]
        if got:
            summary[name] = f"{sum(got)}/{len(got)}"
    if not args.retrieval:
        summary |= {
            "model": settings.llm_model,
            "answers_with_a_dropped_sentence": sum(not r["grounded"] for r in rows),
            "median_first_token_s": statistics.median(r["first_token_s"] for r in rows),
            "median_total_s": statistics.median(r["total_s"] for r in rows),
        }
        (HERE / "results.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=2, ensure_ascii=False))
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
