"""
auth.py — Supabase JWT verification for FastAPI

Supabase Auth uses:
  - Asymmetric keys (ES256 / RS256) validated against the project's public JWKS endpoint
    (https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json)
  - Symmetric key (HS256) validated against SUPABASE_JWT_SECRET (for older/custom tokens)

This module dynamically inspects the token's 'alg' header and verifies it accordingly.
On successful verification, the Supabase user UUID ('sub') is used to find or auto-create
the corresponding User record in PostgreSQL.
"""
import os
from sqlalchemy.exc import IntegrityError
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt as pyjwt
from jwt import PyJWKClient
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from pathlib import Path

# Load from backend/.env if it exists, otherwise fallback to root .env
backend_env = Path(__file__).resolve().parent / ".env"
if backend_env.exists():
    load_dotenv(dotenv_path=backend_env)
load_dotenv()

# ── Supabase Auth Config ──────────────────────────────────────────────────────
SUPABASE_URL = (
    os.getenv("SUPABASE_URL")
    or os.getenv("VITE_SUPABASE_URL")
    or ""
).strip().rstrip("/")
SUPABASE_JWT_SECRET = os.getenv("SUPABASE_JWT_SECRET", "")
issuer = SUPABASE_URL + "/auth/v1"
jwks_client = PyJWKClient(issuer + "/.well-known/jwks.json", timeout=8) if SUPABASE_URL else None

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

from database import get_db
from models import User, UserStats


# ── Password Hashing (legacy helpers) ─────────────────────────────────────────

def verify_supabase_token(token: str) -> dict:
    if not jwks_client:
        raise HTTPException(503, "Configure SUPABASE_URL.")
    try:
        alg = pyjwt.get_unverified_header(token).get("alg")
        if alg in ("ES256", "RS256", "EdDSA"):
            key = jwks_client.get_signing_key_from_jwt(token).key
        elif alg == "HS256" and SUPABASE_JWT_SECRET:
            key = SUPABASE_JWT_SECRET
        else:
            raise HTTPException(401, "Unsupported session signing method.")
        return pyjwt.decode(token, key, algorithms=[alg], issuer=issuer,
                            audience="authenticated", options={"require": ["sub", "exp"]})
    except pyjwt.exceptions.PyJWKClientConnectionError:
        raise HTTPException(503, "Cannot contact the sign-in service.")
    except pyjwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired session. Sign in again.")


def get_or_create_user_from_supabase(payload: dict, db: Session) -> User:
    """
    Given a verified Supabase JWT payload, find or create the corresponding
    User row in our database using the Supabase UUID ('sub').
    """
    supabase_uid = payload.get("sub")
    email = payload.get("email") or None

    if not supabase_uid:
        raise HTTPException(status_code=401, detail="Invalid token: missing user ID.")

    user = db.query(User).filter(User.username == supabase_uid).first()

    if not user:
        user = User(
            username=supabase_uid,
            email=email,
            hashed_password="supabase",
            is_active=True,
        )
        db.add(user)
        try:
            db.flush()
            db.add(UserStats(user_id=user.id, data={"quizHistory": []}))
            db.commit()
        except IntegrityError:
            db.rollback()
            user = db.query(User).filter(User.username == supabase_uid).first()
            if not user:
                raise HTTPException(409, "Account conflict. Contact support.")
    if not user.is_active:
        raise HTTPException(403, "Account disabled.")
    return user


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db),
) -> User:
    """
    FastAPI dependency — verifies the Bearer token and returns the current User.
    """
    payload = verify_supabase_token(token)
    return get_or_create_user_from_supabase(payload, db)
