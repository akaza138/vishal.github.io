"""Settings, read from environment variables (or backend/.env locally). See .env.example."""
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="ASKME_", env_file=BACKEND / ".env", extra="ignore")

    # Language model. "ollama" talks to a local or remote Ollama server;
    # "openai" to any OpenAI-compatible API, such as Mistral's own (https://api.mistral.ai/v1).
    llm_provider: Literal["ollama", "openai"] = "ollama"
    llm_base_url: str = "http://localhost:11434"
    llm_model: str = "mistral"
    llm_api_key: SecretStr = SecretStr("")
    llm_timeout: float = 60
    llm_max_tokens: int = 500
    llm_concurrency: int = 3

    knowledge_dir: Path = BACKEND / "knowledge"
    data_dir: Path = BACKEND / "data"  # vector index and embedding model; safe to delete

    # Comma-separated origins allowed to call the API from a browser.
    cors_origins: str = "https://akaza138.github.io"
    # Empty: the reindex endpoint is switched off.
    admin_token: SecretStr = SecretStr("")

    # Header holding the visitor's real IP. Set it only behind a proxy that always overwrites it.
    client_ip_header: str = ""
    rate_per_minute: int = 10  # per visitor
    rate_per_day: int = 100  # per visitor
    global_per_day: int = 1500  # everyone together: the ceiling on model spend

    min_relevance: float = 0.24
    top_k: int = 6
    log_level: str = "INFO"

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
