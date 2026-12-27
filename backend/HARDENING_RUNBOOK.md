# ANVIL Exam Mode — Production Hardening Runbook

## 1. Environment Configuration
1. Copy `backend/.env.example` to `backend/.env` (never commit `.env`).
2. For production (`ENVIRONMENT=production`):
   - `DEBUG=false`
   - `AUTH_SECRET_KEY` >= 32 cryptographically random characters
   - `AUTH_COOKIE_SECURE=true`
   - `AUTH_DEV_ALLOW_HEADER_BYPASS=false`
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
- With `alembic` installed: `alembic upgrade head`
- Or via transactional SQLAlchemy runner:
  ```powershell
  .\venv\Scripts\python.exe -c "from app.db.migrations import run_idempotent_migrations; from app.db.database import engine; print(run_idempotent_migrations(engine))"
  ```

## 4. Verification & Load Testing
- **Full pytest suite:** `.\venv\Scripts\python.exe -m pytest -v`
- **Synthetic concurrency & load test:** `.\venv\Scripts\python.exe scripts\load_test.py`

## 5. Security Limitations to Document Before Public Launch
- Malware/ClamAV scanning is not bundled; uploaded PDFs are checked for extension, MIME, `%PDF-` signature, size, encryption, page count, and extracted character limits under private UUID storage keys.
- Production object storage requires wiring an S3/R2/GCS adapter in `file_storage.py` (do not run `STORAGE_BACKEND=local` across multi-instance stateless containers).
