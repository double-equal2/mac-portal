"""Start with: uvicorn main:app --reload"""
import os
from fastapi import Depends, FastAPI
from fastapi.staticfiles import StaticFiles
import admin_routes, doctor_routes, schemas, student_routes
from auth import current_user

app = FastAPI()

@app.get("/config")  # safe, public values only
def config():
    return {
        "url": os.getenv("SUPABASE_URL"),
        "key": os.getenv("SUPABASE_PUBLISHABLE_KEY"),
        "phone": os.getenv("MAC_EMERGENCY_PHONE"),
        "email_domain": os.getenv("EMAIL_DOMAIN", "smvdu.ac.in"),
    }

@app.post("/auth/check-email")
def check_email(payload: schemas.EmailCheck):
    domain = os.getenv("EMAIL_DOMAIN", "smvdu.ac.in").strip().lower()
    email = payload.email.strip().lower()
    allowed = "@" in email and email.rsplit("@", 1)[1] == domain
    return {"allowed": allowed, "domain": domain}

@app.get("/me")
def me(u=Depends(current_user)):
    return u

for module in (student_routes, doctor_routes, admin_routes):
    app.include_router(module.router)

app.mount("/", StaticFiles(directory="static", html=True))
