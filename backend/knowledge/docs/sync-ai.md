---
source: SYNC AI project documentation
url: https://github.com/akaza138/SYNC
profile: shared
project: SYNC AI
---
## SYNC AI: what it is and what it is not
section: ai_ml_project
SYNC AI is a speech-to-sign-gloss prototype that Vishal built in May and June 2026. It turns spoken English into sign-language gloss tokens and plays them on a 3D avatar in the browser. Gloss is a written, word-by-word notation for signs. It is a prototype with placeholder animations. It is not a complete sign-language translation system.

## SYNC AI: how it works, step by step
section: software_project
- The browser captures live speech and turns it into text.
- A Next.js API route sends the text to the Claude API, which returns gloss tokens as JSON.
- The tokens go into a queue, and a 3D avatar built with React Three Fiber and Three.js plays them one after another.
The code is written in TypeScript and is at https://github.com/akaza138/SYNC.

## SYNC AI: reliability and security decisions
section: software_project
The API route limits input length, JSON-encodes the user's text so it cannot break out of the prompt, and has a fallback parser for output that is not valid JSON.

## SYNC AI: why an LLM instead of a trained model
section: ai_ml_project
Claude handles the step from English to gloss order, so the project needed no custom model training to get started.
