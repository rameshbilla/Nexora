import { createClient } from '@supabase/supabase-js';

/** Fixed-window rate limit backed by public.consume_rate_limit (service role only). */
export async function consumeRateLimit(userId: string, bucket: string, perMinute: number): Promise<boolean> {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const { data, error } = await admin.rpc('consume_rate_limit', {
    p_user: userId,
    p_bucket: bucket,
    p_limit: perMinute,
    p_window: '1 minute',
  });
  // Fail closed: if the limiter is unavailable, refuse rather than allow unlimited AI calls.
  if (error) return false;
  return data === true;
}
