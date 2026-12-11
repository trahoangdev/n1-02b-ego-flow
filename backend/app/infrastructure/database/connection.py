from functools import lru_cache
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from app.config import get_settings


def postgres_url(value: str):
    if not value:
        raise RuntimeError("DATABASE_URL not configured")
    url = make_url(value)
    if url.get_backend_name() not in {"postgresql", "postgres"}:
        raise ValueError("EgoFlow requires PostgreSQL")
    # Supabase Connect commonly returns postgresql://; force the psycopg 3 driver.
    url = url.set(drivername="postgresql+psycopg")
    if "sslmode" not in url.query:
        url = url.update_query_dict({"sslmode": "require"})
    return url


@lru_cache
def get_engine():
    return create_engine(postgres_url(get_settings().database_url.get_secret_value()),
                         pool_pre_ping=True, pool_size=2, max_overflow=1, pool_recycle=300,
                         hide_parameters=True)


@lru_cache
def get_session_factory():
    return sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)


def get_db():
    with get_session_factory()() as session:
        yield session
