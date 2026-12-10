-- =============================================================================
-- Create your FIRST admin login. Run once, after 01_schema.sql.
-- 1. Replace the password below with a strong one (at least 8 characters).
-- 2. Run it in Supabase: SQL Editor -> New query -> paste -> Run.
-- 3. Sign in to the website with username "admin" and that password.
-- After this, create every other user from the app's User management page.
-- =============================================================================
select app_private.create_app_user(
  'admin',                        -- username
  'Administrator',                -- full name
  'PUT-A-STRONG-PASSWORD-HERE',   -- password  <-- change this!
  'admin',                        -- role
  null                            -- team lead (only for agents)
);
