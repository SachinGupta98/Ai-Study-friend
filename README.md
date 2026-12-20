# Vidya AI 2.1.0

Release based on SingleCODE19/Ai-Study-friend, main at 84a6c96bd2ba808367624b435590bcbea89f313d. React and FastAPI run on one origin. Supabase handles sign-in and PostgreSQL stores learning records. FastAPI calls Groq. This package contains source, tests and deployment settings. It does not change your hosted service.

## Fix sign-in first

The old app bundled one Supabase URL at build time and had another fallback in the backend. Its password request goes directly from the browser to Supabase. A fetch failure can occur before credential validation. The earlier configured Auth health URL returned a gateway 503 from the review environment. This does not establish whether the deployed project is paused, unreachable from a particular network, or configured incorrectly.

1. Open the existing project at [Supabase](https://supabase.com/dashboard). Check its status and restore it if paused. Keep the project backing your existing users. A new project has separate identities.
2. Copy that project's HTTPS origin and publishable key or legacy anon key. Use the same project for the existing database connection. Keep the current database and take a backup before deployment. Never put a service role or secret key in a public key setting.
3. In Supabase Authentication URL configuration, set the site URL to your actual origin. Allow both the root and the recovery path. For the pictured service these are https://vidya-ai-study-app.onrender.com/ and https://vidya-ai-study-app.onrender.com/reset-password. Add the corresponding local URLs if testing locally. Enable email/password and configure Google if used. The Google provider redirect URI is the callback supplied by Supabase.
4. Revoke and replace the old Groq key if it was ever included in a frontend build. Anyone with the old bundle may have a copy. Put the replacement only in GROQ_API_KEY on the server. Remove VITE_GROQ_API_KEY and unused VITE_GEMINI_API_KEY. Changing the source alone cannot revoke an existing key.

## Upgrade the existing Render service

This repository already contains the release files on the upgrade branch. Review the pull request before merging. If production follows main, turn off automatic deploys while preparing the environment. Confirm that Render points to SingleCODE19/Ai-Study-friend. Never commit environment files, backups or database credentials.

Open your existing service at [Render](https://dashboard.render.com/). Record the deployed commit and existing environment privately. Use the repository root, Python runtime, build command `bash build.sh`, start command `cd backend && uvicorn main:app --host 0.0.0.0 --port $PORT`, and health check `/health`. Update the existing service directly. Importing the blueprint can create an additional service.

| Variable | Value |
| --- | --- |
| NODE_VERSION | 24 |
| PYTHON_VERSION | 3.11.11 or tested local 3.12 line with an available patch |
| DATABASE_URL | Existing postgresql:// URI with sslmode=require. Use a reachable Supabase pooler URI if direct connections fail. URL-encode special password characters. |
| SUPABASE_URL | HTTPS project origin without /auth/v1 |
| SUPABASE_ANON_KEY | Matching publishable or legacy anon key. Exposed intentionally to the browser. |
| SUPABASE_JWT_SECRET | Only needed for legacy HS256 tokens. Otherwise leave unset. |
| GROQ_API_KEY | New server-only key |
| FRONTEND_ORIGIN | https://vidya-ai-study-app.onrender.com or your actual origin without trailing slash |
| VITE_API_URL | Omit for a single service. Remove stale URLs. Defaults to /api. |
| VITE_GROQ_MODEL | Optional model name. Set on the same service at build and runtime. |

Remove stale VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY once the server settings are present. The new backend accepts them as compatibility fallbacks. No manual table reset is needed. The existing JSONB columns hold the additional quiz details. The service attempts to create absent tables at startup.

Deploy the reviewed branch to staging first. Verify before merging or deploying to your normal branch. If one service is available, schedule the switch when users can tolerate a restart.

## Verify after deployment

- /health reports the web process only. /api/config must return the expected public URL and key. A 503 here indicates missing or inconsistent settings.
- /api/status checks Supabase Auth settings and a database read. Results are cached for 30 seconds. aiConfigured indicates key presence only. Check connection on the login form runs this same test.
- If Auth is unavailable, check project status, origin and network access. If the key is rejected, copy the matching public key again. If both services are reachable but the browser fails, inspect the failed request in the browser Network tab, try another network, and check DNS or extension blocking. Keep passwords, cookies, tokens and authorization headers private.
- If login succeeds but API calls return 401, verify the issuer and signing method. For HS256 check the project's JWT secret. If database access fails, check the URI, database password, connection limits and startup logs.
- Test email login, refresh, sign-out, Google and an actual recovery email in a test account. Generate a plan, mark a task, reload the dashboard, ask the tutor, upload a short searchable PDF, finish a quiz and review missed answers. Check a second account sees only its own records.
- After updating an installed app, reload once. If old assets persist, unregister the old worker and reload. Clearing site data signs you out.

## Windows local setup

Install Node 24 and Python 3.11 or 3.12. In PowerShell from the extracted project root run the following. Copy the environment sample only if you have no existing backend/.env.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
notepad backend/.env
npm.cmd ci
npm.cmd run build
node --experimental-strip-types --test tests/schedule.test.mjs
Set-Location backend
..\.venv\Scripts\python.exe -m unittest -v test_release
..\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000. The sample SQLite database is for local testing only. Real sign-in still requires Supabase and AI requests require Groq. For frontend development also run npm.cmd run dev in a second terminal from the project root. Vite proxies /api to port 8000.

## What changed and what remains

- Fixed the baseline TypeScript errors. The build now enforces strict checks. Views load separately, Tailwind is bundled, PDF.js uses a matching local worker and the service worker caches only versioned assets. This is an online app.
- Added runtime authentication configuration, clearer network failures, a password update screen, issuer and audience checks, and first-login collision handling.
- Moved streaming and ordinary AI requests to the authenticated backend. Per-process limits are 20 requests per account per minute and 12 MiB per request. Multiple replicas need a shared limiter. Provider availability, quotas and model support still apply.
- Fixed timer duration, double counting, time-zone streaks, quiz validation, flashcard skips, chat retries, dashboard controls and ordered planner writes. AI rescheduling rejects changes to the task inventory and restores completed tasks. Check the suggested dates and workload yourself.
- Added recent quiz history, JSON export and missed-answer review. The latest ten records can contain question text, answers and explanations, including details from document quizzes. Older scores remain in the history. Old missing questions and incorrectly recorded timer presets cannot be reconstructed. Chat and task minutes remain estimates.
- Tests use SQLite and simulated provider responses. Production PostgreSQL, real email delivery, OAuth, Groq responses and Docker/Render deployment require live verification. Vite may report a large chunk warning. No live account or hosting settings were changed.

## Rollback

Keep the prior branch and environment snapshot. If staging fails, leave production on its current commit. For a production issue restore the last working release and compatible environment, then verify sign-in and saved data. Never re-enable an exposed AI key or rebuild the old browser client with a fresh secret. Disable AI temporarily if rolling back to that client. Do not drop tables.

## Optional browser smoke test

This test is for an isolated local instance only. Use a clean environment with no backend/.env and no production settings. After building, run the following in PowerShell from the root. The placeholder auth host is intercepted in Chromium.

```powershell
.\.venv\Scripts\python.exe -m pip install playwright
.\.venv\Scripts\python.exe -m playwright install chromium
$env:DATABASE_URL = "sqlite:///./smoke.db"
$env:SUPABASE_URL = "https://demo.supabase.co"
$env:SUPABASE_ANON_KEY = "sb_publishable_test"
Set-Location backend
..\.venv\Scripts\python.exe -m uvicorn main:app --port 8266
```

In another terminal at the root run `.\.venv\Scripts\python.exe tests/browser_smoke.py`. The test simulates a network failure, authentication, dashboard data, a timer jump and form validation. It does not send a reset email.
