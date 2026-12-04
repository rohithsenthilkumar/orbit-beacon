# ArachNITT

This is the code for **ArachNITT**, the order tracking system at Orbit Express.

You have been hired as their first DevOps engineer. Read `TASK.md` for what you need to do. The full task document has the story, the rules and how we grade.

## What is in here

```
services/
  api/        Node + Express API 
  worker/     Node worker, picks up new orders from a Redis list
  frontend/   Small static site 
TASK.md       Your checklist
```

## How it works

1. The frontend calls the API (`/api/orders`).
2. The API saves the order in Postgres and pushes an event into the Redis list `order_events`.
3. The worker takes the event from Redis and updates the order in Postgres.

Postgres needs its tables created first. The SQL files are in `services/api/migrations/`.

## Running parts locally (without Docker)

You need Node 18+, Postgres and Redis running on your machine.

```bash
cd services/api && npm install && npm run migrate && npm start
cd services/worker && npm install && npm start
cd services/frontend && npm run build && npm start
```

The API listens on port 3000 and the frontend on 8080.

## Your repo

Fork this repo and start working... Put your GitHub username in your `/version` endpoint, as the task asks.

Good luck... Continue weaving..

---

## L1.5: Image Size Limits & Optimization

| Service | Unoptimized (`node:20` single-stage) | Optimized (Multi-stage Alpine) | Size Limit |
|---------|--------------------------------------|--------------------------------|------------|
| `api` | ~1.1 GB | ~140–155 MB *(verify locally)* | **≤ 170 MB** |
| `worker` | ~1.1 GB | ~135–150 MB *(verify locally)* | **≤ 170 MB** |
| `frontend` | ~1.1 GB (if served with Node) | ~45–55 MB *(verify locally)* | **≤ 65 MB** |

*(To record your exact local measurements, run `docker compose build && docker images` and update the "Optimized" column.)*

### Why the size dropped
1. **Pinned Alpine base images (`node:20.18-alpine3.20`, `nginxinc/nginx-unprivileged:1.27-alpine3.20`):** Alpine Linux is ~5 MB compared to ~300+ MB for Debian/Ubuntu-based `node:20`.
2. **Multi-stage builds:** Build tools, npm caches, and `build.js` stay in Stage 1 and are discarded; Stage 2 only copies runtime files.
3. **`npm ci --omit=dev`:** Excludes development dependencies from `node_modules`.
4. **`.dockerignore`:** Keeps local `node_modules`, `test/`, `.env*`, and `.git` out of the Docker build context.
5. **Frontend serves with Nginx, not Node:** Stage 2 of `frontend` drops Node completely (~130+ MB) and only ships static HTML/CSS/JS on top of `nginx-unprivileged:alpine`.

