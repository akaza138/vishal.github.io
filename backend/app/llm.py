"""Streams a reply from Ollama or an OpenAI-compatible API (Mistral, for example)."""
import json
import time
from collections.abc import AsyncIterator

import httpx

from .config import Settings


class ModelUnavailable(Exception):
    """The language model could not be reached or refused the request."""


class LLM:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self.s = settings
        key = settings.llm_api_key.get_secret_value()
        self.http = httpx.AsyncClient(
            base_url=settings.llm_base_url.rstrip("/") + "/",
            headers={"Authorization": f"Bearer {key}"} if key else {},
            timeout=httpx.Timeout(settings.llm_timeout, connect=10),
            transport=transport,
        )
        self._checked = (0.0, False)

    async def available(self) -> bool:
        """Whether the model server answers. Remembered briefly so health checks stay cheap."""
        at, ok = self._checked
        if time.monotonic() - at < (60 if ok else 10) and at:
            return ok
        try:
            path = "api/tags" if self.s.llm_provider == "ollama" else "models"
            ok = (await self.http.get(path, timeout=8)).is_success
        except httpx.HTTPError:
            ok = False
        self._checked = (time.monotonic(), ok)
        return ok

    async def stream(self, messages: list[dict]) -> AsyncIterator[str]:
        ollama = self.s.llm_provider == "ollama"
        body: dict = {"model": self.s.llm_model, "messages": messages, "stream": True}
        if ollama:
            body["options"] = {"temperature": 0.2, "num_predict": self.s.llm_max_tokens, "num_ctx": 8192}
        else:
            body |= {"temperature": 0.2, "max_tokens": self.s.llm_max_tokens}
        try:
            async with self.http.stream("POST", "api/chat" if ollama else "chat/completions", json=body) as r:
                if not r.is_success:
                    raise ModelUnavailable(f"model server answered {r.status_code}")
                async for line in r.aiter_lines():
                    if text := self._text(line, ollama):
                        yield text
        except httpx.HTTPError as e:
            self._checked = (0.0, False)
            raise ModelUnavailable(type(e).__name__) from e

    @staticmethod
    def _text(line: str, ollama: bool) -> str:
        if not ollama:
            line = line.removeprefix("data:").strip()
        if not line or line == "[DONE]" or line.startswith(":"):
            return ""
        try:
            data = json.loads(line)
        except ValueError:
            return ""
        if data.get("error"):
            raise ModelUnavailable("model server reported an error")
        if ollama:
            return data.get("message", {}).get("content", "")
        choices = data.get("choices") or [{}]
        return choices[0].get("delta", {}).get("content") or ""
