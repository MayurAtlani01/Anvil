# ANVIL Exam Mode — Production Hardening Runbook

## 1. Environment Configuration
1. Copy `backend/.env.example` to `backend/.env` (never commit `.env`).
2. For production (`ENVIRONMENT=production`):
   - `DEBUG=false`
   - `SECRET_KEY` >= 32 cryptographically random characters
   - `FRONTEND_URL`, `EXTENSION_IDS` and SMTP settings for ANVIL ID (see `README.md`)
   - `RATE_LIMIT_BACKEND=redis` and valid `REDIS_URL`
   - `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST.neon.tech/anvil_db?sslmode=require`
   - Explicit `CORS_ORIGINS` (wildcards are rejected at startup)

## 2. Starting Local Services
- **Optional Redis (required for distributed rate limiting & Redis job queue):**
  ```powershell
  docker compose up -d redis
  ```
- **Backend API:**
  ```powershell
  Set-Location backend
  .\venv\Scripts\uvicorn app.main:app --reload
  ```
- **Background Worker (when Redis is configured):**
  ```powershell
  Set-Location backend
  .\venv\Scripts\python.exe -m app.workers.studio_worker
  ```

## 3. Database Migrations
- `alembic upgrade head` (from `backend/`). This is the only way the schema changes; the server never migrates a
  database by itself.
- Try it on a Neon staging branch first. Revision `0003_studio_on_anvil_id` adds the Studio tables to the ANVIL ID
  schema. It deletes nothing, and stops if it finds accounts from the old separate Studio login.
- A local database made with the former revisions `001`-`004` has a different history: start with a new one.

## 4. Verification & Load Testing
- **Full pytest suite:** `.\venv\Scripts\python.exe -m pytest -v`
- **Synthetic concurrency & load test:** `.\venv\Scripts\python.exe scripts\load_test.py`

## 5. Security Limitations to Document Before Public Launch
- Malware/ClamAV scanning is not bundled; uploaded PDFs are checked for extension, MIME, `%PDF-` signature, size, encryption, page count, and extracted character limits under private UUID storage keys.
- Production object storage requires wiring an S3/R2/GCS adapter in `file_storage.py` (do not run `STORAGE_BACKEND=local` across multi-instance stateless containers).
