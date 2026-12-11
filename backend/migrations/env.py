from logging.config import fileConfig
from alembic import context
from sqlalchemy import create_engine, pool
from app.config import get_settings
from app.infrastructure.database.connection import postgres_url
from app.infrastructure.database.models.schema import metadata, SCHEMA

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)
settings = get_settings()
url = postgres_url(settings.migration_database_url.get_secret_value() or settings.database_url.get_secret_value())


def include_name(name, type_, parent_names):
    if type_ == "schema":
        return name == SCHEMA
    return True


options = dict(target_metadata=metadata, include_schemas=True, include_name=include_name,
               version_table_schema=SCHEMA, compare_type=True)

if context.is_offline_mode():
    context.configure(url=url, literal_binds=True, dialect_opts={"paramstyle": "named"}, **options)
    with context.begin_transaction():
        context.run_migrations()
else:
    engine = create_engine(url, poolclass=pool.NullPool, hide_parameters=True)
    with engine.connect() as connection:
        context.configure(connection=connection, **options)
        with context.begin_transaction():
            context.run_migrations()
    engine.dispose()
