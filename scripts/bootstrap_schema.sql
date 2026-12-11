-- Run once with migration/admin role in a dedicated development Supabase project.
CREATE SCHEMA IF NOT EXISTS egoflow;
REVOKE ALL ON SCHEMA egoflow FROM PUBLIC;
-- Do not expose egoflow in the Supabase Data API.
-- Grant USAGE and specific table privileges to the backend role separately.
