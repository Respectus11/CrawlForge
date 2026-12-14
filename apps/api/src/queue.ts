import { Queue } from "bullmq";
import { Redis } from "ioredis";
import type { TaskPayload, TelemetryEvent } from "@crawlforge/shared";

const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";

export const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
export const pubClient = new Redis(redisUrl, { maxRetriesPerRequest: null });

export const crawlQueue = new Queue<TaskPayload>("crawl-tasks", {
  connection: redis,
  defaultJobOptions: {
    removeOnComplete: 500,
    removeOnFail: 1000
  }
});

export async function enqueueCrawlTask(payload: TaskPayload): Promise<void> {
  await crawlQueue.add("crawl", payload, {
    jobId: payload.taskId,
    attempts: payload.maxRetries + 1,
    backoff: {
      type: "exponential",
      delay: 1000
    }
  });
}

export async function publishTelemetry(event: TelemetryEvent): Promise<void> {
  await pubClient.publish(`crawlforge:telemetry:${event.jobId}`, JSON.stringify(event));
}
