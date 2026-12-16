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
    # First login: only college emails become students
    if not u.email.endswith("@" + os.getenv("EMAIL_DOMAIN", "smvdu.ac.in")):
        raise HTTPException(403, "Use your college email")
    return db.table("profiles").insert({"id": u.id, "email": u.email}).execute().data[0]

def require(role):
    def check(authorization: str = Header("")):
        user = current_user(authorization)
        if user["role"] != role:
            raise HTTPException(403, "Not allowed")
        return user
    return check
