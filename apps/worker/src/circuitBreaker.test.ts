import { describe, expect, it, vi } from "vitest";
import type { Redis } from "ioredis";
import {
  getCircuitState,
  recordDomainFailure,
  recordDomainSuccess
} from "./circuitBreaker.js";

function createMockRedis() {
  const hashes = new Map<string, Map<string, string>>();
  return {
    hgetall: vi.fn(async (key: string) => {
      const map = hashes.get(key);
      return map ? Object.fromEntries(map.entries()) : {};
    }),
    hget: vi.fn(async (key: string, field: string) => hashes.get(key)?.get(field) ?? null),
    hset: vi.fn(async (key: string, fieldOrObj: string | Record<string, string>, val?: string) => {
      const map = hashes.get(key) ?? new Map<string, string>();
      if (typeof fieldOrObj === "string" && val !== undefined) {
        map.set(fieldOrObj, val);
      } else if (typeof fieldOrObj === "object") {
        for (const [k, v] of Object.entries(fieldOrObj)) {
          map.set(k, v);
        }
      }
      hashes.set(key, map);
      return 1;
    }),
    hincrby: vi.fn(async (key: string, field: string, inc: number) => {
      const map = hashes.get(key) ?? new Map<string, string>();
      const next = Number(map.get(field) ?? 0) + inc;
      map.set(field, String(next));
      hashes.set(key, map);
      return next;
    }),
    pexpire: vi.fn(async () => 1),
    del: vi.fn(async (key: string) => {
      hashes.delete(key);
      return 1;
    })
  } as unknown as Redis;
}

describe("per-domain circuit breaker", () => {
  it("opens after 5 consecutive failures and resets on success", async () => {
    const redis = createMockRedis();
    expect(await getCircuitState(redis, "example.com")).toBe("CLOSED");

    for (let i = 1; i <= 4; i++) {
      const res = await recordDomainFailure(redis, "example.com");
      expect(res.tripped).toBe(false);
    }

    const fifth = await recordDomainFailure(redis, "example.com");
    expect(fifth.tripped).toBe(true);
    expect(await getCircuitState(redis, "example.com")).toBe("OPEN");

    const recovered = await recordDomainSuccess(redis, "example.com");
    expect(recovered).toBe(true);
    expect(await getCircuitState(redis, "example.com")).toBe("CLOSED");
  });
});
