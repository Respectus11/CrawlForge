import * as cheerio from "cheerio";
import { fetch } from "undici";
import { Queue, type Job } from "bullmq";
import type { Redis } from "ioredis";
import { prisma } from "@crawlforge/db";
import {
  assertSafeCrawlUrl,
  computeContentHash,
  type TaskPayload,
  type TelemetryEvent
} from "@crawlforge/shared";
import { acquireDomainToken } from "./rateLimiter.js";
import {
  getCircuitState,
  recordDomainFailure,
  recordDomainSuccess
} from "./circuitBreaker.js";

const allowPrivateTargets = process.env.ALLOW_PRIVATE_NETWORK_TARGETS === "true";
const MAX_REDIRECTS = 5;

async function safeFetch(
  initialUrl: string,
  allowPrivate: boolean
): Promise<Awaited<ReturnType<typeof fetch>>> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafeCrawlUrl(currentUrl, allowPrivate);
    const res = await fetch(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "user-agent": "CrawlForgeBot/0.1 (+https://github.com/Respectus11)" }
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        return res;
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return res;
  }
  throw new Error(`Exceeded maximum redirects (${MAX_REDIRECTS}) for ${initialUrl}`);
}

async function emit(pub: Redis, event: TelemetryEvent): Promise<void> {
  await pub.publish(`crawlforge:telemetry:${event.jobId}`, JSON.stringify(event));
}

export async function processCrawlTask(
  bullJob: Job<TaskPayload>,
  redis: Redis,
  pub: Redis,
  queue: Queue<TaskPayload>
): Promise<void> {
  const payload = bullJob.data;
  const startedAt = Date.now();

  const parentJob = await prisma.crawlJob.findUnique({ where: { id: payload.jobId } });
  if (!parentJob || parentJob.status === "PAUSED") {
    return;
  }

  await prisma.crawlTask.update({
    where: { id: payload.taskId },
    data: { status: "ACTIVE", attempts: { increment: 1 } }
  });

  await emit(pub, {
    jobId: payload.jobId,
    type: "TASK_STARTED",
    taskId: payload.taskId,
    domain: payload.domain,
    url: payload.url,
    message: `Fetching ${payload.url}`,
    timestamp: new Date().toISOString()
  });

  const circuitState = await getCircuitState(redis, payload.domain);
  if (circuitState === "OPEN") {
    throw new Error(`Circuit breaker OPEN for ${payload.domain}`);
  }

  const token = await acquireDomainToken(redis, payload.domain, payload.rateLimitPerSecond);
  if (!token.allowed) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(token.waitMs, 2000)));
  }

  const response = await safeFetch(payload.url, allowPrivateTargets);

  if (response.status === 429 || response.status >= 500) {
    const { tripped } = await recordDomainFailure(redis, payload.domain);
    if (tripped) {
      await emit(pub, {
        jobId: payload.jobId,
        type: "CIRCUIT_OPENED",
        domain: payload.domain,
        message: `Circuit breaker opened for ${payload.domain} after ${response.status}`,
        timestamp: new Date().toISOString()
      });
    }
    throw new Error(`HTTP ${response.status} from ${payload.url}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  const recovered = await recordDomainSuccess(redis, payload.domain);
  if (recovered) {
    await emit(pub, {
      jobId: payload.jobId,
      type: "CIRCUIT_CLOSED",
      domain: payload.domain,
      message: `Circuit breaker recovered for ${payload.domain}`,
      timestamp: new Date().toISOString()
    });
  }

  const extracted: Record<string, string> = {};
  for (const [field, selector] of Object.entries(payload.extractSelectors)) {
    extracted[field] = $(selector).first().text().trim();
  }

  const contentHash = computeContentHash({ url: payload.url, extracted });

  await prisma.$transaction(async (tx) => {
    await tx.extractedRecord.upsert({
      where: {
        jobId_contentHash: {
          jobId: payload.jobId,
          contentHash
        }
      },
      update: {},
      create: {
        jobId: payload.jobId,
        taskId: payload.taskId,
        url: payload.url,
        domain: payload.domain,
        contentHash,
        data: extracted
      }
    });

    await tx.crawlTask.update({
      where: { id: payload.taskId },
      data: {
        status: "COMPLETED",
        durationMs: Date.now() - startedAt,
        lastError: null
      }
    });

    await tx.crawlJob.update({
      where: { id: payload.jobId },
      data: { totalCompleted: { increment: 1 } }
    });
  });

  if (payload.depth < payload.maxDepth && payload.followLinksSelector) {
    const currentCount = await prisma.crawlTask.count({ where: { jobId: payload.jobId } });
    const remainingBudget = Math.max(0, payload.maxPages - currentCount);

    if (remainingBudget > 0) {
      const candidateUrls = new Set<string>();
      $(payload.followLinksSelector).each((_idx, el) => {
        if (candidateUrls.size >= remainingBudget) return;
        const href = $(el).attr("href");
        if (!href) return;
        try {
          const resolved = new URL(href, payload.url);
          if (resolved.hostname === payload.domain) {
            candidateUrls.add(resolved.toString());
          }
        } catch {
          // Ignore malformed links
        }
      });

      for (const nextUrl of candidateUrls) {
        try {
          await assertSafeCrawlUrl(nextUrl, allowPrivateTargets);
          const created = await prisma.crawlTask.create({
            data: {
              jobId: payload.jobId,
              parentTaskId: payload.taskId,
              url: nextUrl,
              domain: payload.domain,
              depth: payload.depth + 1,
              status: "QUEUED"
            }
          });
          await prisma.crawlJob.update({
            where: { id: payload.jobId },
            data: { totalQueued: { increment: 1 } }
          });
          await queue.add(
            "crawl",
            {
              ...payload,
              taskId: created.id,
              parentTaskId: payload.taskId,
              url: nextUrl,
              depth: payload.depth + 1
            },
            {
              jobId: created.id,
              attempts: payload.maxRetries + 1,
              backoff: { type: "exponential", delay: 1000 }
            }
          );
        } catch {
          // Unique constraint or unsafe URL skipped idempotently
        }
      }
    }
  }

  await emit(pub, {
    jobId: payload.jobId,
    type: "TASK_COMPLETED",
    taskId: payload.taskId,
    domain: payload.domain,
    url: payload.url,
    message: `Extracted ${payload.url} in ${Date.now() - startedAt}ms`,
    timestamp: new Date().toISOString()
  });

  const activeOrQueued = await prisma.crawlTask.count({
    where: { jobId: payload.jobId, status: { in: ["QUEUED", "ACTIVE"] } }
  });
  if (activeOrQueued === 0) {
    await prisma.crawlJob.update({
      where: { id: payload.jobId },
      data: { status: "COMPLETED" }
    });
    await emit(pub, {
      jobId: payload.jobId,
      type: "JOB_COMPLETED",
      message: "All tasks completed",
      timestamp: new Date().toISOString()
    });
  }
}
