// Data layer for Yearbook. Handlers import the exported functions and
// never contain raw SQL.
//
// The real client talks to Netlify Database (managed Postgres) through
// @netlify/database. Tests inject an in-memory mock by setting
// globalThis.__MOCK_DB__ to an object implementing the same three
// functions; the mock reuses the validators and the stats helper
// exported here so both paths enforce exactly the same rules.
import { getDatabase } from '@netlify/database';

export const CATEGORIES = ['Travel', 'Work', 'Family', 'Health', 'Fun', 'Learning'];
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function err(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// Postgres unique-violation (23505) surfaces differently per driver:
// node-postgres and the Neon HTTP driver set e.code, but a gateway in
// front may mask it, so match the code, the constraint name, and the
// message text (including a nested cause).
export function isUniqueViolation(e) {
  if (!e) return false;
  const msg =
    String(e.message || '') + ' ' + String((e.cause && e.cause.message) || '');
  return (
    e.code === '23505' ||
    /23505/.test(msg) ||
    /duplicate key/i.test(msg) ||
    /unique constraint/i.test(msg) ||
    (typeof e.constraint === 'string' && /pkey|_key$/i.test(e.constraint))
  );
}

export function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function isStringLen(v, min, max) {
  return typeof v === 'string' && v.trim().length >= min && v.trim().length <= max;
}

export function validateRecapInput(body) {
  const errors = [];
  if (!body || typeof body !== 'object') return ['Request body must be a JSON object.'];
  if (!isStringLen(body.owner_name, 1, 40)) errors.push('owner_name must be 1-40 characters.');
  return errors;
}

export function validateMomentInput(body) {
  const errors = [];
  if (!body || typeof body !== 'object') return ['Request body must be a JSON object.'];
  if (!isStringLen(body.title, 1, 120)) errors.push('title must be 1-120 characters.');
  if (!Number.isInteger(body.month) || body.month < 1 || body.month > 12) {
    errors.push('month must be an integer between 1 and 12.');
  }
  if (!CATEGORIES.includes(body.category)) {
    errors.push('category must be one of: ' + CATEGORIES.join(', ') + '.');
  }
  if (body.note !== undefined && body.note !== null && (typeof body.note !== 'string' || body.note.length > 500)) {
    errors.push('note must be a string of at most 500 characters.');
  }
  return errors;
}

export function createRecapId() {
  let id = '';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length];
  return id;
}

// Stats for one recap, computed from its moments. Shared by the real
// client and the test mock so both agree on ties: busiest month is the
// smallest month on a tie, top category is the first in CATEGORIES
// order on a tie; both are null when there are no moments.
export function computeRecapStats(moments) {
  const byCategory = {};
  for (const c of CATEGORIES) byCategory[c] = 0;
  const byMonth = {};
  for (const m of moments) {
    byCategory[m.category] += 1;
    byMonth[m.month] = (byMonth[m.month] || 0) + 1;
  }
  let busiestMonth = null;
  let busiestCount = 0;
  for (let month = 1; month <= 12; month++) {
    if ((byMonth[month] || 0) > busiestCount) {
      busiestCount = byMonth[month];
      busiestMonth = month;
    }
  }
  let topCategory = null;
  let topCount = 0;
  for (const c of CATEGORIES) {
    if (byCategory[c] > topCount) {
      topCount = byCategory[c];
      topCategory = c;
    }
  }
  return { total: moments.length, byCategory, busiestMonth, topCategory };
}

function toRecap(row) {
  return {
    id: row.id,
    owner_name: row.owner_name,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function toMoment(row) {
  return {
    id: Number(row.id),
    recap_id: row.recap_id,
    title: row.title,
    month: Number(row.month),
    category: row.category,
    note: row.note || '',
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

let cachedDb = null;
function getDb() {
  if (!cachedDb) cachedDb = getDatabase();
  return cachedDb;
}

// Real client: Netlify Database (Postgres). The tables are created by
// netlify/database/migrations/20261206000000_create_yearbook.sql.
const realClient = {
  async createRecap(input) {
    const errors = validateRecapInput(input);
    if (errors.length > 0) throw err(400, errors.join(' '));
    const db = getDb();
    for (let attempt = 0; attempt < 5; attempt++) {
      const id = createRecapId();
      try {
        const rows = await db.sql`INSERT INTO recaps (id, owner_name) VALUES (${id}, ${input.owner_name.trim()}) RETURNING id, owner_name, created_at`;
        return toRecap(rows[0]);
      } catch (e) {
        if (isUniqueViolation(e)) continue;
        throw e;
      }
    }
    throw err(500, 'Could not create a recap. Please try again.');
  },

  async addMoment(input) {
    const errors = validateMomentInput(input);
    if (errors.length > 0) throw err(400, errors.join(' '));
    const db = getDb();
    const found = await db.sql`SELECT id FROM recaps WHERE id = ${input.recapId}`;
    if (found.length === 0) throw err(404, 'Recap not found.');
    const note = input.note === undefined || input.note === null ? '' : input.note;
    const rows = await db.sql`INSERT INTO moments (recap_id, title, month, category, note) VALUES (${input.recapId}, ${input.title.trim()}, ${input.month}, ${input.category}, ${note}) RETURNING id, recap_id, title, month, category, note, created_at`;
    return toMoment(rows[0]);
  },

  async getRecap(input) {
    const db = getDb();
    const recapRows = await db.sql`SELECT id, owner_name, created_at FROM recaps WHERE id = ${input.recapId}`;
    if (recapRows.length === 0) return null;
    const momentRows = await db.sql`SELECT id, recap_id, title, month, category, note, created_at FROM moments WHERE recap_id = ${input.recapId} ORDER BY month ASC, created_at ASC, id ASC`;
    const moments = momentRows.map(toMoment);
    return { recap: toRecap(recapRows[0]), moments, stats: computeRecapStats(moments) };
  },
};

function getClient() {
  if (globalThis.__MOCK_DB__) return globalThis.__MOCK_DB__;
  return realClient;
}

export async function createRecap(input) {
  return getClient().createRecap(input);
}

export async function addMoment(input) {
  return getClient().addMoment(input);
}

export async function getRecap(input) {
  return getClient().getRecap(input);
}
