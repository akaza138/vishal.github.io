"""The Ask Me API."""
import asyncio
import json
import logging
import secrets
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .chat import Chat
from .config import Settings, get_settings
from .index import Index
from .limits import Limiter
from .llm import LLM, ModelUnavailable

log = logging.getLogger("askme")
MAX_BODY = 64 * 1024
MODEL_DOWN = "The language model isn't answering right now. Please try again in a moment."

SUGGESTIONS = [
    "Tell me about Vishal.",
    "Explain his EMMI project.",
    "What AI/ML technologies does he use?",
    "What backend experience does he have?",
    "Tell me about his freelance experience.",
    "What is he currently building?",
]


class Turn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(max_length=500)
    history: list[Turn] = Field(default=[], max_length=20)

    @field_validator("message")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("The message is empty.")
        return v.strip()


class Source(BaseModel):
    title: str
    document: str
    profile: str
    url: str


class ChatResponse(BaseModel):
    answer: str
    profile: str
    sources: list[Source]
    grounded: bool


def create_app(settings: Settings | None = None, index: Index | None = None, llm: LLM | None = None) -> FastAPI:
    settings = settings or get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.index = index or await asyncio.to_thread(Index, settings)
        try:
            await asyncio.to_thread(app.state.index.build)
        except Exception:
            log.exception("could not refresh the index; keeping the previous one")
        app.state.llm = llm or LLM(settings)
        app.state.chat = Chat(settings, app.state.index, app.state.llm)
        yield
        await app.state.llm.http.aclose()

    app = FastAPI(title="Ask Me", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(
        CORSMiddleware, allow_origins=settings.origins, allow_methods=["GET", "POST"], allow_headers=["Content-Type"], max_age=86400
    )
    limiter = Limiter(settings)

    @app.middleware("http")
    async def limit_body(request: Request, call_next):
        length = request.headers.get("content-length", "")
        if request.method == "POST" and ("transfer-encoding" in request.headers or (length and int(length) > MAX_BODY)):
            return JSONResponse({"detail": "The request is too large."}, 413)
        return await call_next(request)

    @app.exception_handler(Exception)
    async def unexpected(request: Request, error: Exception):
        log.error("unhandled error on %s", request.url.path, exc_info=error)
        return JSONResponse({"detail": "Something went wrong."}, 500)

    def ready() -> Chat:
        if not app.state.index.count:
            raise HTTPException(503, "Ask Me is still getting ready. Please try again in a moment.")
        return app.state.chat

    @app.post("/api/chat", response_model=ChatResponse, dependencies=[Depends(limiter.check)])
    async def chat(body: ChatRequest):
        profile, final = "shared", {}
        try:
            async for event, data in ready().answer(body.message, [t.model_dump() for t in body.history]):
                if event == "meta":
                    profile = data["profile"]
                elif event == "done":
                    final = data
        except ModelUnavailable as e:
            log.warning("model unavailable: %s", e)
            raise HTTPException(503, MODEL_DOWN)
        return {"profile": profile, **final}

    @app.post("/api/chat/stream", dependencies=[Depends(limiter.check)])
    async def chat_stream(body: ChatRequest):
        service = ready()

        async def events():
            def sse(event: str, data: dict) -> str:
                return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

            try:
                async for event, data in service.answer(body.message, [t.model_dump() for t in body.history]):
                    yield sse(event, data)
            except ModelUnavailable as e:
                log.warning("model unavailable: %s", e)
                yield sse("error", {"message": MODEL_DOWN})
            except Exception:
                log.exception("stream failed")
                yield sse("error", {"message": "Something went wrong. Please try again."})

        return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @app.get("/api/suggestions")
    async def suggestions():
        return {"suggestions": SUGGESTIONS}

    @app.get("/api/health")
    async def health():
        # Always 200 while the process runs, so the host does not restart it when only the model is down.
        model, index_ready = await app.state.llm.available(), app.state.index.count > 0
        return {"status": "ok" if model and index_ready else "degraded", "index": index_ready, "model": model, "model_error": app.state.llm.last_error}

    @app.post("/api/knowledge/reindex")
    async def reindex(authorization: str = Header(default=""), force: bool = False):
        token = settings.admin_token.get_secret_value()
        if not token:
            raise HTTPException(404, "Not Found")
        if not secrets.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
            raise HTTPException(401, "Not authorised.", {"WWW-Authenticate": "Bearer"})
        try:
            return await asyncio.to_thread(app.state.index.build, force)
        except RuntimeError as e:
            raise HTTPException(409, str(e))

    return app


def __getattr__(name: str):
    """`uvicorn app.main:app` builds the app on first use; importing create_app for tests does not."""
    if name == "app":
        globals()["app"] = create_app()
        return globals()["app"]
    raise AttributeError(name)
