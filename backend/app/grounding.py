"""Checks the model's words against the retrieved text, sentence by sentence, before a visitor sees them.

The prompt asks the model to stay grounded; this enforces the parts that code can check: figures,
technologies, links, phone numbers and a few project rules. A sentence that fails is dropped.
"""
import logging
import re

from .extract import redact_phones

log = logging.getLogger("askme.grounding")

UNAVAILABLE = "I don't have verified information about that in Vishal's portfolio."

# Names a model is likely to add by habit. One counts as unsupported only when the retrieved text lacks it.
TECH = """
python java javascript typescript c++ c# golang rust kotlin swift php ruby scala matlab haskell react next.js vue angular
svelte tailwind bootstrap node.js express django flask fastapi spring laravel rails graphql grpc pytorch tensorflow keras
scikit-learn sklearn jax pandas numpy scipy opencv yolo xgboost lightgbm hugging face transformers langchain langgraph
llamaindex dspy instructor crewai autogen chromadb pinecone weaviate faiss qdrant milvus pgvector openai gpt-4 gpt chatgpt
gemini llama claude mistral ollama whisper stable diffusion bert postgresql postgres mysql mongodb sqlite redis cassandra
dynamodb elasticsearch firebase supabase kafka rabbitmq celery airflow spark hadoop snowflake dbt mlflow wandb kubeflow
docker kubernetes terraform ansible jenkins github actions gitlab circleci aws azure gcp google cloud lambda sagemaker
bedrock ec2 s3 heroku vercel netlify render prometheus grafana datadog sentry nginx pytest unittest selenium playwright
cypress jest unity unreal flutter react native android ios electron tauri arduino raspberry pi three.js webgl blender
gans reinforcement learning lora
"""
PHRASES = ["hugging face", "stable diffusion", "github actions", "google cloud", "react native", "raspberry pi", "reinforcement learning"]
_rest = TECH
for _p in PHRASES:
    _rest = _rest.replace(_p, " ")
# "Express", "render", "swift" and the like are also plain English, so they count only when capitalised.
PLAIN = {"express", "spring", "rails", "render", "spark", "lambda", "swift", "rust", "ruby", "unity", "unreal", "flutter",
         "transformers", "instructor", "jest", "whisper", "bootstrap", "electron", "angular", "gemini", "flask", "scala", "cypress", "snowflake"}
NAMES = sorted({*PHRASES, *_rest.split()}, key=len, reverse=True)
TECH_RE = re.compile(r"(?<![\w.])(" + "|".join(map(re.escape, NAMES)) + r")(?![\w+#]|\.\w)", re.I)
NUMBER = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?")
URL = re.compile(r"(?:https?://|www\.)[^\s)\]>\"']+|[\w.+-]+@[\w-]+\.[\w.]+", re.I)
NEGATION = re.compile(r"\b(no|not|nothing|none|never|without|cannot|unavailable|unverified)\b|n't\b", re.I)
# Orchestrator is unfinished, so nothing may say that a part of it is done.
FINISHED = re.compile(
    r"\b(has|have|already|fully|now)\s+(been\s+)?(implement|built|complet|finish|shipp|deploy|releas|creat|develop|deliver)\w*"
    r"|\b(is|are)\s+(already\s+|now\s+|fully\s+)*(implemented|complete|completed|finished|live|deployed|working|functional)\b"
    r"|\bimplemented\b[^.]*:\s*$",
    re.I,
)
LABELLED_DONE = re.compile(r"^\W*(implemented|completed?|finished|done)\b", re.I)
# Parts that exist only as a design. Naming one needs a word such as "planned" beside it or in its list's lead-in.
UNBUILT = re.compile(r"\b(multi-agent|planner|replan\w*|delegat\w+|verifier|retrieval|rag|own branch|separate branch\w*|git-(style|based)|approval|approve\w*)\b", re.I)
UNDERWAY = re.compile(r"\b(plan(s|ned|ning)?|design\w*|specif\w+|being|in progress|underway|unfinished|yet)\b", re.I)
MD_LINK = re.compile(r"\[([^\]]+)\]\((?!https?://|mailto:)[^)]*\)")
ITEM = re.compile(r"^\s*([-*•]|\d+[.)])\s")
WORD = re.compile(r"[a-z][\w'-]*")
# SYNC AI is a prototype; no source calls it finished.
SYNC_DONE = re.compile(r"\b(completed?|finished|production[- ]ready)\b", re.I)
NAME_ONLY = re.compile(r"^[\W\d]*Orchestrator\W*(\([^)]*\))?\W*$", re.I)  # "- **Orchestrator**:" in a list of projects
PROJECT = re.compile(r"\b(Orchestrator|Emmi|SYNC|ELLIE)\b", re.I)
# Parts that the resumes call "designing", so "being built" overstates them.
DESIGN_ONLY = re.compile(r"\b(own|separate) (git )?branch\w*|git-(style|based)|retrieval|\brag\b|baselines?\b", re.I)
BUILDING = re.compile(r"\b(being built|building)\b", re.I)
DESIGNING = re.compile(r"\b(plan(s|ned|ning)?|design\w*)\b", re.I)
# Words that a true sentence about Orchestrator may add to the notes without adding a claim.
GLUE = set("""a an the and or of to in on for with by as at it its is are was be been being has have will would that this these
those which who where each all so far yet not no any part parts feature features following include includes including current
currently rest vishal vishal's he his him also working work main goal called named status implemented listed below available""".split())
FULL_TRANSLATION = re.compile(r"\b(complete|full|fully|real-time)\b.{0,40}\bsign[- ]language translat", re.I)


