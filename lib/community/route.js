// Route wrapper: consistent JSON errors, no-store caching, one place for logging.
import { jsonResponse } from './errors.js';

export function withCommunityHandler(fn) {
  return async (request, context) => {
    try {
      const response = await fn(request, context);
      if (response && typeof response === 'object' && 'headers' in response) return response;
      return new Response(JSON.stringify(response ?? { ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    } catch (error) {
      return jsonResponse(error);
    }
  };
}

export async function readJson(request) {
  try {
    const text = await request.text();
    if (!text) return {};
    return JSON.parse(text);
  } catch (error) {
    return {};
  }
}
