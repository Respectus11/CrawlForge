import { describe, expect, it, vi } from "vitest";
import type { Redis } from "ioredis";
import { acquireDomainToken } from "./rateLimiter.js";

describe("acquireDomainToken", () => {
  it("returns allowed=true when Lua token bucket grants a token", async () => {
    const redis = {
      eval: vi.fn(async () => [1, 0])
    } as unknown as Redis;

    const result = await acquireDomainToken(redis, "example.com", 5);
    expect(result).toEqual({ allowed: true, waitMs: 0 });
  });

  it("returns allowed=false and waitMs when bucket is exhausted", async () => {
    const redis = {
      eval: vi.fn(async () => [0, 350])
    } as unknown as Redis;

    const result = await acquireDomainToken(redis, "example.com", 2);
    expect(result).toEqual({ allowed: false, waitMs: 350 });
  });
});
