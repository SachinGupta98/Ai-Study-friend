"""On-demand connectivity diagnostics. No credentials or upstream responses are returned."""
from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from database import engine
from auth import SUPABASE_URL
from time import monotonic
import os
import httpx

router = APIRouter()
last = (0, None)


@router.get("/api/status")
def status_report():
    global last
    if last[1] and monotonic() - last[0] < 30:
        return last[1]
    result = {"auth":"unavailable", "database":"unavailable", "aiConfigured":bool(os.getenv("GROQ_API_KEY"))}
    key = os.getenv("SUPABASE_ANON_KEY") or os.getenv("VITE_SUPABASE_ANON_KEY") or ""
    if SUPABASE_URL.startswith("https://") and key:
        try:
            response = httpx.get(SUPABASE_URL + "/auth/v1/settings", headers={"apikey":key.strip()}, timeout=5)
            if response.is_success and isinstance(response.json(), dict):
                result["auth"] = "reachable"
            elif response.status_code in (401,403):
                result["auth"] = "key rejected"
        except (httpx.HTTPError, ValueError):
            pass
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1 FROM users LIMIT 1"))
        result["database"] = "reachable"
    except SQLAlchemyError:
        pass
    last = (monotonic(), result)
    return result
