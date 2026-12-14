import { describe, expect, it, vi } from "vitest";

vi.mock("@crawlforge/db", () => ({
  prisma: {
    $queryRaw: vi.fn(async () => [1]),
    crawlJob: { findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null) },
    $transaction: vi.fn()
  }
}));

vi.mock("./queue.js", () => ({
  redis: { ping: vi.fn(async () => "PONG") },
  crawlQueue: { getJobCounts: vi.fn(async () => ({})) },
  enqueueCrawlTask: vi.fn(async () => undefined),
  publishTelemetry: vi.fn(async () => undefined)
}));

import { buildServer } from "./server.js";

describe("Fastify API server", () => {
  it("blocks SSRF seed URLs on POST /api/jobs", async () => {
    const app = await buildServer();

    const res = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: {
        name: "SSRF Probe",
        seedUrls: ["http://169.254.169.254/latest/meta-data/"]
      }
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/Blocked reserved IP/);
    await app.close();
  });

  it("rejects invalid job payloads with 400", async () => {
    const app = await buildServer();

    const res = await app.inject({
      method: "POST",
      url: "/api/jobs",
      payload: { name: "x", seedUrls: [] }
    });

    expect(res.statusCode).toBe(400);
    await app.close();
  });

  it("exposes Prometheus metrics at GET /metrics", async () => {
    const app = await buildServer();

    const res = await app.inject({ method: "GET", url: "/metrics" });

    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("crawlforge_jobs_created_total");
    await app.close();
  });
});
