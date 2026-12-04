/**
 * Daily Supabase keep-alive.
 *
 * Vercel Cron calls GET /api/keepalive once a day. The function performs a
 * lightweight REST query against the project so Supabase registers activity
 * and does not pause after its inactivity window.
 *
 * Security:
 * - Uses the public anon/publishable key only, never the service-role key.
 * - RLS still applies; the query is intentionally small and returns no
 *   application data to the caller.
 * - If CRON_SECRET is configured in Vercel, Vercel automatically sends
 *   `Authorization: Bearer <CRON_SECRET>` and this endpoint rejects requests
 *   without it.
 */

function envValue(key) {
  const processValue = globalThis.process?.env?.[key];
  return processValue?.trim() || undefined;
}

function header(req, name) {
  const value = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ error: 'Method not allowed.' });
    return;
  }

  const cronSecret = envValue('CRON_SECRET');
  if (cronSecret) {
    const authorization = header(req, 'authorization');
    if (authorization !== `Bearer ${cronSecret}`) {
      res.status(401).json({ error: 'Unauthorized.' });
      return;
    }
  }

  const supabaseUrl =
    envValue('SUPABASE_URL') || envValue('VITE_SUPABASE_URL');
  const supabaseAnonKey =
    envValue('SUPABASE_ANON_KEY') || envValue('VITE_SUPABASE_ANON_KEY');

  if (!supabaseUrl || !supabaseAnonKey) {
    res.status(500).json({
      ok: false,
      error: 'Supabase server environment is not configured.',
    });
    return;
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);

  try {
    // A normal PostgREST query is enough to wake/keep the database active.
    // The anon key + RLS means no private rows are returned.
    const response = await fetch(
      `${supabaseUrl.replace(/\/$/, '')}/rest/v1/families?select=id&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
        cache: 'no-store',
      },
    );

    if (!response.ok) {
      console.warn('[keepalive] Supabase query failed', response.status);
      res.status(502).json({
        ok: false,
        error: `Supabase returned ${response.status}.`,
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    res.status(200).json({
      ok: true,
      service: 'supabase',
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    });
    console.log(
      '[keepalive] Supabase query succeeded',
      response.status,
      `${Date.now() - startedAt}ms`,
    );
  } catch (error) {
    console.warn(
      '[keepalive] Supabase request unavailable',
      error instanceof Error ? error.name : 'unknown',
    );
    res.status(502).json({
      ok: false,
      error: 'Supabase keep-alive request failed.',
      checkedAt: new Date().toISOString(),
    });
  } finally {
    clearTimeout(timer);
  }
}
