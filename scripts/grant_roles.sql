-- Idempotent least-privilege grants for the private egoflow schema.
-- Run as the migration owner after `alembic upgrade head`.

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
        GRANT USAGE ON SCHEMA egoflow TO egoflow_app;
        GRANT SELECT ON egoflow.scenes, egoflow.frames, egoflow.camera_samples TO egoflow_app;
        GRANT SELECT, INSERT, UPDATE ON egoflow.workspaces, egoflow.tracks TO egoflow_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON egoflow.annotations TO egoflow_app;
        GRANT SELECT, INSERT, UPDATE ON egoflow.qc_warnings, egoflow.benchmark_runs TO egoflow_app;
        GRANT SELECT, INSERT ON egoflow.benchmark_events TO egoflow_app;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'egoflow_metadata_import') THEN
        GRANT USAGE ON SCHEMA egoflow TO egoflow_metadata_import;
        GRANT SELECT, INSERT ON egoflow.scenes, egoflow.frames, egoflow.camera_samples
            TO egoflow_metadata_import;
    END IF;
END
$$;
