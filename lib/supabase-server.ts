import { getSupabaseAdmin } from "./supabase-admin"

// Instagram sessions are verified by the routes, independently of Supabase Auth.
// Never let a browser Supabase cookie influence this client's credential.
export const getSupabaseServerClient = getSupabaseAdmin
