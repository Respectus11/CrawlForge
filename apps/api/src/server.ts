import Fastify from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { prisma } from "@crawlforge/db";
import {
  CreateJobInputSchema,
  assertSafeCrawlUrl,
  type TaskPayload
} from "@crawlforge/shared";
import { Redis } from "ioredis";
import { crawlQueue, enqueueCrawlTask, publishTelemetry, redis } from "./queue.js";
import { apiRequestDuration, jobsCreatedCounter, metricsRegistry } from "./metrics.js";

const allowPrivateTargets = process.env.ALLOW_PRIVATE_NETWORK_TARGETS === "true";

export async function buildServer() {
  const app = Fastify({ logger: true });

  await app.register(helmet);
  await app.register(cors, {
    origin: process.env.CORS_ORIGIN ?? "http://localhost:3000"
  });

  app.addHook("onResponse", (request, reply, done) => {
    const route = request.routeOptions?.url ?? request.url;
    apiRequestDuration.observe(
      { method: request.method, route, status: String(reply.statusCode) },
      reply.elapsedTime
    );
    done();
  });

  app.get("/health", async () => {
    await prisma.$queryRaw`SELECT 1`;
    await redis.ping();
    return { status: "ok", timestamp: new Date().toISOString() };
  });

  app.get("/metrics", async (_request, reply) => {
    reply.header("Content-Type", metricsRegistry.contentType);
    return metricsRegistry.metrics();
  });

  app.get("/api/jobs", async () => {
    const jobs = await prisma.crawlJob.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        _count: {
          select: { tasks: true, records: true, deadLetters: true }
        }
      }
    });
    return { jobs };
  });

  app.post("/api/jobs", async (request, reply) => {
    const parsed = CreateJobInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "Invalid request", details: parsed.error.flatten() });
    }
    const input = parsed.data;

    const validatedUrls: URL[] = [];
    for (const rawUrl of input.seedUrls) {
      try {
        validatedUrls.push(await assertSafeCrawlUrl(rawUrl, allowPrivateTargets));
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : "Unsafe seed URL"
        });
      }
    }

    const { job, tasks } = await prisma.$transaction(async (tx) => {
      const createdJob = await tx.crawlJob.create({
        data: {
          name: input.name,
          status: "RUNNING",
          seedUrls: input.seedUrls,
          maxDepth: input.maxDepth,
          maxPages: input.maxPages,
          rateLimitPerSecond: input.rateLimitPerSecond,
          maxRetries: input.maxRetries,
          followLinksSelector: input.followLinksSelector,
          extractSelectors: input.extractSelectors,
          totalQueued: validatedUrls.length
        }
      });

      const createdTasks = await Promise.all(
        validatedUrls.map((u) =>
          tx.crawlTask.create({
            data: {
              jobId: createdJob.id,
              url: u.toString(),
              domain: u.hostname,
              depth: 0,
              status: "QUEUED"
            }
          })
        )
      );

      return { job: createdJob, tasks: createdTasks };
    });

    for (const task of tasks) {
      const payload: TaskPayload = {
        taskId: task.id,
        jobId: job.id,
        parentTaskId: null,
        url: task.url,
        domain: task.domain,
        depth: 0,
        maxDepth: job.maxDepth,
        maxPages: job.maxPages,
        rateLimitPerSecond: job.rateLimitPerSecond,
        maxRetries: job.maxRetries,
        followLinksSelector: job.followLinksSelector ?? undefined,
        extractSelectors: input.extractSelectors
      };
      await enqueueCrawlTask(payload);
      await publishTelemetry({
        jobId: job.id,
        type: "TASK_QUEUED",
        taskId: task.id,
        domain: task.domain,
        url: task.url,
        message: `Queued seed URL ${task.url}`,
        timestamp: new Date().toISOString()
      });
    }

    jobsCreatedCounter.inc();
    return reply.code(201).send({ job });
  });

  app.get<{ Params: { id: string } }>("/api/jobs/:id", async (request, reply) => {
    const job = await prisma.crawlJob.findUnique({
      where: { id: request.params.id },
      include: {
        _count: { select: { tasks: true, records: true, deadLetters: true } }
      }
    });
    if (!job) {
      return reply.code(404).send({ error: "Job not found" });
    }

    const [tasks, deadLetters, queueCounts] = await Promise.all([
      prisma.crawlTask.findMany({
        where: { jobId: job.id },
        orderBy: { updatedAt: "desc" },
        take: 100
      }),
      prisma.deadLetterTask.findMany({
        where: { jobId: job.id },
        orderBy: { createdAt: "desc" },
        take: 50
      }),
      crawlQueue.getJobCounts("waiting", "active", "delayed", "failed")
    ]);

    return { job, tasks, deadLetters, queueCounts };
  });

  app.post<{ Params: { id: string } }>("/api/jobs/:id/pause", async (request, reply) => {
    const job = await prisma.crawlJob.update({
      where: { id: request.params.id },
      data: { status: "PAUSED" }
    });
    await publishTelemetry({
      jobId: job.id,
      type: "JOB_PAUSED",
      message: "Job paused by operator",
      timestamp: new Date().toISOString()
    });
    return reply.send({ job });
  });

  app.post<{ Params: { id: string } }>("/api/jobs/:id/resume", async (request, reply) => {
    const job = await prisma.crawlJob.update({
      where: { id: request.params.id },
      data: { status: "RUNNING" }
    });
    const pendingTasks = await prisma.crawlTask.findMany({
      where: { jobId: job.id, status: "QUEUED" }
    });
    const selectors = (job.extractSelectors ?? {}) as Record<string, string>;
    for (const task of pendingTasks) {
      await enqueueCrawlTask({
        taskId: task.id,
        jobId: job.id,
        parentTaskId: task.parentTaskId,
        url: task.url,
        domain: task.domain,
        depth: task.depth,
        maxDepth: job.maxDepth,
        maxPages: job.maxPages,
        rateLimitPerSecond: job.rateLimitPerSecond,
        maxRetries: job.maxRetries,
        followLinksSelector: job.followLinksSelector ?? undefined,
        extractSelectors: selectors
      });
    }
    await publishTelemetry({
      jobId: job.id,
      type: "JOB_RESUMED",
      message: `Job resumed with ${pendingTasks.length} checkpointed tasks`,
      timestamp: new Date().toISOString()
    });
    return reply.send({ job, requeued: pendingTasks.length });
  });

  app.get<{ Params: { id: string }; Querystring: { format?: string } }>(
    "/api/jobs/:id/records",
    async (request, reply) => {
      const records = await prisma.extractedRecord.findMany({
        where: { jobId: request.params.id },
        orderBy: { createdAt: "desc" },
        take: 200
      });

      if (request.query.format === "json") {
        reply.header("Content-Disposition", `attachment; filename="job-${request.params.id}.json"`);
        return records;
      }

      if (request.query.format === "csv") {
        const escapeCsv = (val: unknown): string => {
          const raw = typeof val === "string" ? val : JSON.stringify(val ?? "");
          const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
          return `"${safe.replace(/"/g, '""')}"`;
        };
        const header = ["id", "url", "domain", "contentHash", "data", "createdAt"].join(",");
        const rows = records.map((r) =>
          [
            escapeCsv(r.id),
            escapeCsv(r.url),
            escapeCsv(r.domain),
            escapeCsv(r.contentHash),
            escapeCsv(r.data),
            escapeCsv(r.createdAt.toISOString())
          ].join(",")
        );
        reply.header("Content-Type", "text/csv; charset=utf-8");
        reply.header("Content-Disposition", `attachment; filename="job-${request.params.id}.csv"`);
        return [header, ...rows].join("\n");
      }

      return { records };
    }
  );

  app.post<{ Params: { dlqId: string } }>("/api/dlq/:dlqId/replay", async (request, reply) => {
    const dlq = await prisma.deadLetterTask.findUnique({
      where: { id: request.params.dlqId },
      include: { job: true, task: true }
    });
    if (!dlq) {
      return reply.code(404).send({ error: "Dead-letter entry not found" });
    }

    await prisma.$transaction([
      prisma.deadLetterTask.update({
        where: { id: dlq.id },
        data: { replayed: true }
      }),
      prisma.crawlTask.update({
        where: { id: dlq.taskId },
        data: { status: "QUEUED", lastError: null }
      })
    ]);

    const selectors = (dlq.job.extractSelectors ?? {}) as Record<string, string>;
    await enqueueCrawlTask({
      taskId: dlq.task.id,
      jobId: dlq.jobId,
      parentTaskId: dlq.task.parentTaskId,
      url: dlq.url,
      domain: dlq.domain,
      depth: dlq.task.depth,
      maxDepth: dlq.job.maxDepth,
      maxPages: dlq.job.maxPages,
      rateLimitPerSecond: dlq.job.rateLimitPerSecond,
      maxRetries: dlq.job.maxRetries,
      followLinksSelector: dlq.job.followLinksSelector ?? undefined,
      extractSelectors: selectors
    });

    await publishTelemetry({
      jobId: dlq.jobId,
      type: "TASK_QUEUED",
      taskId: dlq.taskId,
      domain: dlq.domain,
      url: dlq.url,
      message: `Replayed DLQ task for ${dlq.url}`,
      timestamp: new Date().toISOString()
    });

    return { replayed: true, taskId: dlq.taskId };
  });

  app.get<{ Params: { id: string } }>("/api/jobs/:id/stream", async (request, reply) => {
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive"
    });

    const subscriber = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null
    });
    const channel = `crawlforge:telemetry:${request.params.id}`;
    await subscriber.subscribe(channel);

    const onMessage = (_chan: string, message: string) => {
      reply.raw.write(`data: ${message}\n\n`);
    };
    subscriber.on("message", onMessage);

    const keepAlive = setInterval(() => {
      reply.raw.write(`: ping\n\n`);
    }, 15000);

    request.raw.on("close", () => {
      clearInterval(keepAlive);
      subscriber.off("message", onMessage);
      void subscriber.quit();
    });

    return reply;
  });

  return app;
}
