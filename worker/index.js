'use strict';

const KV_KEY = 'domingo:v1';
const MAX_BYTES = 5 * 1024 * 1024;
const enc = new TextEncoder();

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

async function verifySecret(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const [aBuf, bBuf] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(provided)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(aBuf, bBuf);
  }
  const a = new Uint8Array(aBuf);
  const b = new Uint8Array(bBuf);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function bearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

async function readBoundedJson(request) {
  const lenHeader = request.headers.get('Content-Length');
  if (lenHeader) {
    const len = Number(lenHeader);
    if (Number.isFinite(len) && len > MAX_BYTES) return { error: 'too_large' };
  }
  if (!request.body) return { error: 'invalid_json' };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel();
        return { error: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    return { error: 'invalid_json' };
  }
  if (!total) return { error: 'invalid_json' };
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(merged);
    return { value: JSON.parse(text) };
  } catch {
    return { error: 'invalid_json' };
  }
}

function validState(data) {
  return Boolean(
    data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      data.version === 1 &&
      Number.isSafeInteger(data.payment) &&
      data.payment > 0 &&
      Number.isSafeInteger(data.gas) &&
      data.gas >= 0 &&
      Array.isArray(data.goals) &&
      Array.isArray(data.events)
  );
}

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path === '/api/health') {
    if (method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    return json({ ok: true, configured: Boolean(env.SYNC_KEY && env.DOMINGO_KV) });
  }

  if (path !== '/api/sync') {
    return json({ error: 'not_found' }, 404);
  }

  if (!env.SYNC_KEY || !env.DOMINGO_KV) {
    return json(
      {
        error: 'not_configured',
        message: 'Configura SYNC_KEY y DOMINGO_KV en Cloudflare Workers.',
      },
      503
    );
  }

  const token = bearerToken(request);
  const authorized = await verifySecret(token, env.SYNC_KEY);
  if (!authorized) {
    return json({ error: 'unauthorized', message: 'Clave de respaldo incorrecta.' }, 401);
  }

  if (method === 'GET') {
    const cur = await env.DOMINGO_KV.get(KV_KEY, 'json');
    if (!cur) return json({ exists: false });
    return json({
      exists: true,
      rev: cur.rev,
      updatedAt: cur.updatedAt,
      eventsCount: cur.eventsCount,
      goalsCount: cur.goalsCount,
      data: cur.data,
    });
  }

  if (method === 'PUT') {
    const parsed = await readBoundedJson(request);
    if (parsed.error === 'too_large') {
      return json({ error: 'too_large', message: 'El respaldo supera el límite de 5 MB.' }, 413);
    }
    if (parsed.error || !parsed.value || typeof parsed.value !== 'object') {
      return json({ error: 'invalid_json', message: 'JSON inválido.' }, 400);
    }
    const { data, baseRev, force } = parsed.value;
    if (!validState(data)) {
      return json({ error: 'invalid_data', message: 'Los datos de Domingo no son válidos.' }, 400);
    }

    const cur = await env.DOMINGO_KV.get(KV_KEY, 'json');
    if (cur && !force && baseRev !== cur.rev) {
      return json(
        {
          error: 'conflict',
          current: {
            rev: cur.rev,
            updatedAt: cur.updatedAt,
            eventsCount: cur.eventsCount,
            goalsCount: cur.goalsCount,
          },
        },
        409
      );
    }

    const envelope = {
      rev: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      eventsCount: data.events.length,
      goalsCount: data.goals.length,
      data,
    };
    await env.DOMINGO_KV.put(KV_KEY, JSON.stringify(envelope));
    console.log(
      JSON.stringify({
        event: 'sync_put',
        rev: envelope.rev,
        eventsCount: envelope.eventsCount,
        goalsCount: envelope.goalsCount,
      })
    );
    return json({
      ok: true,
      rev: envelope.rev,
      updatedAt: envelope.updatedAt,
      eventsCount: envelope.eventsCount,
      goalsCount: envelope.goalsCount,
    });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

export default {
  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }
      if (env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }
      return new Response('Not found', { status: 404 });
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'worker_error',
          path: url.pathname,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return json({ error: 'internal_error' }, 500);
    }
  },
};
