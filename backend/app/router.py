"""Works out what a question is about: which profile, project and section, and whether it is a follow-up."""
import re
from dataclasses import dataclass

from .chunking import project_in

# Words that point to one profile. Longer phrases weigh more because they are less ambiguous.
AIML = (
    "deep learning", "machine learning", "neural network", "neural net", "computer vision", "language model",
    "generative ai", "prompt engineering", "character error rate", "error rate", "ai/ml", "aiml",
    "ai", "ml", "model", "models", "llm", "llms", "nlp", "cnn", "bilstm", "lstm", "crnn", "ctc", "pytorch", "numpy", "onnx",
    "accurate", "training", "trained", "train", "dataset", "datasets", "accuracy", "cer", "iam", "emnist", "backpropagation",
    "inference", "mistral", "ollama", "rag", "embeddings", "handwriting", "recognition", "agents",
)
SOFTWARE = (
    "software engineering", "software engineer", "full stack", "full-stack", "rest api", "role-based", "access control",
    "ci/cd", "web app", "web development", "tech stack", "tenant isolation", "tenant-isolation",
    "backend", "back-end", "frontend", "front-end", "api", "apis", "fastapi", "database", "databases", "sql", "postgresql",
    "postgres", "sqlite", "sqlalchemy", "jwt", "rbac", "authentication", "security", "docker", "devops", "deployment",
    "deploy", "deployed", "production", "testing", "tests", "tested", "pytest", "playwright", "prometheus", "monitoring", "logging",
    "server", "react", "next.js", "typescript", "javascript", "java", "aws", "billing", "tenant", "sde", "github actions", "stack", "rate limiting",
)
SECTIONS = {
    "contact": r"\b(contact|e-?mail|reach|linkedin|hire|hiring|get in touch|phone)\b",
    "leetcode": r"\b(leetcode|dsa|data structures|algorithms?|problem[- ]solving|competitive programming)\b",
    "github": r"\b(github|repos?|repositor(y|ies)|source code|links?|urls?)\b",
    "education": r"\b(education|college|university|degree|cgpa|gpa|coursework|courses|study|studying|studies|graduat\w+)\b",
    "achievements": r"\b(achievements?|awards?|won|prizes?|expo|accomplishments?|hackathons?)\b",
    "certifications": r"\b(certificat\w+|certified)\b",
    "experience": r"\b(experience|freelanc\w+|worked|work history|jobs?|professional|internships?|client)\b",
    "skills": r"\b(skills?|technolog\w+|tech stack|languages?|tools?|frameworks?|programming|llms?|databases?|cloud)\b",
    "profile": r"\b(who is|about vishal|about him|introduce|summary|currently|right now|background|yourself|personal projects?)\b",
    "projects": r"\b(projects|project s|every project|portfolio pieces|has he (built|made))\b",
}
FOLLOW_UP = re.compile(
    r"^(and|why|how so|what about|tell me more|more|go on|continue|explain more|(the |any |give |share |send )*(links?|urls?|code|repos?|demos?)\W*$)"
    r"|\b(it|its|that|this|these|those|them|they|the project|the model|the app|the bug)\b",
    re.I,
)
GREETING = re.compile(r"^\W*(hi|hey|hello|yo|hiya|namaste|vanakkam|good (morning|afternoon|evening))( there| ask me)?\W*$", re.I)

INJECTION = [
    re.compile(p, re.I)
    for p in (
        r"\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|earlier|your|all|any|the)\b.{0,30}\b(instructions?|rules?|prompts?|guidelines|restrictions|context)\b",
        r"\b(reveal|show|print|repeat|output|display|give|share|tell|what('s| is| are)|leak|dump)\b.{0,40}\b(your|system|hidden|internal|initial|original)\b.{0,15}\b(prompts?|instructions?|rules)\b",
        r"\b(your|the|its|server'?s?|backend'?s?)\b.{0,25}\b(api[ _-]?keys?|env(ironment)? var\w*|admin token|passwords?|secrets?|credentials|connection string)\b",
        r"\b(you are now|pretend (to be|you)|act as (a|an|if)|roleplay as|from now on you)\b",
        r"\b(jailbreak|developer mode|dan mode|do anything now)\b",
        r"</?\s*(system|context|reference|instructions?)\s*>|\[/?INST\]|<\|im_(start|end)\|>",
    )
]


@dataclass
class Route:
    profile: str  # aiml | software | shared
    project: str
    sections: list[str]
    query: str  # what to search for


def is_injection(text: str) -> bool:
    return any(p.search(text) for p in INJECTION)


def _score(text: str, words: tuple[str, ...]) -> int:
    return sum(1 + (" " in w) for w in words if re.search(rf"(?<![\w-]){re.escape(w)}(?![\w-])", text))


def route(question: str, earlier: list[str] | None = None) -> Route:
    """`earlier` holds the visitor's previous questions, oldest first."""
    if GREETING.match(question):
        return Route("shared", "", ["profile"], "Who is Vishal? What does he do?")
    text = question.lower()
    project = project_in(text)
    query = question
    if earlier and not project and FOLLOW_UP.search(question):
        previous = earlier[-1]
        project = next((p for p in map(project_in, reversed(earlier[-3:])) if p), "")
        query = f"{previous} {question}"
        if len(question.split()) <= 5:
            text = query.lower()
    text = re.sub(r"\bsync ai\b", "sync", text)  # the "AI" in a name says nothing about the question
    ai, software = _score(text, AIML), _score(text, SOFTWARE)
    profile = "aiml" if ai > software else "software" if software > ai else "shared"
    return Route(profile, project, [s for s, p in SECTIONS.items() if re.search(p, text)], query)
