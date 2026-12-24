"""Streams a reply from Ollama or an OpenAI-compatible API (Mistral, for example)."""
import json
import logging
import time
from collections.abc import AsyncIterator

import httpx

from .config import Settings


log = logging.getLogger("askme.llm")


class ModelUnavailable(Exception):
    """The language model could not be reached or refused the request."""


class LLM:
    GOOD_FOR = 900  # seconds a good check, or a good answer, is trusted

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
        self.last_error: int | str | None = None  # HTTP status or error type of the last failed answer

    async def available(self) -> bool:
        """Whether the model answers. Remembered, so that health checks stay cheap."""
        at, ok = self._checked
        if at and time.monotonic() - at < (self.GOOD_FOR if ok else 60):
            return ok
        if self.s.llm_provider == "ollama" and not self.last_error:
            try:
                ok = (await self.http.get("api/tags", timeout=8)).is_success
            except httpx.HTTPError:
                ok = False
        else:
            # A hosted key can look valid and still be refused an answer (no plan, no credit, limit reached),
            # so only a real answer counts: ask for one word.
            try:
                async for _ in self.stream([{"role": "user", "content": "Say OK."}], max_tokens=1):
                    pass
                ok = True
            except ModelUnavailable as e:
                log.warning("model check failed: %s", e)
                ok = False
        self._checked = (time.monotonic(), ok)
        return ok

    async def stream(self, messages: list[dict], max_tokens: int = 0) -> AsyncIterator[str]:
        ollama = self.s.llm_provider == "ollama"
        limit = max_tokens or self.s.llm_max_tokens
        body: dict = {"model": self.s.llm_model, "messages": messages, "stream": True}
        if ollama:
            body["options"] = {"temperature": 0.2, "num_predict": limit, "num_ctx": 8192}
        else:
            body |= {"temperature": 0.2, "max_tokens": limit}
        try:
            async with self.http.stream("POST", "api/chat" if ollama else "chat/completions", json=body) as r:
                if not r.is_success:
                    self._fail(r.status_code)
                    detail = (await r.aread())[:300].decode(errors="replace")
                    raise ModelUnavailable(f"model server answered {r.status_code}: {detail}")
                self.last_error = None
                self._checked = (time.monotonic(), True)
                async for line in r.aiter_lines():
                    if text := self._text(line, ollama):
                        yield text
        except httpx.HTTPError as e:
            self._fail(type(e).__name__)
            raise ModelUnavailable(type(e).__name__) from e

    def _fail(self, error: int | str) -> None:
        self.last_error, self._checked = error, (time.monotonic(), False)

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
        content = (choices[0].get("delta") or {}).get("content")
        if content is None:
            return ""
        # Cloudflare sends a token such as "2" as the JSON number 2.
        return content if isinstance(content, str) else json.dumps(content)
