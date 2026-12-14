import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { prisma } from "@crawlforge/db";
import type { TaskPayload } from "@crawlforge/shared";
import { processCrawlTask } from "./processor.js";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
const pub = new Redis(redisUrl, { maxRetriesPerRequest: null });
const queue = new Queue<TaskPayload>("crawl-tasks", { connection });

const concurrency = Number(process.env.WORKER_CONCURRENCY ?? 5);

const worker = new Worker<TaskPayload>(
  "crawl-tasks",
  async (job) => {
    await processCrawlTask(job, connection, pub, queue);
  },
  { connection, concurrency }
);

worker.on("failed", async (job, err) => {
  if (!job) return;
  const payload = job.data;
  const maxAttempts = job.opts.attempts ?? 1;
  const isFinal = job.attemptsMade >= maxAttempts;

  await prisma.crawlTask.update({
    where: { id: payload.taskId },
    data: {
      status: isFinal ? "DEAD_LETTER" : "FAILED",
      lastError: err.message
    }
  });

  if (isFinal) {
    await prisma.$transaction([
      prisma.deadLetterTask.create({
        data: {
          jobId: payload.jobId,
          taskId: payload.taskId,
          url: payload.url,
          domain: payload.domain,
          error: err.message,
          attempts: job.attemptsMade
        }
      }),
      prisma.crawlJob.update({
        where: { id: payload.jobId },
        data: { totalFailed: { increment: 1 } }
      })
    ]);

    await pub.publish(
      `crawlforge:telemetry:${payload.jobId}`,
      JSON.stringify({
        jobId: payload.jobId,
        type: "TASK_DEAD_LETTER",
        taskId: payload.taskId,
        domain: payload.domain,
        url: payload.url,
        message: `Moved to DLQ after ${job.attemptsMade} attempts: ${err.message}`,
        timestamp: new Date().toISOString()
      })
    );
  }
});

async function shutdown() {
  await worker.close();
  await queue.close();
  await pub.quit();
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
console.log(`CrawlForge worker running with concurrency=${concurrency}`);
