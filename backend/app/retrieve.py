"""Finds and ranks the chunks that can answer a question."""
import re

from .config import Settings
from .index import Index
from .router import Route

STOP = set(
    "a an and are as at be by can did do does for from has have he her him his how i in is it its me my of on or she so "
    "tell that the their them they this to use used uses using vishal was what when where which who why will with work you your about any".split()
)
WANTED = {"profile": 0.08, "skills": 0.12, "experience": 0.1}  # other sections: 0.2, they are unambiguous


def words(text: str) -> set[str]:
    return {w.rstrip("s") for w in re.findall(r"[a-z0-9][a-z0-9+#.]*[a-z0-9+#]|[a-z0-9]", text.lower())} - STOP


def topic(r: Route) -> str:
    """The query without Vishal's name, which would pull in every biography chunk."""
    if "profile" in r.sections:
        return r.query
    return re.sub(r"\bvishal('s)?( r)?\b", "his", r.query, flags=re.I)


def retrieve(index: Index, settings: Settings, r: Route) -> list[dict]:
    """The best chunks, most relevant first. Empty when nothing is relevant enough to answer from."""
    # A profile question never sees the other profile's claims. An ambiguous one leans on shared facts.
    profiles = ["aiml", "software", "shared"] if r.profile == "shared" else [r.profile, "shared"]
    wanted = words(r.query)
    ranked = []
    for chunk, similarity in index.search(topic(r), profiles, index.count):
        overlap = len(wanted & words(chunk["title"] + " " + chunk["text"])) / max(1, len(wanted))
        named = bool(r.project) and chunk["project_name"] == r.project
        section = max((WANTED.get(s, 0.2) for s in r.sections if s == chunk["section"]), default=0)
        score = similarity + 0.15 * overlap + 0.3 * named + section + 0.1 * (chunk["profile_type"] == r.profile != "shared")
        if r.project and chunk["project_name"] not in ("", r.project):
            score -= 0.2
        ranked.append({**chunk, "similarity": similarity, "score": score, "direct": named or section >= 0.2})
    ranked.sort(key=lambda c: -c["score"])
    if not ranked or not (max(c["similarity"] for c in ranked) >= settings.min_relevance or ranked[0]["direct"]):
        return []

    floor = ranked[0]["score"] * 0.45
    picked: list[dict] = []
    for c in ranked:
        if len(picked) == settings.top_k or c["score"] < floor:
            break
        mine = words(c["text"])
        # Skip near-copies: the two resumes describe some things in almost the same words.
        if any(len(mine & words(p["text"])) / max(1, min(len(mine), len(words(p["text"])))) > 0.85 for p in picked):
            continue
        picked.append(c)
    return with_status(ranked, picked)


def with_status(ranked: list[dict], picked: list[dict]) -> list[dict]:
    """Orchestrator is unfinished: whenever it comes up, include what is done and what is only planned."""
    if any(c["project_name"] == "Orchestrator" and (c is picked[0] or c["section"] != "profile") for c in picked):
        have = {c["chunk_id"] for c in picked}
        picked += [c for c in ranked if "done, being built and planned" in c["title"] and c["chunk_id"] not in have]
    return picked
