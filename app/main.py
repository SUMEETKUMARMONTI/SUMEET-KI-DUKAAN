import json
import logging

from fastapi import APIRouter, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException

from app.admin.router import router as admin_router
from app.auth.router import invite_router
from app.auth.router import router as auth_router
from app.catalog.router import router as catalog_router
from app.customer.router import router as customer_router
from app.db import get_session, settings
from app.models import User
from app.orders.router import router as orders_router
from app.payments.router import router as payments_router
from app.reviews.router import router as reviews_router

app = FastAPI(title="SUMEET KI DUKAAN", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[] if settings.shop_hosted else [settings.cors_origin],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["X-Verification-Required", "Retry-After"],
)
router = APIRouter(prefix="/api/v1")
logger = logging.getLogger("shopsphere")
logger.setLevel(logging.INFO)
logger.addHandler(logging.StreamHandler())
logger.propagate = False


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException) -> JSONResponse:
    """Return a stable envelope for routing and readiness errors."""
    return JSONResponse(
        {"error": {"status": exc.status_code, "message": str(exc.detail)}},
        status_code=exc.status_code,
        headers=exc.headers,
    )


@app.get("/health", include_in_schema=False)
@router.get("/health", responses={503: {"description": "Database unavailable"}})
def health(session: Session = Depends(get_session)) -> dict[str, str]:
    """Check database connectivity and presence of the initial schema."""
    try:
        session.execute(select(User.id).limit(1))
    except SQLAlchemyError as exc:
        logger.error(
            json.dumps({"event": "health", "status": 503, "reason": type(exc).__name__})
        )
        raise HTTPException(503, "Database unavailable") from exc
    logger.info(json.dumps({"event": "health", "status": 200}))
    return {"status": "ok"}


@app.exception_handler(RequestValidationError)
async def invalid_input(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Omit raw values, including passwords and tokens."""
    return JSONResponse(
        {
            "error": {
                "status": 422,
                "message": "Invalid input",
                "fields": [list(e["loc"]) for e in exc.errors()],
            }
        },
        status_code=422,
    )


router.include_router(auth_router)
router.include_router(customer_router)
router.include_router(catalog_router)
router.include_router(orders_router)
router.include_router(payments_router)
router.include_router(invite_router)
router.include_router(admin_router)
router.include_router(reviews_router)
app.include_router(router)
