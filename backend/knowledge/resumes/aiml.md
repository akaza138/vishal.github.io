---
source: AI/ML resume
profile: aiml
version: 6d39e7ada03e
---
VISHAL R
Coimbatore, India | vishal632005@gmail.com
akaza138.github.io/vishal.github.io | linkedin.com/in/vishal-r-a2795a2a2 | github.com/akaza138

## SUMMARY
Final-year Computer Science student (2027) who builds AI applications end to end: neural networks in NumPy and PyTorch, LLM features, and the tested Python backends that serve them. Deployed a live handwriting recognition app and built an LLM assistant for accounting data. Looking for an AI/ML internship or graduate role.

## EDUCATION
Hindusthan Institute of Technology, Coimbatore Expected Graduation: 2027
B.E. in Computer Science and Engineering | CGPA: 7.93/10.0
Coursework: Artificial Intelligence, Linear Algebra & Calculus, Data Structures & Algorithms, Database Management Systems, Object-Oriented Design, Operating Systems.

## TECHNICAL SKILLS
- Languages: Python, SQL, TypeScript, JavaScript, Java
- ML & Deep Learning: PyTorch, NumPy, Pandas, SciPy, CNNs, CRNN (BiLSTM + CTC loss), ONNX Runtime
- Generative AI & LLMs: Claude API, Ollama (Mistral), Prompt Engineering, Structured Outputs, AI Agents
- Backend & Databases: FastAPI, REST APIs, Pydantic, SQLAlchemy ORM, PostgreSQL, SQLite
- MLOps & Testing: Git, Docker, Docker Compose, AWS (EC2, S3), GitHub Actions (CI/CD), Pytest

## EXPERIENCE
Freelance Software Engineer | ELLIE, a textile accounting platform Feb 2026 – Apr 2026
- Built an LLM assistant that turns plain-English accounting questions into structured JSON queries, runs them through SQLAlchemy and answers from the results, using Mistral on Ollama.
- Found and fixed a tenant-isolation bug in the assistant's data retrieval, so each client sees only its own records.
- Built the FastAPI and PostgreSQL backend behind it, with role-based access control, JWT and Pydantic validation.
- Wrote 50+ Pytest tests and set up Docker Compose, GitHub Actions deployment and Prometheus metrics.

## PROJECTS
Emmi: Live Handwriting Recognition | emmi-77s1.onrender.com | github.com/akaza138/emmi Dec 2026
Python, PyTorch, NumPy, ONNX Runtime, FastAPI, JavaScript
- Wrote a 784–192–60 neural network from scratch in NumPy (backpropagation, Adam, cosine learning-rate decay) on 31,200 synthetic glyphs, reaching 98.2% validation accuracy on generated glyphs. It runs live in the browser.
- Trained a character CNN in PyTorch on EMNIST Balanced (47 classes) and a CNN + BiLSTM notes reader with CTC loss on about 38,000 IAM word images, reaching a 9.7% character error rate on IAM validation.
- Built a photo pipeline that evens out lighting, strips ruled lines, straightens tilt and splits pages into words.
- Exported the models to ONNX and served them through FastAPI within a 512 MB free tier, tested in CI.
Orchestrator: Offline AI Agent Workbench | Final-year project, in progress Dec 2026 – Present
Python, FastAPI, Ollama, SQLite, Git, Tauri
- Building an offline desktop app, interface first, where a planner splits a request into steps, delegates them to document and file agents, replans on failure, and a separate verifier checks the results.
- Specified a protocol that ties human approval to an exact agent version (prompt, tools, model, permissions) and checks every tool call against it at runtime.
- Designing local document retrieval (RAG), and an evaluation against two baselines for prompt injection, permission escalation and tampering with approved agents.
SYNC AI: Speech-to-Sign-Gloss Prototype | github.com/akaza138/SYNC May 2026 – Jun 2026
Next.js, TypeScript, React Three Fiber, Claude API
- Prompted the Claude API to turn live English speech into sign-language gloss tokens returned as JSON, with a fallback parser and input encoding against prompt injection.
- Played the tokens on a 3D browser avatar, using placeholder animations for now.

## ACHIEVEMENTS
- Solved 235+ LeetCode problems across easy, medium and hard levels.
- Won two project expo awards, including 2nd place for an IoT smart irrigation system.
