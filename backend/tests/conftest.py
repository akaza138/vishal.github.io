import json

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.config import Settings
from app.index import Index
from app.llm import LLM
from app.main import create_app

REAL = Settings(_env_file=None)


@pytest.fixture(scope="session")
def index(tmp_path_factory):
    """The real knowledge base and embedding model, in a throwaway folder."""
    data = tmp_path_factory.mktemp("data")
    (data / "model").symlink_to(REAL.data_dir / "model")
    ix = Index(REAL.model_copy(update={"data_dir": data}))
    ix.build()
    return ix


class FakeModel:
    """Stands in for the language model's HTTP API, so tests cover our side of the wire."""

    def __init__(self):
        self.reply = "Vishal built Emmi with PyTorch."
        self.status = 200
        self.requests: list[dict] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(self.status, json={})
        self.requests.append(json.loads(request.content))
        words = self.reply.split(" ")
        chunks = [w if i == 0 else " " + w for i, w in enumerate(words)]
        lines = [json.dumps({"message": {"content": c}}) for c in chunks] + [json.dumps({"message": {"content": ""}, "done": True})]
        return httpx.Response(self.status, text="\n".join(lines))


@pytest.fixture
def model():
    return FakeModel()


@pytest.fixture
def make_client(index, model):
    clients = []

    def make(**overrides):
        settings = REAL.model_copy(update={"llm_provider": "ollama", "cors_origins": "https://akaza138.github.io", **overrides})
        client = TestClient(create_app(settings, index, LLM(settings, httpx.MockTransport(model))))
        client.__enter__()
        clients.append(client)
        return client

    yield make
    for c in clients:
        c.__exit__(None, None, None)


@pytest.fixture
def client(make_client):
    return make_client(admin_token=SecretStr("right-token"))
