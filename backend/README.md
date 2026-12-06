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
- **Security & Auth Status**:
  - The previous JWT/password authentication system has been removed pending a new authentication design.
  - User-scoped cloud persistence endpoints are temporarily disabled (returning HTTP `503`) so private data is never exposed without authentication, while extension users continue operating locally via `chrome.storage.local`.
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

### 3. Configure Environment Variables

Copy `.env.example` to `.env`:

```powershell
cp .env.example .env
```

Edit `.env` to configure your PostgreSQL connection string:

```ini
# PostgreSQL (Default)
DATABASE_URL=postgresql+psycopg://postgres:your_password@localhost:5432/anvil_db

# Or SQLite for quick local development
# DATABASE_URL=sqlite:///./anvil.db

# Allowed CORS Origins
CORS_ORIGINS=http://localhost:5173,http://localhost:3000,chrome-extension://*

# AI Provider (Optional: leave empty if not using external LLM)
AI_API_KEY=
AI_PROVIDER=gemini
AI_MODEL=gemini-1.5-flash
```

### 4. PostgreSQL Database Setup

Create the database in PostgreSQL if it doesn't already exist:

```sql
CREATE DATABASE anvil_db;
```

SQLAlchemy automatically creates all tables on server startup.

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
pytest -v
```

The test suite validates:
- Health and status endpoints
- Removal of obsolete auth routes and temporary `503` restriction on user-scoped cloud persistence endpoints
- Mode isolation and privacy boundaries for curated library endpoints (`exam` vs `interview`)
- Clean HTTP 503 handling when AI keys are unconfigured (Zero mock data)

---

## 🔌 Connecting to the Anvil Chrome Extension

1. Open the Anvil Side Panel in Chrome.
2. Click the **Settings** gear icon in the top header.
3. In **Backend API URL**, enter:
   ```
   http://localhost:8000
   ```
4. Click **Save Settings**.
5. Stateless AI endpoints and curated library endpoints are available immediately; local extension data continues persisting in `chrome.storage.local` while cloud sync awaits the new authentication system.
