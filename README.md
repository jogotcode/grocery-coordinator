# Grocery Coordinator

A household shares one list of what it needs.
So far this is the API; the web app is added next.

## Run it

Needs Node 22.12 or newer. No database to install for development.

```sh
npm install
npm run dev        # http://127.0.0.1:3000, data kept in .data/
npm test
npm run typecheck
```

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
