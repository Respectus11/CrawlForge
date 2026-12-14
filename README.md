# CrawlForge — Distributed Fault-Tolerant Crawl & Enrichment Orchestrator

A production-grade TypeScript monorepo for orchestrating multi-worker web extraction pipelines with PostgreSQL checkpointing, Redis/BullMQ distributed queues, atomic per-domain token-bucket rate limiting, circuit breakers, SSRF redirect protection, Prometheus + Grafana observability, and a real-time Next.js SSE control plane.

## Architecture

```mermaid
flowchart LR
    UI["Next.js Control Plane\n(SSE Live Telemetry + DLQ Replay)"] -->|REST / SSE| API["Fastify API Gateway\n(Zod + Helmet + Prisma + Prometheus)"]
    API --> PG[("PostgreSQL 16\nJobs, DAG Tasks, Dedupe, DLQ")]
    API --> REDIS[("Redis 7\nBullMQ + Lua Token Bucket + Pub/Sub")]
    REDIS --> W1["Worker Replica 1\n(Circuit Breaker + SSRF Safe Fetch)"]
    REDIS --> WN["Worker Replica N\n(Cheerio + SHA-256 Dedupe)"]
    W1 & WN --> PG
    API & W1 & WN --> PROM["Prometheus + Grafana"]
```

## Key Engineering Highlights

- **Distributed Per-Domain Token Bucket (Redis Lua):** Atomic `HMGET`/`HMSET` Lua script enforces requests-per-second limits across all horizontally scaled worker replicas.
- **Per-Domain Circuit Breaker:** Automatically trips to `OPEN` after consecutive `429`/`5xx` responses and transitions through `HALF_OPEN` after cooldown.
- **Checkpoint Recovery & DAG Task Spawning:** Parent/child task graph persisted in PostgreSQL (`CrawlTask.parentTaskId`), allowing graceful `pause`/`resume` without losing progress.
- **Idempotent Content Deduplication:** Canonical SHA-256 `contentHash` with a composite unique index `(jobId, contentHash)` prevents duplicate records under concurrent retries.
- **Dead-Letter Queue (DLQ) & Replay:** Exhausted tasks are captured in `DeadLetterTask` with error context and can be replayed with one click in the UI.
- **SSRF & Redirect-Hop Protection:** Validates seed URLs, discovered child links, and manual HTTP redirect hops against reserved/private/cloud-metadata IP ranges (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`, etc.).
- **Safe JSON & CSV Export:** Formula-injection-safe CSV export (`=`, `+`, `-`, `@` neutralized) and JSON export.

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Verifies PostgreSQL and Redis connectivity |
| `GET` | `/metrics` | Exposes Prometheus metrics |
| `GET` | `/api/jobs` | Lists orchestrated jobs with task/record/DLQ counts |
| `POST` | `/api/jobs` | Validates & enqueues a new distributed crawl job |
| `GET` | `/api/jobs/:id` | Returns job state, tasks, DLQ items, and BullMQ counts |
| `POST` | `/api/jobs/:id/pause` | Pauses job execution |
| `POST` | `/api/jobs/:id/resume` | Resumes from PostgreSQL checkpoints |
| `GET` | `/api/jobs/:id/stream` | SSE stream of live Redis Pub/Sub worker events |
| `GET` | `/api/jobs/:id/records` | Returns extracted records (`?format=json` or `?format=csv`) |
| `POST` | `/api/dlq/:dlqId/replay` | Re-queues a dead-lettered task |

## Quickstart

### 1. Full Stack with Docker Compose (Recommended)

```bash
cp .env.example .env
docker compose up --build -d --scale worker=3
```

Run database schema push once Postgres is healthy:

```bash
pnpm install
pnpm --filter @crawlforge/db push
```

- **Control Plane UI:** `http://localhost:3000`
- **Fastify API & Metrics:** `http://localhost:4000/metrics`
- **Prometheus:** `http://localhost:9090`
- **Grafana:** `http://localhost:3001` (`admin` / `admin`)

### 2. Local Development

```bash
docker compose up -d postgres redis prometheus grafana
pnpm install
pnpm --filter @crawlforge/db generate
pnpm --filter @crawlforge/db push
pnpm dev
```

## Testing & Load Benchmarks

```bash
pnpm typecheck
pnpm test
k6 run tests/load/api-throughput.js
```
