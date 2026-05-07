# Docs clone

Layout: **`frontend/`** (Vite + TypeScript + nginx in Docker) and **`backend/`** (Spring Boot + JDBC + Flyway).

## Docker

```bash
docker compose up --build
```

- **Frontend:** http://localhost:3000 (nginx proxies `/health` and `/v1/*` to the backend)
- **Sign in / Sign up:** http://localhost:3000/login (or http://localhost:5173/login in Vite dev)
- **App (protected):** http://localhost:3000/home — the SPA checks **`GET /v1/auth/me`** (with `X-Dev-User-Id` after login); `/` redirects to `/home` or `/login`.
- **Backend:** http://localhost:8080
- **Postgres:** localhost:5432 · **Redis:** localhost:6379 (reserved for future scaling) · **Collab (Yjs):** localhost:1234

Flyway runs migrations on backend startup (`backend/src/main/resources/db/migration/V1__init.sql`).

### Smoke test

```bash
curl -s http://localhost:8080/health
curl -s http://localhost:8080/v1/documents
curl -s -X POST http://localhost:8080/v1/documents \
  -H 'Content-Type: application/json' \
  -d '{"title":"Hello"}'
curl -s http://localhost:8080/v1/documents
```

Auth: **`POST /v1/auth/register`** and **`POST /v1/auth/login`** return a **JWT**; the UI stores it and sends **`Authorization: Bearer …`** on API calls (and to the collab WebSocket as `?token=`). Passwords are hashed with BCrypt.

The seeded dev user (`dev@local.test`) has **no password** until you set one in the DB; register a new account to sign in through the UI.

## Local dev

**PostgreSQL must be running on `localhost:5432` before the backend starts.** Flyway and JDBC connect at startup; if nothing is listening you will see:

`Connection to localhost:5432 refused`

**Terminal 1 — start only the database** (from the **repo root**, not `backend/`):

```bash
cd /path/to/GoogleClone   # your clone root, where docker-compose.yml lives
docker compose up -d postgres
```

Wait until Postgres is healthy (`docker compose ps`). Optional: `redis` is only needed later for Yjs.

**Terminal 2 — backend** (requires [Maven](https://maven.apache.org/) or your IDE):

```bash
cd backend
mvn spring-boot:run
```

Terminal 3 — frontend:

```bash
cd frontend && npm install && npm run dev
```

Vite proxies `/health` and `/v1` to `http://localhost:8080`.

**Terminal 4 — real-time editing (Yjs + WebSocket):**

```bash
cd collab-server && npm install && npm start
```

Uses the same **`JWT_SECRET`** as Spring and **`DATABASE_URL`** (default `postgresql://postgres:postgres@localhost:5432/docs`) so **invite links** (`?share=…`) can be verified for WebSocket access. The editor uses **`ws://<host>:1234/<documentId>?token=<jwt>`** or **`?token=<raw share token>`** (override collab URL with `VITE_COLLAB_WS` when building the frontend). Use **Invite** on a document to copy a link; open it in another browser (or incognito) to collaborate in the same Yjs room.

## Backend module

- Java 21, Spring Boot 3.4
- `GET /health`, `GET /v1/auth/me`, `GET/POST /v1/documents`, `POST /v1/auth/login`, `POST /v1/auth/register`
