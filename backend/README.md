# Anvil Backend API

Robust, high-performance, and beginner-readable backend powering the **Anvil Chrome Extension**. Built with **Python 3.13, FastAPI, PostgreSQL, SQLAlchemy, and Pydantic**.

---

## 🌟 Architecture & Features

- **FastAPI Core**: Async REST API with automatic OpenAPI Swagger documentation (`/docs`) and schema validation.
- **Three Mode Isolation**:
  - **Reading Mode**: Notes, Annotations/Highlights, Text-to-Speech tracking, Article summarization, and dictionary definitions.
  - **Exam Mode**: Previous Year Questions (PYQs), Formula Repository with symbol definitions, and Revision Notes.
  - **Interview Mode**: Practice tracks (DSA, System Design, Core Tech, Behavioral), Interactive Mock Sessions, Scoring, and Resume Analysis.
- **Unified Subsystems**:
  - **SuperMemo SM-2 Spaced Repetition**: Flashcards review queue and interval calculation.
  - **Bookmarks**: Mode-differentiated unified bookmarks.
  - **Study Analytics**: Real duration tracking, active streaks, and mastery stats.
- **Security & Auth**:
  - Argon2id password hashing (older bcrypt hashes are upgraded at the next login).
  - 15-minute JWT access tokens and rotating, single-use refresh tokens with reuse detection.
  - One ANVIL ID for the website and the extension, connected with Authorization Code + PKCE.
  - Optional auth support so extension users can operate in guest mode or synced account mode.
- **AI Exam Studio** (`/api/studio`): subjects, PDF resources, mock exams, timed attempts, handwritten answer
  sheets, AI evaluation with review, and analytics. It uses the same ANVIL ID; a personal workspace is created
  the first time someone opens it.
- **Reliability**: rate limits, AI quotas, idempotent requests, background jobs, `/health/live`, `/health/ready`
  and `/metrics`. See `HARDENING_RUNBOOK.md`.
- **AI Abstraction**: Clean provider interface (`gemini` / `openai`). When an external API key is unconfigured, endpoints return a clean HTTP 503 rather than fake/mock data.
- **Zero Mock Data Policy**: Empty database states return empty arrays (`[]`), adhering strictly to real persistent application state.

---

## 🚀 Quick Start

### 1. Create and Activate Virtual Environment

```powershell
# From the backend/ directory
python -m venv .venv

# Activate on Windows PowerShell
.\.venv\Scripts\Activate.ps1
```

### 2. Install Dependencies

```powershell
pip install -r requirements.txt
```

If the project is inside OneDrive, create the virtual environment outside it. OneDrive can offload
package files, which then fail to load with `OSError: [Errno 22]`.

### 3. Configure Environment Variables

Copy `.env.example` to `.env`:

```powershell
cp .env.example .env
```

Set at least `DATABASE_URL` and `SECRET_KEY`. Every setting is described in `.env.example`.

### 4. PostgreSQL Database Setup

Create the database in PostgreSQL if it doesn't already exist:

```sql
CREATE DATABASE anvil_db;
```

Then apply the migrations, now and after every update that adds one:

```powershell
python -m alembic upgrade head
```

The server never changes an existing database itself; it only sets up an empty local SQLite file. If the schema is behind the code, it logs an error at
startup and `/health/ready` returns 503. Validate migrations on a Neon branch before production by pointing
`DIRECT_DATABASE_URL` at that branch.

### 5. Run the Server

```powershell
uvicorn app.main:app --reload --port 8000
```

The server starts at `http://localhost:8000`.

---

## 📖 API Documentation & Swagger

Once the server is running, visit:

- **Swagger UI**: [http://localhost:8000/docs](http://localhost:8000/docs)
- **ReDoc**: [http://localhost:8000/redoc](http://localhost:8000/redoc)
- **OpenAPI Schema**: [http://localhost:8000/openapi.json](http://localhost:8000/openapi.json)
- **Health Check**: [http://localhost:8000/health](http://localhost:8000/health)

---

## 🧪 Testing

Run the automated pytest suite:

```powershell
python -m pytest -v
```

By default this uses a temporary SQLite database. Set `TEST_DATABASE_URL` to an empty **local** PostgreSQL
database to include the PostgreSQL-only migration and concurrency tests. Never point it at Neon production.

The test suite validates:
- Health and status endpoints
- User registration, login, and JWT protected routes
- Full CRUD for bookmarks, notes, annotations, and flashcards
- SM-2 spaced repetition interval computation
- Mode isolation (ensuring exam resources never mix with interview resources)
- AI Exam Studio, quotas, idempotency, jobs and rate limits (`tests/studio`)
- Clean HTTP 503 handling when AI keys are unconfigured (Zero mock data)

---

## Deploying to Vercel

`vercel.json` in the repository root deploys the website and this backend as one project on one address
(`/api/*` goes to the backend), so the session cookies stay first-party.

1. Run the migrations on a Neon branch first, then on production: `python -m alembic upgrade head`.
2. In the Vercel project set **Root Directory** to the repository root and **Framework Preset** to *Services*.
3. Connect a Redis database (Storage > Upstash for Redis). It must add `REDIS_URL`.
4. Add these environment variables:

| Name | Value |
| --- | --- |
| `ENVIRONMENT` / `DEBUG` | `production` / `False` |
| `DATABASE_URL` | Neon's pooled connection string |
| `SECRET_KEY` | At least 32 random characters, different from development |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | From the Cloudinary dashboard |
| `FRONTEND_URL`, `CORS_ORIGINS` | The website's address |
| `EXTENSION_IDS` | The ID of the extension that may sign in |
| `AI_API_KEY`, `AI_PROVIDER`, `AI_MODEL` | The AI provider |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM` | For verification and password reset emails. Gmail: `smtp.gmail.com`, `587`, the address, an app password, `ANVIL <address>` |
| `VITE_API_BASE_URL` | `/` |
| `VITE_ANVIL_EXTENSION_ID` | Same as `EXTENSION_IDS` |

5. Deploy, then open `/health/ready`: every check must be `ok`, storage `cloudinary` and email `configured`.
6. Build the extension (`npm run build` in `frontend/`); it uses the live site.

---

## 🔌 Connecting to the Anvil Chrome Extension

1. Start this server on `http://127.0.0.1:8000`, and the website with `npm run dev` in `anvil-website/`
   (`http://localhost:3000`).
2. Build the extension with `VITE_API_BASE_URL=http://127.0.0.1:8000` in `frontend/` (`npm run build`) and load `frontend/dist` in `chrome://extensions`.
3. Open the side panel and choose **Sign In**. The website opens, and the extension connects when you log in.

A built extension uses the live site unless `VITE_API_BASE_URL` or **Settings > Backend API URL** says otherwise.
