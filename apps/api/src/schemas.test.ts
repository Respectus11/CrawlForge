import { describe, expect, it } from "vitest";
import { CreateJobInputSchema } from "@crawlforge/shared";

describe("CreateJobInputSchema", () => {
  it("validates a well-formed crawl job payload", () => {
    const parsed = CreateJobInputSchema.safeParse({
      name: "Docs Crawl",
      seedUrls: ["https://example.com"],
      maxDepth: 2,
      maxPages: 100,
      rateLimitPerSecond: 5
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects empty seedUrls and out-of-bounds depth", () => {
    const parsed = CreateJobInputSchema.safeParse({
      name: "Bad Job",
      seedUrls: [],
      maxDepth: 10
    });
    expect(parsed.success).toBe(false);
  });
});
