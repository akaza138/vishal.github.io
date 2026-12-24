---
source: Orchestrator project notes
profile: shared
project: Orchestrator
section: academic_project
---
## Orchestrator: what it is
Orchestrator is an offline AI agent workbench: a desktop app where several AI agents work together on the user's own computer. It is Vishal's final-year project and has been in progress since December 2026. The stack is Python, FastAPI, Ollama, SQLite, Git and Tauri. No public repository or demo is listed yet.

## Orchestrator: done, being built and planned
Status as of December 2026. 
- Implemented and finished: nothing is listed yet.
- Specified (a written design, not a finished feature): a protocol that ties human approval to an exact agent version, meaning its prompt, tools, model and permissions, and checks each tool call against it at runtime.
- Being built now: the desktop app, interface first, covering chat, documents, agents and an audit log.
- Being designed or planned: multi-agent orchestration, where a planner splits a request into steps, delegates them to document and file agents and replans on failure; a separate verifier that checks results; building each new agent on its own Git branch and merging only when the user approves; local document retrieval (RAG).
- Planned evaluation: a comparison with two baselines for prompt injection, permission escalation and tampering with approved agents.
