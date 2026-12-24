---
source: Emmi project documentation
url: https://github.com/akaza138/emmi
profile: software
project: Emmi
section: software_project
---
## Emmi: architecture and deployment
Emmi is a deployed full-stack web app for handwriting recognition. The live demo is https://emmi-77s1.onrender.com and the code is at https://github.com/akaza138/emmi. The first load can take about a minute because the free server sleeps when idle.
- Backend: Python and FastAPI, serving the models with ONNX Runtime.
- Frontend: plain JavaScript and SVG, with a live view of the neural network as you draw.
- Storage: SQLite locally, with optional PostgreSQL when hosted.
- Hosting: Render's free tier with a 512 MB memory limit, redeployed automatically from GitHub.

## Emmi: API safety and testing
- Rate limits per IP address on costly routes such as uploads.
- An admin token protects the edit and delete endpoints.
- Pytest API tests and a Playwright browser test run in GitHub Actions on every push.
- If a model file is missing, the app falls back to its built-in network.
