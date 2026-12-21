"""Single-instance Render demo. Local Compose keeps workers separate."""

import asyncio
import logging
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, Request, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.base import RequestResponseEndpoint

from app.db import settings
from app.mail import check_rollout_mail


async def _dispatch(worker: asyncio.subprocess.Process) -> None:
    from app.jobs import dispatch

    while worker.returncode is None:
        try:
            await asyncio.to_thread(dispatch.delay)
        except Exception:
            logging.getLogger("shopsphere").error('{"event":"dispatch_unavailable"}')
        await asyncio.sleep(30)
    # Render restarts a failed service, including its worker.
    import signal

    os.kill(os.getpid(), signal.SIGTERM)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    worker = await asyncio.create_subprocess_exec(
        sys.executable,
        "-m",
        "celery",
        "-A",
        "app.jobs:celery",
        "worker",
        "--pool=solo",
        "--concurrency=1",
        "--without-gossip",
        "--without-mingle",
        "--without-heartbeat",
        "--loglevel=WARNING",
    )
    scheduler = asyncio.create_task(_dispatch(worker))
    try:
        yield
    finally:
        scheduler.cancel()
        await asyncio.gather(scheduler, return_exceptions=True)
        if worker.returncode is None:
            worker.terminate()
            try:
                await asyncio.wait_for(worker.wait(), 10)
            except TimeoutError:
                worker.kill()
                await worker.wait()


async def headers(request: Request, call_next: RequestResponseEndpoint) -> Response:
    """Prevent framing and shared caching of private API responses."""
    response = await call_next(request)
    response.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "strict-origin-when-cross-origin",
            "Strict-Transport-Security": "max-age=31536000",
        }
    )
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    elif response.headers.get("content-type", "").startswith("text/html"):
        # Revalidate the entry point so it references the current build's chunks.
        response.headers["Cache-Control"] = "no-cache"
    return response


def build_app(public: Path) -> FastAPI:
    """Serve the bundled storefront after the API and docs routes."""
    from app.main import app

    app.router.lifespan_context = _lifespan
    app.middleware("http")(headers)

    @app.get("/verify-email", include_in_schema=False)
    @app.get("/verify-email/", include_in_schema=False)
    @app.get("/login", include_in_schema=False)
    @app.get("/login/", include_in_schema=False)
    @app.get("/admin/login", include_in_schema=False)
    @app.get("/admin/login/", include_in_schema=False)
    @app.get("/signup/", include_in_schema=False)
    @app.get("/admin/signup/", include_in_schema=False)
    @app.get("/signup", include_in_schema=False)
    @app.get("/admin/signup", include_in_schema=False)
    def account_page() -> FileResponse:
        """Serve only the known browser routes without shadowing API errors."""
        return FileResponse(public / "index.html")

    app.mount("/", StaticFiles(directory=public, html=True))
    return app


def main() -> None:
    """Apply migrations and seed missing demo products before accepting traffic."""
    if not settings.shop_hosted:
        raise RuntimeError("Hosted settings required")
    if os.getenv("BREVO_PREFLIGHT") == "1":
        check_rollout_mail()
    for module, args in [("alembic", ["upgrade", "head"]), ("app.seed", [])]:
        if module == "app.seed" and os.getenv("SEED_ON_START") == "false":
            continue
        subprocess.run([sys.executable, "-m", module, *args], check=True)
    uvicorn.run(
        build_app(Path("public")),
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "10000")),
        access_log=False,
        proxy_headers=False,
    )


if __name__ == "__main__":
    main()
