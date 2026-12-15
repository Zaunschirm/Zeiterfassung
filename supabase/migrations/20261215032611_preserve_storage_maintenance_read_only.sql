-- Keep the storage write guard. The trusted internal storage role must be able
-- to evaluate the originating app identity, including read-only restrictions.
-- These grants expose no business tables and do not bypass the guard or RLS.
grant usage on schema hbz_private to supabase_storage_admin;
grant execute on function hbz_private.actor(), hbz_private.read_only()
  to supabase_storage_admin;
