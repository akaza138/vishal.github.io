# How Ask Me works

```
Resume PDFs --app.extract--> knowledge/resumes/*.md --+
                                                      +--> chunks --> embeddings --> ChromaDB
Project notes --------------> knowledge/docs/*.md ----+

Question --> router --> retrieval --> prompt --> language model --> grounding check --> visitor
             profile,   filter by                Ollama or          sentence by
             project,   profile, rank            Mistral API        sentence
             section
```

## Knowledge

`knowledge/resumes/` holds the text of the two resumes, made by `app/extract.py`: characters normalised, wrapped
lines rejoined, phone numbers removed. The PDFs are not in the repository because it is public.
`knowledge/docs/` holds project notes, checked against the resumes, the public Emmi and SYNC repositories and
the portfolio's case studies. Where those sources disagreed on a figure, the figure was left out.

`app/chunking.py` splits by meaning: one resume section, job or project per chunk, one `##` heading per note, and
never through the middle of a bullet. Every chunk carries `profile_type`, `section`, `project_name`,
`source_document`, `source_version` (a hash of the source), `chunk_id` (a hash of the content), `title` and `url`.
Text that appears in both resumes is stored once, marked `shared`, and names both.

`app/index.py` builds each index in a new ChromaDB collection and switches to it only when it is complete. A failed
build leaves the old one serving, and unchanged knowledge is not rebuilt.

## Two profiles

Every chunk is `aiml`, `software` or `shared`. `app/router.py` scores the question's words to choose a profile.
A profile question searches only that profile plus shared facts, so the two resumes' different accounts of the same
project never mix. An ambiguous question searches everything, with each passage labelled by profile.
The router is plain rules: free, instant, testable, and the same every time.

## Retrieval

`app/retrieve.py` ranks by embedding similarity (all-MiniLM-L6-v2) plus smaller weights for shared words, the
project named and the section asked about. Near-duplicates are skipped. If nothing is relevant enough, the visitor
gets the "I don't have verified information" reply and the model is never called. Anything about Orchestrator always
brings along the passage that separates finished work from planned work.

## Grounding

The prompt sets the rules, but a prompt is only a request. `app/grounding.py` enforces what code can check. The
stream is held one sentence at a time, and a sentence is dropped if it contains a number, technology or link that the
retrieved passages do not. Phone numbers are always removed. If nothing is left, the visitor gets the standard
"no verified information" reply.

What this cannot catch is a wrong claim made in ordinary words, such as an invented reason for a decision. The prompt,
the low temperature and the evaluation set are the defence there.

## Safety

- Clear prompt-injection and secret-fishing attempts are declined before retrieval. Those that slip through meet a
  model that holds no secrets: keys are never in the prompt.
- Conversation history comes from the browser, so it is used for flow only. The grounding check ignores it.
- Limits: per visitor per minute and per day, and a daily total that caps model spend. Bodies are capped at 64 KB and
  questions at 500 characters.
- CORS admits only the portfolio. API docs pages are off. Logs record the profile, timing and outcome, never the question.
- The chat window builds answers from text nodes, so an answer cannot inject markup or script links.

## Choices

- **No PostgreSQL.** The site had no database, and nothing here needs one. Conversations live in the visitor's tab
  (`sessionStorage`), so the server stores nothing about visitors.
- **Rate limits in memory.** One process serves the site. More than one would need a shared store such as Redis.
- **ONNX embeddings, not PyTorch.** The whole API uses about 250 MB, so it fits a 512 MB server.
