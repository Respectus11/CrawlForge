import type { Redis } from "ioredis";

const TOKEN_BUCKET_LUA = `
local key = KEYS[1]
local rate = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local now = tonumber(ARGV[3])

local bucket = redis.call("HMGET", key, "tokens", "last_refill")
local tokens = tonumber(bucket[1])
local last_refill = tonumber(bucket[2])

if tokens == nil then
  tokens = capacity
  last_refill = now
else
  local elapsed = math.max(0, (now - last_refill) / 1000.0)
  tokens = math.min(capacity, tokens + elapsed * rate)
  last_refill = now
end

if tokens >= 1.0 then
  tokens = tokens - 1.0
  redis.call("HMSET", key, "tokens", tokens, "last_refill", last_refill)
  redis.call("PEXPIRE", key, 60000)
  return {1, 0}
else
  local wait_ms = math.ceil(((1.0 - tokens) / rate) * 1000)
  redis.call("HMSET", key, "tokens", tokens, "last_refill", last_refill)
  redis.call("PEXPIRE", key, 60000)
  return {0, wait_ms}
end
`;

export async function acquireDomainToken(
  redis: Redis,
  domain: string,
  ratePerSecond: number
): Promise<{ allowed: boolean; waitMs: number }> {
  const key = `crawlforge:ratelimit:${domain}`;
  const capacity = Math.max(1, Math.ceil(ratePerSecond));
  const result = (await redis.eval(
    TOKEN_BUCKET_LUA,
    1,
    key,
    String(ratePerSecond),
    String(capacity),
    String(Date.now())
  )) as [number, number];

  return {
    allowed: result[0] === 1,
    waitMs: result[1] ?? 500
  };
}
