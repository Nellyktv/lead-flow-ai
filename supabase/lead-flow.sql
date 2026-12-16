-- Run once as an administrator. A conflicting role or schema aborts the transaction.
DO $bootstrap$
BEGIN
  CREATE ROLE lead_flow_app NOLOGIN NOINHERIT;
  CREATE SCHEMA lead_flow;
  REVOKE ALL ON SCHEMA lead_flow FROM PUBLIC;
  GRANT USAGE, CREATE ON SCHEMA lead_flow TO lead_flow_app;
  ALTER ROLE lead_flow_app SET search_path = lead_flow;
  IF has_database_privilege('lead_flow_app', current_database(), 'CREATE')
     OR has_schema_privilege('lead_flow_app', 'public', 'CREATE')
     OR EXISTS (
       SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
       AND (has_table_privilege('lead_flow_app', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
         OR has_any_column_privilege('lead_flow_app', c.oid, 'SELECT,INSERT,UPDATE'))
     )
     OR (to_regnamespace('opsdesk') IS NOT NULL AND
         has_schema_privilege('lead_flow_app', to_regnamespace('opsdesk'), 'USAGE'))
     OR EXISTS (
       SELECT FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'opsdesk_app')
       AND has_schema_privilege(rolname, 'lead_flow', 'USAGE')
     ) THEN
    RAISE EXCEPTION 'Unexpected privileges for the Lead Flow schema';
  END IF;
END
$bootstrap$;
