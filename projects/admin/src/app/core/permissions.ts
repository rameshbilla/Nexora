/**
 * The role matrix is defined once, next to the admin-api function that enforces it. The console
 * uses it only to hide controls an admin cannot use; the server decides every request.
 */
export * from '../../../../../supabase/functions/_shared/admin/permissions';
