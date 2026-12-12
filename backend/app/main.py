from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.v1.router import router
from app.config import get_settings
from app.infrastructure.datasets.base import DatasetError
from app.services.errors import ConflictError, NotFoundError, PendingError


def create_app() -> FastAPI:
    app = FastAPI(title="EgoFlow API", version="0.1.0",
                  description="Starter: read-only dataset browser; annotation API is planned.")
    app.add_middleware(CORSMiddleware, allow_origins=get_settings().cors_origins,
                       allow_credentials=False, allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
                       allow_headers=["Content-Type", "Authorization"],
                       expose_headers=["X-Point-Count", "X-Point-Layout"])

    @app.exception_handler(NotFoundError)
    async def not_found(request: Request, exc: NotFoundError):
        return JSONResponse(status_code=404, content={"detail": {"code": "NOT_FOUND",
                                                               "message": str(exc)}})

    @app.exception_handler(PendingError)
    async def pending(request: Request, exc: PendingError):
        return JSONResponse(status_code=501, content={"detail": {"code": "NOT_IMPLEMENTED", "task": exc.task}})

    @app.exception_handler(ConflictError)
    async def conflict(request: Request, exc: ConflictError):
        return JSONResponse(status_code=409, content={"detail": {
            "code": exc.code, "message": exc.message, **exc.details}})

    @app.exception_handler(DatasetError)
    async def dataset_error(request: Request, exc: DatasetError):
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    @app.exception_handler(KeyError)
    async def missing(request: Request, exc: KeyError):
        return JSONResponse(status_code=404, content={"detail": "Dataset resource not found"})

    app.include_router(router)
    return app


app = create_app()
