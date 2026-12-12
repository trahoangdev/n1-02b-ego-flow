-- Idempotent least-privilege grants for the private egoflow schema.
-- Run as the migration owner after `alembic upgrade head`.
-- Provision both roles separately. This script never creates roles or passwords.
-- Execute the whole file in one transaction (psql -1 -v ON_ERROR_STOP=1).

DO $$
DECLARE
    role_name text;
BEGIN
    FOREACH role_name IN ARRAY ARRAY['egoflow_app', 'egoflow_metadata_import'] LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
            RAISE EXCEPTION 'Required role % is missing; provision it before granting access', role_name;
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name
                   AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls OR rolreplication)) THEN
            RAISE EXCEPTION 'Role % has elevated attributes; use a dedicated least-privilege role', role_name;
        END IF;
    END LOOP;
END
$$;

REVOKE ALL ON SCHEMA egoflow FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA egoflow FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON SCHEMA egoflow FROM anon;
        REVOKE ALL ON ALL TABLES IN SCHEMA egoflow FROM anon;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON SCHEMA egoflow FROM authenticated;
        REVOKE ALL ON ALL TABLES IN SCHEMA egoflow FROM authenticated;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'egoflow_app') THEN
        REVOKE ALL ON SCHEMA egoflow FROM egoflow_app;
        REVOKE ALL ON ALL TABLES IN SCHEMA egoflow FROM egoflow_app;
        GRANT USAGE ON SCHEMA egoflow TO egoflow_app;
        GRANT SELECT ON egoflow.alembic_version TO egoflow_app;
        GRANT SELECT ON egoflow.scenes, egoflow.frames, egoflow.camera_samples TO egoflow_app;
        GRANT SELECT, INSERT, UPDATE ON egoflow.workspaces, egoflow.tracks TO egoflow_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON egoflow.annotations TO egoflow_app;
        GRANT SELECT, INSERT, UPDATE ON egoflow.qc_warnings, egoflow.benchmark_runs TO egoflow_app;
        GRANT SELECT, INSERT ON egoflow.benchmark_events TO egoflow_app;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'egoflow_metadata_import') THEN
        REVOKE ALL ON SCHEMA egoflow FROM egoflow_metadata_import;
        REVOKE ALL ON ALL TABLES IN SCHEMA egoflow FROM egoflow_metadata_import;
        GRANT USAGE ON SCHEMA egoflow TO egoflow_metadata_import;
        GRANT SELECT, INSERT ON egoflow.scenes, egoflow.frames, egoflow.camera_samples
            TO egoflow_metadata_import;
    END IF;
END
$$;