def tech_in(text: str) -> set[str]:
    found = set()
    for m in TECH_RE.finditer(text):
        name = m[1].lower()
        if name in PLAIN and m[1][0].islower():
            continue
        found.add({"postgres": "postgresql"}.get(name, name))
    return found


def numbers_in(text: str) -> set[str]:
    return {n.replace(",", "").rstrip(".") for n in NUMBER.findall(text)}


class Verifier:
    def __init__(self, context: str, project: str = ""):
        self.project = project
        self.orphans: int | None = None  # indent of a dropped lead-in whose list is still arriving
        self.context = context.lower()
        self.numbers = numbers_in(context)
        self.tech = tech_in(context)
        self.dropped: list[str] = []
        self.stems = {w[:5] for w in WORD.findall(self.context)}
        self.topic = project  # the project that the answer is talking about
        self.said: list[set[str]] = []  # the words of each longer sentence so far
        self.lead_in = ""  # the line above a list
        self.status_given = False  # the lead-in above says that what follows is unfinished

    def problem(self, sentence: str) -> str:
        """Why this sentence is not supported, or an empty string."""
        for link in URL.findall(sentence):
            if link.replace("\\", "").lower().rstrip("/.,;:*_`!?") not in self.context:
                return "link"
        plain = URL.sub(" ", sentence)
        denies = bool(NEGATION.search(plain))
        if not denies:
            plain = re.sub(r"^\s*(#+\s*)?\d+[.)]\s", "", plain)  # list numbering
            for n in numbers_in(plain) - self.numbers:
                if not (len(n) == 1 and f"{n}%" not in plain):
                    return "number"
            if tech_in(plain) - self.tech:
                return "technology"
            if FULL_TRANSLATION.search(plain):
                return "claim"
            named = {n.lower() for n in PROJECT.findall(plain)}
            about = "orchestrator" in named or (not named and self.topic.lower() == "orchestrator")
            if "sync" in named and SYNC_DONE.search(plain):
                return "status"
            if about and (LABELLED_DONE.search(plain) or (FINISHED.search(plain) and not UNDERWAY.search(plain))):
                return "status"
            if about and UNBUILT.search(plain) and not UNDERWAY.search(plain) and not (self.status_given and ITEM.match(plain)):
                return "status"
            if about and DESIGN_ONLY.search(plain) and not DESIGNING.search(plain):
                if BUILDING.search(plain) or (ITEM.match(plain) and BUILDING.search(self.lead_in)):
                    return "status"
            if about and self.invents(plain):
                return "invented"
        return ""

    def invents(self, sentence: str) -> bool:
        """Whether a sentence about Orchestrator says something that its notes do not.

        Its notes are short and it is unfinished, so a model tends to fill in likely features."""
        if sentence.rstrip(" *_\n").endswith(":") and self.project != "Orchestrator" and not NAME_ONLY.match(sentence):
            return True  # an aside about Orchestrator needs no feature list
        if re.search(r"\bweb\b", sentence, re.I):
            return True  # it is a desktop app
        said = [w for w in WORD.findall(sentence.lower()) if w not in GLUE]
        return len(said) > 1 and sum(w[:5] in self.stems for w in said) < 0.75 * len(said)

    def repeats(self, sentence: str) -> bool:
        """Whether this is an earlier sentence again with a word or two changed."""
        now = set(re.findall(r"[\w-]+", sentence.lower()))
        if len(now) < 8 or ITEM.match(sentence):
            return False
        if any(len(now & before) >= 0.8 * len(now | before) for before in self.said):
            return True
        self.said.append(now)
        return False

    def check(self, sentence: str) -> str:
        sentence = MD_LINK.sub(r"\1", redact_phones(sentence.replace("\\_", "_")))
        indent = len(sentence) - len(sentence.lstrip())
        if self.orphans is not None and (not sentence.strip() or (ITEM.match(sentence) and indent > self.orphans)):
            return ""
        self.orphans = None
        if names := PROJECT.findall(sentence):
            self.topic = names[-1]
        why = self.problem(sentence) or ("repeat" if self.repeats(sentence) else "")
        in_list = ITEM.match(sentence) and not sentence.rstrip(" *_\n").endswith(":")
        if sentence.rstrip(" *_\n").endswith(":"):
            self.lead_in = sentence
        elif sentence.strip() and not ITEM.match(sentence):
            self.lead_in = ""
        if sentence.strip() and not (self.status_given and in_list):
            self.status_given = bool(UNDERWAY.search(sentence))
        if why:
            if sentence.rstrip(" *_\n").endswith(":"):
                self.orphans = indent if ITEM.match(sentence) else -1
            log.debug("dropped (%s): %s", why, sentence.strip())
            self.dropped.append(why)
            return "\n" if sentence.endswith("\n") else ""
        return sentence


# A sentence ends at punctuation followed by space, or at a line break.
BREAK = re.compile(r"(?<=[.!?])[ \t]+(?=[^a-z\s])|\n")


class Sentences:
    """Turns a stream of model tokens into whole sentences."""

    def __init__(self):
        self.buffer = ""

    def feed(self, text: str) -> list[str]:
        self.buffer += text
        out = []
        while m := BREAK.search(self.buffer):
            out.append(self.buffer[: m.end()])
            self.buffer = self.buffer[m.end():]
        return out

    def rest(self) -> list[str]:
        rest, self.buffer = self.buffer, ""
        return [rest] if rest else []
