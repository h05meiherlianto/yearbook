// Local tests for Yearbook handlers. Uses an in-memory mock database
// injected via globalThis.__MOCK_DB__, so no network or Netlify
// account is needed. The mock reuses the validators and the stats
// helper from db.js, so it enforces exactly the same rules as the
// real Postgres client. Exits non-zero on any failure.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  err, validateRecapInput, validateMomentInput, createRecapId, computeRecapStats,
} from './netlify/functions/db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

let failures = 0;
let total = 0;
function check(name, cond, extra = '') {
  total++;
  if (cond) {
    console.log('PASS: ' + name);
  } else {
    failures++;
    console.log('FAIL: ' + name + (extra ? ' :: ' + extra : ''));
  }
}

// In-memory mock database implementing the same three functions as
// the real client in db.js, with the same validation and errors.
function createMockDb() {
  let recaps = new Map();
  let moments = [];
  let nextMomentId = 1;
  return {
    async createRecap(input) {
      const errors = validateRecapInput(input);
      if (errors.length > 0) throw err(400, errors.join(' '));
      let id = createRecapId();
      while (recaps.has(id)) id = createRecapId();
      const recap = { id, owner_name: input.owner_name.trim(), created_at: new Date().toISOString() };
      recaps.set(id, recap);
      return { ...recap };
    },
    async addMoment(input) {
      const errors = validateMomentInput(input);
      if (errors.length > 0) throw err(400, errors.join(' '));
      if (!recaps.has(input.recapId)) throw err(404, 'Recap not found.');
      const moment = {
        id: nextMomentId++,
        recap_id: input.recapId,
        title: input.title.trim(),
        month: input.month,
        category: input.category,
        note: input.note === undefined || input.note === null ? '' : input.note,
        created_at: new Date().toISOString(),
      };
      moments.push(moment);
      return { ...moment };
    },
    async getRecap(input) {
      const recap = recaps.get(input.recapId);
      if (!recap) return null;
      const list = moments
        .filter((m) => m.recap_id === input.recapId)
        .sort((a, b) => a.month - b.month || new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
        .map((m) => ({ ...m }));
      return { recap: { ...recap }, moments: list, stats: computeRecapStats(list) };
    },
    _clear() { recaps = new Map(); moments = []; nextMomentId = 1; },
  };
}

globalThis.__MOCK_DB__ = createMockDb();

const recapsHandler = (await import('./netlify/functions/recaps.js')).default;
const momentsHandler = (await import('./netlify/functions/moments.js')).default;

function postJson(path, body) {
  return new Request('http://localhost' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// 1. POST a valid recap
let res = await recapsHandler(postJson('/api/recaps', { owner_name: 'Alex' }));
let data = await res.json();
check('POST valid recap returns 200', res.status === 200, 'status=' + res.status);
check('POST recap id is 8 lowercase letters/digits', /^[a-z0-9]{8}$/.test(data.recap?.id || ''), JSON.stringify(data));
check('POST recap keeps owner_name', data.recap?.owner_name === 'Alex', JSON.stringify(data));
const recapId = data.recap?.id;

// 2. A second recap gets a different id
res = await recapsHandler(postJson('/api/recaps', { owner_name: 'Maya' }));
data = await res.json();
check('POST second recap returns 200', res.status === 200, 'status=' + res.status);
check('POST second recap id differs from first', data.recap?.id && data.recap.id !== recapId, JSON.stringify(data));
const recapId2 = data.recap?.id;

// 3. POST invalid recaps (each rule)
const invalidRecaps = [
  [{ owner_name: '' }, 'empty owner_name'],
  [{ owner_name: 'A'.repeat(41) }, 'owner_name 41 chars'],
  [{}, 'missing owner_name'],
  [{ owner_name: 123 }, 'owner_name not a string'],
];
for (const [body, label] of invalidRecaps) {
  res = await recapsHandler(postJson('/api/recaps', body));
  check('POST invalid recap (' + label + ') returns 400', res.status === 400, 'status=' + res.status);
}
res = await recapsHandler(new Request('http://localhost/api/recaps', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json',
}));
check('POST recap with invalid JSON returns 400', res.status === 400, 'status=' + res.status);

// 4. GET an empty recap
res = await recapsHandler(new Request('http://localhost/api/recaps/' + recapId));
data = await res.json();
check('GET empty recap returns 200', res.status === 200, 'status=' + res.status);
check('GET empty recap returns the recap', data.recap?.id === recapId && data.recap?.owner_name === 'Alex', JSON.stringify(data));
check('GET empty recap moments is empty', Array.isArray(data.moments) && data.moments.length === 0, JSON.stringify(data));
check('GET empty recap stats total is 0', data.stats?.total === 0, JSON.stringify(data));
check('GET empty recap stats byCategory all zero', data.stats?.byCategory && Object.values(data.stats.byCategory).every((v) => v === 0), JSON.stringify(data));
check('GET empty recap busiestMonth is null', data.stats?.busiestMonth === null, JSON.stringify(data));
check('GET empty recap topCategory is null', data.stats?.topCategory === null, JSON.stringify(data));

// 5. GET an unknown recap
res = await recapsHandler(new Request('http://localhost/api/recaps/doesnotexist'));
check('GET unknown recap returns 404', res.status === 404, 'status=' + res.status);

// 6. POST a valid moment with a note
res = await momentsHandler(postJson('/api/recaps/' + recapId + '/moments', {
  title: 'Hiked Mount Rinjani', month: 3, category: 'Travel', note: 'Three days, two summits.',
}));
data = await res.json();
check('POST valid moment returns 200', res.status === 200, 'status=' + res.status);
check('POST moment returns id 1 and recap id', data.moment?.id === 1 && data.moment?.recap_id === recapId, JSON.stringify(data));
check('POST moment keeps title, month, category, note', data.moment?.title === 'Hiked Mount Rinjani' && data.moment?.month === 3 && data.moment?.category === 'Travel' && data.moment?.note === 'Three days, two summits.', JSON.stringify(data));

// 7. POST a valid moment without a note (note defaults to empty)
res = await momentsHandler(postJson('/api/recaps/' + recapId + '/moments', {
  title: 'Shipped the new dashboard', month: 3, category: 'Work',
}));
data = await res.json();
check('POST moment without note returns 200', res.status === 200, 'status=' + res.status);
check('POST moment without note defaults note to empty string', data.moment?.note === '', JSON.stringify(data));

// 8. POST a valid moment in another month and category
res = await momentsHandler(postJson('/api/recaps/' + recapId + '/moments', {
  title: 'Learned to surf', month: 6, category: 'Fun', note: '',
}));
data = await res.json();
check('POST third moment returns 200', res.status === 200, 'status=' + res.status);
check('POST third moment returns id 3', data.moment?.id === 3, JSON.stringify(data));

// 9. POST invalid moments (each rule)
const invalidMoments = [
  [{ title: '', month: 3, category: 'Travel' }, 'empty title'],
  [{ title: 'T'.repeat(121), month: 3, category: 'Travel' }, 'title 121 chars'],
  [{ title: 'Trip', month: 0, category: 'Travel' }, 'month 0'],
  [{ title: 'Trip', month: 13, category: 'Travel' }, 'month 13'],
  [{ title: 'Trip', month: 6.5, category: 'Travel' }, 'month 6.5'],
  [{ title: 'Trip', month: '3', category: 'Travel' }, 'month string'],
  [{ title: 'Trip', month: 3, category: 'Other' }, 'bad category'],
  [{ title: 'Trip', month: 3, category: 'Travel', note: 'N'.repeat(501) }, 'note 501 chars'],
  [{ month: 3, category: 'Travel' }, 'missing title'],
  [{ title: 'Trip', category: 'Travel' }, 'missing month'],
];
for (const [body, label] of invalidMoments) {
  res = await momentsHandler(postJson('/api/recaps/' + recapId + '/moments', body));
  check('POST invalid moment (' + label + ') returns 400', res.status === 400, 'status=' + res.status);
}
res = await momentsHandler(new Request('http://localhost/api/recaps/' + recapId + '/moments', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json',
}));
check('POST moment with invalid JSON returns 400', res.status === 400, 'status=' + res.status);

// 10. POST a moment on an unknown recap
res = await momentsHandler(postJson('/api/recaps/doesnotexist/moments', {
  title: 'Trip', month: 3, category: 'Travel',
}));
check('POST moment on unknown recap returns 404', res.status === 404, 'status=' + res.status);

// 11. GET the recap with moments: order and stats
res = await recapsHandler(new Request('http://localhost/api/recaps/' + recapId));
data = await res.json();
check('GET recap returns 3 moments', Array.isArray(data.moments) && data.moments.length === 3, JSON.stringify(data));
check('GET recap moments ordered by month', data.moments?.[0]?.month === 3 && data.moments?.[2]?.month === 6, JSON.stringify(data));
check('GET recap moments in month order keep creation order', data.moments?.[0]?.title === 'Hiked Mount Rinjani' && data.moments?.[1]?.title === 'Shipped the new dashboard', JSON.stringify(data));
check('GET recap stats total is 3', data.stats?.total === 3, JSON.stringify(data));
check('GET recap stats byCategory counts', data.stats?.byCategory?.Travel === 1 && data.stats?.byCategory?.Work === 1 && data.stats?.byCategory?.Fun === 1 && data.stats?.byCategory?.Family === 0, JSON.stringify(data));
check('GET recap stats busiestMonth is 3', data.stats?.busiestMonth === 3, JSON.stringify(data));
check('GET recap stats topCategory is Travel (tie, first in order)', data.stats?.topCategory === 'Travel', JSON.stringify(data));

// 12. The second recap is still empty and independent
res = await recapsHandler(new Request('http://localhost/api/recaps/' + recapId2));
data = await res.json();
check('GET second recap is still empty', data.stats?.total === 0 && data.moments?.length === 0, JSON.stringify(data));

// 13. Method not allowed
res = await recapsHandler(new Request('http://localhost/api/recaps'));
check('GET /api/recaps without id returns 405', res.status === 405, 'status=' + res.status);
res = await recapsHandler(new Request('http://localhost/api/recaps/' + recapId, { method: 'POST', body: '{}' }));
check('POST /api/recaps/:id returns 405', res.status === 405, 'status=' + res.status);
res = await momentsHandler(new Request('http://localhost/api/recaps/' + recapId + '/moments'));
check('GET /api/recaps/:id/moments returns 405', res.status === 405, 'status=' + res.status);

// 14. Static server: public files return HTTP 200
const server = http.createServer(async (req, rsp) => {
  try {
    const file = req.url === '/' ? 'index.html' : req.url.slice(1);
    const body = await readFile(join(__dirname, 'public', file));
    const type = file.endsWith('.css') ? 'text/css' : file.endsWith('.js') ? 'text/javascript' : 'text/html';
    rsp.writeHead(200, { 'content-type': type });
    rsp.end(body);
  } catch {
    rsp.writeHead(404);
    rsp.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const pageRes = await fetch(`http://127.0.0.1:${port}/index.html`);
const pageText = await pageRes.text();
check('Static server index.html returns 200', pageRes.status === 200, 'status=' + pageRes.status);
check('index.html contains Yearbook title', pageText.includes('Yearbook'));
check('index.html contains tagline', pageText.includes('Your 2026, bound in one page.'));
check('index.html has create and open forms', pageText.includes('Create my recap') && pageText.includes('Open recap'));
const appRes = await fetch(`http://127.0.0.1:${port}/app.js`);
check('Static server app.js returns 200', appRes.status === 200, 'status=' + appRes.status);
const cssRes = await fetch(`http://127.0.0.1:${port}/styles.css`);
check('Static server styles.css returns 200', cssRes.status === 200, 'status=' + cssRes.status);
server.close();

console.log(failures === 0 ? `ALL TESTS PASSED (${total}/${total})` : failures + ' TEST(S) FAILED out of ' + total);
process.exit(failures === 0 ? 0 : 1);
