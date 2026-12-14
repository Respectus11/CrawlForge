import { describe, expect, it } from "vitest";
import { assertSafeCrawlUrl, computeContentHash, isReservedIp } from "./index.js";

describe("SSRF guard", () => {
  it("blocks private and metadata IPv4 ranges", () => {
    expect(isReservedIp("127.0.0.1")).toBe(true);
    expect(isReservedIp("10.0.0.5")).toBe(true);
    expect(isReservedIp("169.254.169.254")).toBe(true);
    expect(isReservedIp("192.168.1.1")).toBe(true);
    expect(isReservedIp("93.184.216.34")).toBe(false);
  });

  it("rejects non-http schemes and localhost by default", async () => {
    await expect(assertSafeCrawlUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertSafeCrawlUrl("http://localhost:4000")).rejects.toThrow();
  });
});

describe("computeContentHash", () => {
  it("produces identical SHA-256 hashes regardless of key order", () => {
    const a = computeContentHash({ title: "Hello", url: "https://example.com" });
    const b = computeContentHash({ url: "https://example.com", title: "Hello" });
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });
});
