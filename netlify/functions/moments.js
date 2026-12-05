import { addMoment, jsonResponse } from './db.js';

function pathParts(req) {
  return new URL(req.url).pathname.split('/').filter(Boolean);
}

export default async (req) => {
  try {
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed.' }, 405);
    }
    const parts = pathParts(req);
    // parts is ['api', 'recaps', '<id>', 'moments']
    if (parts.length !== 4 || parts[3] !== 'moments') {
      return jsonResponse({ error: 'Not found.' }, 404);
    }
    let body;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: 'Request body must be valid JSON.' }, 400);
    }
    const moment = await addMoment({ ...body, recapId: parts[2] });
    return jsonResponse({ moment });
  } catch (e) {
    return jsonResponse({ error: e.message || 'Internal error.' }, e.status || 500);
  }
};

export const config = { path: '/api/recaps/*/moments' };
