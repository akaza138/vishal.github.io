---
source: ELLIE experience notes
profile: software
project: ELLIE
section: experience
---
## ELLIE: freelance backend work
Vishal worked as a freelance software engineer on ELLIE, a textile accounting platform, from February to April 2026. This is professional experience. He built the REST API backend with Python, FastAPI, PostgreSQL and SQLAlchemy, covering GST billing, payments and ledgers. Access is protected with JWT authentication and role-based access control (RBAC), and Pydantic validates the payloads.

## ELLIE: the tenant-isolation bug
ELLIE serves several client companies (tenants) from one system. Vishal found and fixed a tenant-isolation bug in the assistant's data-retrieval path. After the fix, each client sees only its own records. The cause of the bug and the details of the fix are not described.

## ELLIE: testing
Vishal wrote 50+ automated Pytest tests across the database layer, security endpoints and billing workflows. GitHub Actions runs the tests automatically.

## ELLIE: deployment and monitoring
Vishal containerised ELLIE's services with Docker Compose and automated deployment with GitHub Actions. For monitoring he added Prometheus metrics and structured JSON logging. ELLIE's code is not public.
