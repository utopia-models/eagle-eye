-- Revert 0093 (UTO-19982): drop the predicate. Removed accounts stay removed (each is still there, soft-deleted, named in its notes and in
-- its 'account.removed' event); to restore one: update accounts set deleted_at = null where id = '<id>'.
drop function if exists account_is_internal(uuid);
