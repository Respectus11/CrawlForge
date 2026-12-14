import { z } from "zod";

export const JobStatusSchema = z.enum([
  "PENDING",
  "RUNNING",
  "PAUSED",
  "COMPLETED",
  "FAILED"
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const TaskStatusSchema = z.enum([
  "QUEUED",
  "ACTIVE",
  "COMPLETED",
  "FAILED",
  "DEAD_LETTER"
]);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const CircuitStateSchema = z.enum(["CLOSED", "OPEN", "HALF_OPEN"]);
export type CircuitState = z.infer<typeof CircuitStateSchema>;

export const CreateJobInputSchema = z.object({
  name: z.string().trim().min(2).max(120),
  seedUrls: z.array(z.string().url()).min(1).max(50),
  maxDepth: z.number().int().min(0).max(5).default(1),
  maxPages: z.number().int().min(1).max(5000).default(100),
  rateLimitPerSecond: z.number().min(0.5).max(50).default(2),
  maxRetries: z.number().int().min(0).max(8).default(3),
  followLinksSelector: z.string().trim().max(200).optional(),
  extractSelectors: z
    .record(z.string().min(1).max(64), z.string().min(1).max(200))
    .default({ title: "title", heading: "h1" })
});
export type CreateJobInput = z.infer<typeof CreateJobInputSchema>;

export const TaskPayloadSchema = z.object({
  taskId: z.string().uuid(),
  jobId: z.string().uuid(),
  parentTaskId: z.string().uuid().nullable(),
  url: z.string().url(),
  domain: z.string().min(1),
  depth: z.number().int().min(0),
  maxDepth: z.number().int().min(0),
  maxPages: z.number().int().min(1),
  rateLimitPerSecond: z.number().positive(),
  maxRetries: z.number().int().min(0),
  followLinksSelector: z.string().optional(),
  extractSelectors: z.record(z.string(), z.string())
});
export type TaskPayload = z.infer<typeof TaskPayloadSchema>;

export const TelemetryEventSchema = z.object({
  jobId: z.string().uuid(),
  type: z.enum([
    "TASK_QUEUED",
    "TASK_STARTED",
    "TASK_COMPLETED",
    "TASK_RETRIED",
    "TASK_DEAD_LETTER",
    "CIRCUIT_OPENED",
    "CIRCUIT_CLOSED",
    "JOB_PAUSED",
    "JOB_RESUMED",
    "JOB_COMPLETED"
  ]),
  taskId: z.string().uuid().optional(),
  domain: z.string().optional(),
  url: z.string().optional(),
  message: z.string(),
  timestamp: z.string().datetime()
});
export type TelemetryEvent = z.infer<typeof TelemetryEventSchema>;
