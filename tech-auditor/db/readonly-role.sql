-- Select-only database role for the Tech Auditor (TECH-02). DEMO DATABASE ONLY.
--
-- Run once, by a person, on the DEMO database as an admin user:
--   psql "$DEMO_ADMIN_DATABASE_URL" -v pw="'<choose-a-long-random-password>'" -f tech-auditor/db/readonly-role.sql
-- The password goes in only through the -v option. It is never written in this file.
-- Then store the new connection string in GitHub as the secret TECH_AUDITOR_DB_URL.
--
-- What the role can read: every table in schema public, except
--   - OTP codes, sessions, accounts and verification tokens (they hold live codes and tokens)
--   - password and cipher columns on the users table
-- It can write nothing.
-- This script has not been run yet. Check the result with the queries at the bottom.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tech_auditor_ro') THEN
    CREATE ROLE tech_auditor_ro LOGIN;
  END IF;
END $$;

ALTER ROLE tech_auditor_ro WITH PASSWORD :pw NOSUPERUSER NOCREATEDB NOCREATEROLE;
ALTER ROLE tech_auditor_ro SET default_transaction_read_only = on;
ALTER ROLE tech_auditor_ro SET statement_timeout = '15s';

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO tech_auditor_ro', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO tech_auditor_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO tech_auditor_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO tech_auditor_ro;

-- Take back the tables that hold live codes and tokens.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public'
      AND lower(tablename) IN ('otpcode','otp_code','otp_codes','session','sessions','account','accounts','verificationtoken','verification_token','verification_tokens')
  LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM tech_auditor_ro', t.tablename);
  END LOOP;
END $$;

-- On the users table, allow every column except passwords and ciphers.
DO $$
DECLARE tbl text; cols text;
BEGIN
  SELECT tablename INTO tbl FROM pg_tables
   WHERE schemaname = 'public' AND lower(tablename) IN ('user','users') LIMIT 1;
  IF tbl IS NOT NULL THEN
    SELECT string_agg(format('%I', column_name), ', ') INTO cols
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = tbl
       AND lower(column_name) NOT LIKE '%password%'
       AND lower(column_name) NOT LIKE '%cipher%'
       AND lower(column_name) NOT LIKE '%secret%'
       AND lower(column_name) NOT LIKE '%token%';
    EXECUTE format('REVOKE ALL ON public.%I FROM tech_auditor_ro', tbl);
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO tech_auditor_ro', cols, tbl);
  END IF;
END $$;

-- Check afterwards (as the new role). Each of these must FAIL:
--   SELECT * FROM "OtpCode" LIMIT 1;
--   SELECT "passwordHash" FROM "User" LIMIT 1;
--   UPDATE "User" SET "fullName" = 'x';
-- and this must work:
--   SELECT count(*) FROM "Order";
