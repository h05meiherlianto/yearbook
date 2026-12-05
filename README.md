# Yearbook

Your 2026, bound in one page.

Yearbook turns a year into a story. Create a recap with your name, add moments month by month, and share the whole recap with one link. Anyone with the link can read the story; only the creator can add moments.

## Structure

```
yearbook/
  netlify.toml                 Build config: publish "public", functions "netlify/functions",
                               redirect /api/* to /.netlify/functions/:splat
  package.json                 ESM package, dependency @netlify/database
  public/
    index.html                 Single page UI: start screen and recap view
    styles.css                 Warm, book-like styling
    app.js                     Frontend logic (fetch calls to /api/*, share link, timeline)
  netlify/functions/
    db.js                      Data layer (real Postgres client + validators + stats + jsonResponse)
    recaps.js                  POST /api/recaps (create), GET /api/recaps/:id (read)
    moments.js                 POST /api/recaps/:id/moments (add a moment)
  netlify/database/migrations/
    20261206000000_create_yearbook.sql   recaps + moments tables
  test-local.mjs               Local test suite (mock database, no network)
```

## How it works

- State lives in Netlify Database (managed Postgres), in two tables: `recaps` (id, owner_name, created_at) and `moments` (id, recap_id, title, month, category, note, created_at). A recap id is 8 random lowercase letters and digits, so the share link is short and unguessable.
- `POST /api/recaps` validates owner_name (1-40 chars) on the server and returns the new recap with its id.
- `POST /api/recaps/:id/moments` validates every field on the server: title 1-120 chars, month an integer 1-12, category one of Travel, Work, Family, Health, Fun, Learning, note at most 500 chars and optional. It returns 404 for an unknown recap.
- `GET /api/recaps/:id` returns the recap, its moments ordered by month then creation time, and stats: total moments, moments per category, busiest month, and top category. Unknown recaps return 404.
- A recap opened from a share link (`/?recap=<id>`) loads read-only; the browser that created the recap keeps an owner flag in sessionStorage and can keep adding moments.
- Handlers never contain raw SQL. All database access goes through `netlify/functions/db.js`, which returns the real Postgres client on Netlify or the injected mock in tests.

## Run locally

```bash
npm install
npx netlify dev
```

Then open http://localhost:8888. `netlify dev` serves the static site and the functions together, with the database working locally once it is linked.

Without the Netlify CLI, serve the frontend only:

```bash
python3 -m http.server 8000 --directory public
```

Note: the API calls will fail in that mode, because there are no functions running. Use `netlify dev` for the full app.

## Tests

```bash
node test-local.mjs
```

The suite injects an in-memory mock database, calls each handler with real Request objects, and checks: valid and invalid recap creation, recap id format, empty recap stats, unknown recap (404), valid and invalid moments, moment on an unknown recap (404), moment ordering, stats (busiest month, top category, per-category counts), method not allowed, and the static page serving. It exits non-zero on any failure.
