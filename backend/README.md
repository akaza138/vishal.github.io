# Ask Me

The chatbot on [Vishal's portfolio](https://akaza138.github.io/vishal.github.io/). It answers questions
from his two resumes and project notes: it retrieves the relevant passages, has a language model write the
answer, and checks that answer against the passages before anyone sees it.

- `backend/` is the API: Python, FastAPI, ChromaDB, and Ollama or a hosted Mistral model.
- `ask-me.js` and `ask-me.css` in the repository root are the chat window. No build step.
- [ARCHITECTURE.md](ARCHITECTURE.md) explains how it works and why.

## Run it locally

You need Python 3.12 and [Ollama](https://ollama.com).

```bash
ollama pull mistral
cd backend
python -m venv .venv && source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env
uvicorn app.main:app --port 8000
```

The first start downloads the embedding model (about 80 MB) and builds the index. In a second terminal, from
the repository root:

```bash
python -m http.server 8080
```

Open http://localhost:8080. On localhost the chat window uses `http://localhost:8000` by itself. On a laptop
without a GPU, `mistral` can take a minute or more per answer. `ministral-3:3b` is several times faster: pull
it and set `ASKME_LLM_MODEL=ministral-3:3b`.

## Deploy

GitHub Pages keeps serving the site. The API needs its own host; `render.yaml` sets it up on Render's free plan.

1. **Get a model token.** On Cloudflare's [Workers AI page](https://dash.cloudflare.com/?to=/:account/ai/workers-ai),
   choose *Use REST API*, create a Workers AI API token, and copy it and the account ID. No card is needed.
   A 512 MB free server cannot run Mistral itself, so the service calls Mistral Small there. The free allowance
   covers about 130 questions a day; `ASKME_GLOBAL_PER_DAY` stops at 120, and it never turns into a bill.
2. **Create the service.** On Render: *New > Blueprint*, pick this repository, and fill in
   `ASKME_LLM_BASE_URL` (`https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1`) and
   `ASKME_LLM_API_KEY` (the token). The rest is filled in.
3. **Check it.** `https://<your-service>.onrender.com/api/health` should show
   `{"status":"ok","index":true,"model":true,"model_error":null}`. `"model":false` means the model
   refused: `model_error` shows its last HTTP status (401 or 403 token, 402 or 429 plan or daily limit, 404 or 410 account ID or model name).
4. **Switch the chat on.** Put the service's address in `API` at the top of `ask-me.js`, run
   `python backend/stamp.py`, and push. Until `API` is set, the live site shows no chat button.

The free server sleeps after 15 minutes without traffic and takes about a minute to wake. The chat window says
"Waking up" while that happens. A paid instance avoids the wait.

After the first deploy, check that the per-visitor limit sees real addresses: send 11 questions in a minute
from one device, then one from another network. If the second is refused as well, the host isn't sending
`cf-connecting-ip`; set `ASKME_CLIENT_IP_HEADER` to the header that it does send. The limit for all visitors
together works either way.

`Dockerfile` works on any container host. To run Mistral on your own server instead, set
`ASKME_LLM_PROVIDER=ollama` and point `ASKME_LLM_BASE_URL` at it. Allow at least 8 GB of memory.

## Update what it knows

- **New resume:** `python -m app.extract --aiml new.pdf` (or `--software new.pdf`), then review the text file it
  writes. PDFs are never committed, and phone numbers are removed from the text.
- **Project notes:** edit or add files in `knowledge/docs/`. Each `##` heading is one passage.
- Then run the tests and push. The host rebuilds the index on deploy.

To rebuild on a running server: `curl -X POST -H "Authorization: Bearer $ASKME_ADMIN_TOKEN" https://<your-service>/api/knowledge/reindex`.
It does nothing when the knowledge has not changed; add `?force=true` to rebuild anyway.

## Test

```bash
python -m pytest tests             # units, API and retrieval; no language model needed
python -m eval.run --retrieval     # routing and retrieval on the 45 evaluation questions
python -m eval.run                 # full answers from the configured model; writes eval/results.json
```

## API

| Endpoint | |
|---|---|
| `POST /api/chat` | `{"message": "...", "history": [{"role": "user", "content": "..."}]}` returns `answer`, `profile`, `sources`, `grounded` |
| `POST /api/chat/stream` | Same body. Server-sent events: `meta`, `token`..., then `done` or `error` |
| `GET /api/suggestions` | Starter questions |
| `GET /api/health` | `status` is `ok` or `degraded`, plus `index` and `model` |
| `POST /api/knowledge/reindex` | Needs `Authorization: Bearer <ASKME_ADMIN_TOKEN>`. Off when no token is set |

All settings are environment variables, listed in [.env.example](.env.example).
