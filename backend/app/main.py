"""FastAPI Application Entrypoint for TRANA.
Owner: Person A.
"""

from contextlib import asynccontextmanager
from datetime import datetime, timezone
import os

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import db
from app.events.models import ApiError

# Import modules so their hooks register at import
import app.events.store  # noqa: F401
import app.events.validation  # noqa: F401
import app.events.camp_state  # noqa: F401
import app.events.stream  # noqa: F401
import app.trust.confidence  # noqa: F401
import app.trust.silence  # noqa: F401
import app.sync.service  # noqa: F401
import app.tasks.service  # noqa: F401
import app.allocation.engine  # noqa: F401

from app.events.router import router as events_router
from app.sync.router import router as sync_router
from app.tasks.router import router as tasks_router
from app.allocation.router import router as allocation_router
from app.routing.router import router as routing_router
from app.insights.router import router as insights_router
from app.simulate.router import router as simulate_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.init_db()

    scheduler = None
    if os.getenv("TRANA_DISABLE_SCHEDULER") != "1":
        from apscheduler.schedulers.background import BackgroundScheduler
        from app import settings
        from app.trust.silence import silence_tick

        interval_sec = float(settings.SILENCE_CHECK_INTERVAL_MIN) * float(
            settings.SCENARIO_MINUTE_SECONDS
        )
        scheduler = BackgroundScheduler()
        scheduler.add_job(
            silence_tick,
            "interval",
            seconds=interval_sec,
            max_instances=1,
            coalesce=True,
        )
        scheduler.start()

    app.state.scheduler = scheduler

    try:
        yield
    finally:
        if scheduler is not None and scheduler.running:
            scheduler.shutdown(wait=False)


app = FastAPI(title="TRANA API", version="1.0.0", lifespan=lifespan)

# CORS setup
cors_origins_env = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174",
)
origins = [origin.strip() for origin in cors_origins_env.split(",") if origin.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError):
    return JSONResponse(
        status_code=exc.status,
        content={
            "error": exc.code,
            "message": exc.message,
            "details": exc.details,
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    safe_errors = []
    for err in exc.errors():
        safe_err = dict(err)
        if "ctx" in safe_err and isinstance(safe_err["ctx"], dict):
            safe_err["ctx"] = {k: str(v) for k, v in safe_err["ctx"].items()}
        safe_errors.append(safe_err)

    return JSONResponse(
        status_code=422,
        content={
            "error": "validation_error",
            "message": "Invalid request body or parameters",
            "details": {"errors": safe_errors},
        },
    )


@app.get("/api/health")
def health():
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
