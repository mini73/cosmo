"""WSGI assembly mounted only by the two-layout acceptance probe."""
from datetime import date
from app.web import create_app

app=create_app(planner_today=lambda:date(2026,11,25))
