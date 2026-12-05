# Yearbook

**One-line description:** Build your 2026 recap from real moments and share it with one link.

**Theme:** Year in review

**Primitive:** Netlify Database

## How the app uses Netlify

Yearbook is a static single page app with a small server API built entirely on Netlify Functions and Netlify Database. The recap lives in managed Postgres: a recaps table holds each recap (an 8-character share id plus the owner name), and a moments table holds every moment (title, month, category, note) linked to its recap with a foreign key, so deleting a recap removes its moments too. Two functions power the app: recaps.js creates a recap with a random share id and serves a recap with its moments and stats, and moments.js adds a moment with strict server-side validation and returns 404 for an unknown recap. The stats (total moments, moments per category, busiest month, top category) are computed from the database rows, so every visitor with the share link sees the same story. A migration in netlify/database/migrations creates both tables and the recap index, and the @netlify/database package in package.json is what provisions the database on deploy. Each function declares its own route with config.path, so the frontend calls plain /api/recaps and /api/recaps/:id/moments.
