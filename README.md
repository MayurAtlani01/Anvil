<div align="center">

# ANVIL

### Your browser, turned into a study desk.

*A Chrome extension with Reading, Exam and Interview modes on every page, and an Exam Studio on the web, all with one account.*

![React](https://img.shields.io/badge/React-000000?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-000000?style=flat-square&logo=typescript&logoColor=3178C6)
![Manifest V3](https://img.shields.io/badge/Chrome-Manifest_V3-000000?style=flat-square&logo=googlechrome&logoColor=4285F4)
![FastAPI](https://img.shields.io/badge/FastAPI-000000?style=flat-square&logo=fastapi&logoColor=009688)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-000000?style=flat-square&logo=postgresql&logoColor=4169E1)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=FFFFFF)

**[Website](https://anvil-nine-taupe.vercel.app)** &nbsp;·&nbsp; **[Exam Studio](https://anvil-nine-taupe.vercel.app/studio)** &nbsp;·&nbsp; **[Privacy](https://anvil-nine-taupe.vercel.app/privacy)**

</div>

## Contents

- [What it does](#what-it-does)
- [How it fits together](#how-it-fits-together)
- [Run it on your computer](#run-it-on-your-computer)
- [Settings](#settings)
- [Tests](#tests)
- [Branches and going live](#branches-and-going-live)
- [Project structure](#project-structure)
- [Security and data](#security-and-data)
- [Known limits](#known-limits)
- [More documents](#more-documents)
- [Team](#team)

## What it does

**On any web page (the extension)**

| Mode | Features |
| --- | --- |
| **Reading** | Mark text, listen to it, look up a word, translate, page summary, notes, saved pages, flashcards with spaced repetition |
| **Exam** | Syllabus tracker, formula sheet (also reads formulas from photos and PDFs), question bank, repeated questions in past papers, revision notes, quizzes, study timer |
| **Interview** | Interview for the job on the open page, quick mock rounds, your own questions, resume check, past rounds |

There are three ways in: a small button on the edge of each page, the side panel, and the ANVIL icon in the toolbar.
The button can be moved, or hidden for one site or everywhere. Chrome allows no extension on its own pages, such as
Settings and the Web Store, so there is no button there.

**Interview for This Job** opens in its own tab. It reads the job from the page and, if you like, your resume. The
interviewer speaks, listens or lets you type, asks follow-up questions and can set a code task. You choose a friendly,
strict or silent interviewer, or a panel of three. The report says "hire" or "not yet", scores each skill, shows a
stronger answer for each question, and compares the result with your last attempt.

**On the website**

- **Exam Studio** (`/studio`): upload study material, find patterns in past papers, make a mock exam, answer it typed
  or on paper, and get it checked by AI against a marking scheme.
- **ANVIL ID**: one account for the website and the extension. Sign in with email, Google or GitHub. Email verification
  and password reset are included.

The extension also works without an account: study data then stays in the browser. Exam Studio, the job
interview, the resume check and AI feedback on interview answers need an ANVIL ID.

## How it fits together

```
 Web page ── content script ─┐
 Side panel, popup ──────────┼─► background worker ──┐
                             (holds the sign-in)     │  HTTPS
 Website and Exam Studio ────────────────────────────┤
                                                     ▼
                                             FastAPI backend
                                                     │
              ┌───────────────┬──────────────┬───────┴──────┬──────────────┐
          PostgreSQL        Redis        Cloudinary       Gemini         Gmail
          (Neon)        (rate limits)   (Studio PDFs)      (AI)         (emails)
```

| Part | Folder | Built with |
| --- | --- | --- |
| Extension | `frontend/` | React 18, TypeScript, Vite with CRXJS, Zustand, Tailwind CSS, Manifest V3 |
| Website and Exam Studio | `anvil-website/` | React 18, TypeScript, Vite, Tailwind CSS |
| Backend | `backend/` | Python 3.13, FastAPI, SQLAlchemy, Alembic, Pydantic |

- Only the background worker of the extension holds the sign-in and talks to the backend. Page scripts ask it.
- The website and the backend share one address in production: `/api/*` and `/health/*` go to the backend, everything
  else to the website (`vercel.json`).
- When the AI model is overloaded or out of quota, the backend tries other Gemini models. Without an AI key, AI routes
  answer 503 and nothing is made up.

## Run it on your computer

You need Python 3.13, Node.js 20 or newer (made with 24), and Chrome. Commands are for PowerShell.

**1. Backend** (`http://127.0.0.1:8000`)

```powershell
cd backend
python -m venv C:\venvs\anvil
C:\venvs\anvil\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env
```

Open `backend/.env` and set:

```ini
DATABASE_URL=sqlite:///./local.db
AI_API_KEY=your Gemini key, or leave it empty to work without AI
```

```powershell
uvicorn app.main:app --reload --port 8000
```

An empty SQLite file gets its tables by itself. `http://127.0.0.1:8000/health/ready` must say `ready`, and `/docs`
lists all routes. Keep the virtual environment outside OneDrive; OneDrive can break it.

**2. Website** (`http://localhost:3000`, in a second terminal)

```powershell
cd anvil-website
npm install
npm run dev
```

**3. Extension** (in a third terminal)

```powershell
cd frontend
npm install
$env:VITE_API_BASE_URL = "http://127.0.0.1:8000"
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select `frontend/dist`. After
every new build press the reload arrow on the ANVIL card. Without `VITE_API_BASE_URL` the build uses the live site.
Until you press reload, newly opened pages can be missing the ANVIL button.

**Email in development:** nothing is sent. Messages are saved as files in `backend/.dev-outbox/`.

## Settings

Every backend setting is explained in [`backend/.env.example`](backend/.env.example). The important ones:

| Setting | For |
| --- | --- |
| `DATABASE_URL` | PostgreSQL or SQLite |
| `SECRET_KEY` | Signs the sign-in tokens. In production at least 32 random characters |
| `AI_API_KEY`, `AI_MODEL`, `AI_FALLBACK_MODELS` | Gemini |
| `REDIS_URL` | Rate limits. Required in production |
| `CLOUDINARY_*` | Storage of Exam Studio PDFs. Required on Vercel |
| `SMTP_*` | Verification and password reset emails |
| `GOOGLE_CLIENT_*`, `GITHUB_CLIENT_*` | Sign-in with Google and GitHub. Optional |
| `CORS_ORIGINS`, `FRONTEND_URL` | Address of the website |
| `EXTENSION_IDS` | Extensions that may sign in. Empty allows any, in development only |

The website and the extension have their own short `.env.example`.

Real values belong only in `backend/.env` (ignored by git) and in the Vercel settings.

## Tests

```powershell
cd backend; python -m pytest          # uses a temporary database
cd ..\frontend; npm test              # extension
cd ..\anvil-website; npm test         # website
```

If the extension's tests do not start inside a OneDrive folder, copy the project outside it.

17 backend tests need PostgreSQL and are skipped without it. To run them, set `TEST_DATABASE_URL` to an empty
**local** PostgreSQL database.

## Branches and going live

| Branch | Meaning |
| --- | --- |
| `mayuresh` | **The live site.** Every push is deployed by Vercel |
| `main` | Reviewed state. Start new work here. A push does not change the live site |
| `interview-mode` | A stronger resume check that is not connected yet |

1. Make a branch from `main` and open a pull request.
2. If the database changes, add an Alembic migration. Run it on a Neon branch first, then on production, and only then
   deploy the code. The server never changes a database by itself.
3. After a deployment open [`/health/ready`](https://anvil-nine-taupe.vercel.app/health/ready). It must say `ready`,
   with storage `cloudinary` and email `configured`.
4. The extension is not in the Chrome Web Store. Users load `frontend/dist` themselves.

The full list of production settings is in the [backend README](backend/README.md#deploying-to-vercel).

## Project structure

```
backend/
  app/routers/       routes, one file per area
  app/services/      AI, limits, email, file storage, grading
  app/schemas/       shape of requests and answers
  app/db/models.py   database tables
  alembic/versions/  database migrations
  tests/
frontend/            the extension
  src/background/    service worker: sign-in, requests, data per account
  src/content/       button, text toolbar and cards on web pages
  src/panel/         side panel: Reading, Interview, settings
  src/interview/     interview for one job, in its own tab
  src/modes/exam/    side panel: Exam
  src/services/      server calls and browser storage
  src/store/         state
anvil-website/
  src/home/, src/components/   home page, privacy page
  src/features/auth/           sign in, register, account
  src/studio/                  Exam Studio
```

## Security and data

- Passwords are hashed with Argon2id. Access tokens last 15 minutes; refresh tokens work once, and reuse ends the
  session. The extension signs in with Authorization Code and PKCE.
- Every user sees only their own data. The user always comes from the token.
- AI use is limited per minute and per day for each user. Uploads are checked for type, size and number of pages.
- In the browser, study data is kept apart for each account and put aside on sign-out. Notes, flashcards, saved pages
  and interview data are also stored on the server for signed-in users. The syllabus, quizzes and other Exam mode data
  exist only in the browser.
- The extension does not tell the backend which pages are opened. It loads all highlights and finds those for the page
  in the browser. An address is sent only when something from that page is saved.
- AI features send their text or file to Google Gemini. In the job interview, Chrome sends the voice to Google to turn
  it into text. The [privacy page](https://anvil-nine-taupe.vercel.app/privacy) explains this to users; keep it up to
  date when a feature handles data in a new way.

## Known limits

- On your own computer, Google and GitHub sign-in need the keys of an OAuth app each, see `backend/.env.example`.
- There is no button to delete an account.
- The job interview is practice: an AI judges the answers. Speaking needs Chrome's speech recognition; typing always works.
- Interview mode has no shared questions. For a quick mock, the AI writes them, which counts against the daily AI limit.
- AI reads PDFs of up to 12 pages in photos and scans. The free Cloudinary plan takes 10 MB per file.
- AI uses a free Gemini plan. With many users its daily quota can run out.
- Emails come from a Gmail address and can land in Spam until ANVIL has its own domain.

## More documents

| Document | About |
| --- | --- |
| [backend/README.md](backend/README.md) | Backend setup, deployment |
| [backend/HARDENING_RUNBOOK.md](backend/HARDENING_RUNBOOK.md) | Operating the backend |
| [backend/docs/database](backend/docs/database) | Design notes for the database |
| [frontend/TESTING.md](frontend/TESTING.md) | Trying the extension by hand |

## Team

| Name | GitHub |
| --- | --- |
| Mayuresh Atlani | [@MayurAtlani01](https://github.com/MayurAtlani01) |
| Aaditya Haswani | [@AadityaHaswani](https://github.com/AadityaHaswani) |
| Piyush Tehalani | [@GeekyPiyushh](https://github.com/GeekyPiyushh) |
| Harshita Lundani | [@harshitalundani-wq](https://github.com/harshitalundani-wq) |

## License

This project is licensed under the Apache License 2.0. See the LICENSE file for details.
