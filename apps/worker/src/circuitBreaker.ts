import type { Redis } from "ioredis";
import type { CircuitState } from "@crawlforge/shared";

const FAILURE_THRESHOLD = 5;
const COOLDOWN_MS = 30_000;

export async function getCircuitState(redis: Redis, domain: string): Promise<CircuitState> {
  const key = `crawlforge:circuit:${domain}`;
  const data = await redis.hgetall(key);
  if (!data.state) return "CLOSED";

  if (data.state === "OPEN") {
    const openedAt = Number(data.openedAt ?? 0);
    if (Date.now() - openedAt >= COOLDOWN_MS) {
      await redis.hset(key, "state", "HALF_OPEN");
      return "HALF_OPEN";
    }
    return "OPEN";
  }

  return data.state as CircuitState;
}

export async function recordDomainSuccess(redis: Redis, domain: string): Promise<boolean> {
  const key = `crawlforge:circuit:${domain}`;
  const prevState = await redis.hget(key, "state");
  await redis.del(key);
  return prevState === "OPEN" || prevState === "HALF_OPEN";
}

export async function recordDomainFailure(
  redis: Redis,
  domain: string
): Promise<{ tripped: boolean; failures: number }> {
  const key = `crawlforge:circuit:${domain}`;
  const failures = await redis.hincrby(key, "failures", 1);
  await redis.pexpire(key, COOLDOWN_MS * 4);

  if (failures >= FAILURE_THRESHOLD) {
    await redis.hset(key, {
      state: "OPEN",
      openedAt: String(Date.now())
    });
    return { tripped: true, failures };
  }

  return { tripped: false, failures };
}
