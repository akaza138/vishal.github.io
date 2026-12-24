---
source: Orchestrator project notes
profile: shared
project: Orchestrator
section: academic_project
---
## Orchestrator: what it is
Orchestrator is an offline AI agent workbench: a desktop app where several AI agents work together on the user's own computer. It is Vishal's final-year project and has been in progress since December 2026. It is a desktop app, not a web app. The stack is Python, FastAPI, Ollama, SQLite, Git and Tauri. No public repository or demo is listed yet.

## Orchestrator: done, being built and planned
Status as of December 2026. 
- Implemented and finished: nothing is listed yet.
- Specified (a written design, not a finished feature): a protocol that ties human approval to an exact agent version, meaning its prompt, tools, model and permissions, and checks each tool call against it at runtime.
- Being built now: the desktop app, interface first, covering chat, documents, agents and an audit log. It is being built for multi-agent work, which is not finished: a planner splits a request into steps, delegates them to document and file agents and replans on failure, and a separate verifier checks the results.
- Planned, at the design stage only: a flow where each new agent gets its own Git branch and is merged only when the user approves; local document retrieval (RAG); an evaluation, which is a comparison with two baselines for prompt injection, permission escalation and tampering with approved agents.
