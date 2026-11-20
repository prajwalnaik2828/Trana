"""FastAPI Application Entrypoint for TRANA.
Owner: Person A.
"""

from datetime import datetime, timezone
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.events.router import router as events_router
from app.sync.router import router as sync_router
from app.tasks.router import router as tasks_router
from app.allocation.router import router as allocation_router
from app.routing.router import router as routing_router
from app.insights.router import router as insights_router
from app.simulate.router import router as simulate_router

app = FastAPI(title="TRANA API", version="1.0.0")

# CORS setup
cors_origins_env = os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://localhost:5174"
)
origins = [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    # Returns now in ISO-8601 UTC format ending with Z
    now_utc = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "status": "ok",
        "server_time": now_utc,
        "contract_version": "1",
    }


# Include module routers under /api prefix
app.include_router(events_router, prefix="/api")
app.include_router(sync_router, prefix="/api")
app.include_router(tasks_router, prefix="/api")
app.include_router(allocation_router, prefix="/api")
app.include_router(routing_router, prefix="/api")
app.include_router(insights_router, prefix="/api")
app.include_router(simulate_router, prefix="/api")
