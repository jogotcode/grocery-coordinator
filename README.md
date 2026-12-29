# Grocery Coordinator

A household shares one list of what it needs.
Members sign up in the web app, start a household, and invite others with a code or link.

## Run it

Needs Node 22.12 or newer. No database to install for development.

```sh
npm install
npm run dev          # API on http://127.0.0.1:3000, data kept in .data/
npm run dev:client   # in a second terminal: web app on http://localhost:5173
```

To try the built app on port 3000 instead, run `npm run build`, then `npm run dev`.

## Checks

```sh
npm test             # API tests
npm run typecheck
npm run build && npm run test:e2e   # browser tests, in the installed Google Chrome
```

The browser tests start their own server on port 3100 with an empty in-memory database.

The tests of the Postgres adapter are skipped unless `TEST_DATABASE_URL` points to a Postgres database they may write to.

## Try-out build (no server)

`npm run build:tryout` writes a static site to `dist/tryout`, for GitHub Pages or any file host, under any path.
It has the real screens with a sample list, kept in the browser of that one device: no accounts, no sharing.
`npm run test:tryout` builds it and runs its browser tests.

## Production

```sh
npm ci
npm run build
NODE_ENV=production DATABASE_URL=postgres://... npm start
```

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. Required in production. |
| `PORT` | Port to listen on (default 3000). |
| `NODE_ENV` | `production` requires Postgres, marks the session cookie Secure and listens on all addresses. |
| `TRUST_PROXY` | `1` behind a single hosting proxy, so rate limits see the visitor's address. |
| `DISABLE_RATE_LIMIT` | `1` turns rate limits off, for browser tests. Ignored in production. |

The tables are created when the server starts.
