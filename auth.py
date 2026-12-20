"""Checks the login token and the user's role."""
import os
from fastapi import Header, HTTPException
from supabase_client import db

def current_user(authorization: str = Header("")):
    try:
        u = db.auth.get_user(authorization.removeprefix("Bearer ")).user
    except Exception:
        raise HTTPException(401, "Please log in")
    rows = db.table("profiles").select("*").eq("id", u.id).execute().data
    if rows:
        return rows[0]
    # First login: only college emails become students (role is always STUDENT, never from metadata)
    domain = os.getenv("EMAIL_DOMAIN", "smvdu.ac.in").strip().lower()
    if not u.email or not u.email.lower().endswith("@" + domain):
        raise HTTPException(403, f"Use your @{domain} college email")
    meta = getattr(u, "user_metadata", None) or {}
    profile_row = {"id": u.id, "email": u.email.lower(), "role": "STUDENT"}
    for key in ("name", "dob", "gender", "hostel"):
        if meta.get(key):
            profile_row[key] = meta[key]
    return db.table("profiles").insert(profile_row).execute().data[0]

def require(role):
    def check(authorization: str = Header("")):
        user = current_user(authorization)
        if user["role"] != role:
            raise HTTPException(403, "Not allowed")
        return user
    return check
