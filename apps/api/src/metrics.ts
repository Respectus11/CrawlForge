import { Registry, Counter, Histogram, collectDefaultMetrics } from "prom-client";

export const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry });

export const jobsCreatedCounter = new Counter({
  name: "crawlforge_jobs_created_total",
  help: "Total crawl jobs created",
  registers: [metricsRegistry]
});

export const apiRequestDuration = new Histogram({
  name: "crawlforge_api_request_duration_ms",
  help: "API request latency in milliseconds",
  labelNames: ["method", "route", "status"],
  buckets: [5, 15, 30, 50, 100, 250, 500, 1000],
  registers: [metricsRegistry]
});
