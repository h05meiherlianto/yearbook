import { createRecap, getRecap, jsonResponse } from './db.js';

function pathParts(req) {
  return new URL(req.url).pathname.split('/').filter(Boolean);
}

export default async (req) => {
  try {
    const parts = pathParts(req);
    // parts is ['api', 'recaps'] or ['api', 'recaps', '<id>']
    if (parts.length === 2) {
      if (req.method !== 'POST') {
        return jsonResponse({ error: 'Method not allowed.' }, 405);
      }
      let body;
      try {
        body = await req.json();
      } catch {
        return jsonResponse({ error: 'Request body must be valid JSON.' }, 400);
      }
      const recap = await createRecap(body);
      return jsonResponse({ recap });
    }

    if (parts.length === 3) {
      if (req.method !== 'GET') {
        return jsonResponse({ error: 'Method not allowed.' }, 405);
      }
      const result = await getRecap({ recapId: parts[2] });
      if (!result) return jsonResponse({ error: 'Recap not found.' }, 404);
      return jsonResponse(result);
    }

    return jsonResponse({ error: 'Not found.' }, 404);
  } catch (e) {
    return jsonResponse({ error: e.message || 'Internal error.' }, e.status || 500);
  }
};

export const config = { path: ['/api/recaps', '/api/recaps/*'] };
