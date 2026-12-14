"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  Zap
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface JobSummary {
  id: string;
  name: string;
  status: string;
  totalQueued: number;
  totalCompleted: number;
  totalFailed: number;
  rateLimitPerSecond: number;
  createdAt: string;
  _count: { tasks: number; records: number; deadLetters: number };
}

export default function ControlPlanePage() {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("Example Domain Crawl");
  const [seedUrls, setSeedUrls] = useState("https://example.com");
  const [maxDepth, setMaxDepth] = useState(1);
  const [maxPages, setMaxPages] = useState(25);
  const [rateLimit, setRateLimit] = useState(2);
  const [followSelector, setFollowSelector] = useState("a[href]");

  async function fetchJobs() {
    try {
      const res = await fetch(`${API_URL}/api/jobs`, { cache: "no-store" });
      if (!res.ok) throw new Error(`API returned ${res.status}`);
      const data = (await res.json()) as { jobs: JobSummary[] };
      setJobs(data.jobs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load jobs");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchJobs();
    const timer = setInterval(() => void fetchJobs(), 4000);
    return () => clearInterval(timer);
  }, []);

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const urls = seedUrls
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch(`${API_URL}/api/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          seedUrls: urls,
          maxDepth: Number(maxDepth),
          maxPages: Number(maxPages),
          rateLimitPerSecond: Number(rateLimit),
          followLinksSelector: followSelector || undefined,
          extractSelectors: { title: "title", heading: "h1" }
        })
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Failed with ${res.status}`);
      await fetchJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create job");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-emerald-400">
            <Zap className="h-5 w-5" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold uppercase tracking-widest">
              CrawlForge Control Plane
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
            Distributed Crawl &amp; Enrichment Orchestrator
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            SSRF Guard + Token Bucket Active
          </span>
          <button
            type="button"
            onClick={() => void fetchJobs()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-white"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="mb-6 rounded-lg border border-red-800 bg-red-950/60 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        <section
          aria-labelledby="launch-heading"
          className="rounded-xl border border-slate-800 bg-[#0e1223] p-6 lg:col-span-5"
        >
          <h2 id="launch-heading" className="text-lg font-semibold text-slate-50">
            Launch Crawl Job
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Dispatches DAG tasks to Redis/BullMQ workers with distributed per-domain rate limiting.
          </p>

          <form onSubmit={handleCreateJob} className="mt-5 space-y-4">
            <div>
              <label htmlFor="job-name" className="block text-xs font-medium text-slate-300">
                Job Name
              </label>
              <input
                id="job-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="seed-urls" className="block text-xs font-medium text-slate-300">
                Seed URLs (one per line)
              </label>
              <textarea
                id="seed-urls"
                rows={3}
                required
                value={seedUrls}
                onChange={(e) => setSeedUrls(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="max-depth" className="block text-xs font-medium text-slate-300">
                  Max Depth
                </label>
                <input
                  id="max-depth"
                  type="number"
                  min={0}
                  max={5}
                  value={maxDepth}
                  onChange={(e) => setMaxDepth(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="max-pages" className="block text-xs font-medium text-slate-300">
                  Max Pages
                </label>
                <input
                  id="max-pages"
                  type="number"
                  min={1}
                  max={5000}
                  value={maxPages}
                  onChange={(e) => setMaxPages(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="rate-limit" className="block text-xs font-medium text-slate-300">
                  Req / sec
                </label>
                <input
                  id="rate-limit"
                  type="number"
                  step="0.5"
                  min={0.5}
                  max={50}
                  value={rateLimit}
                  onChange={(e) => setRateLimit(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="follow-selector" className="block text-xs font-medium text-slate-300">
                Link Discovery Selector
              </label>
              <input
                id="follow-selector"
                type="text"
                value={followSelector}
                onChange={(e) => setFollowSelector(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              {submitting ? "Enqueuing..." : "Start Distributed Job"}
            </button>
          </form>
        </section>

        <section
          aria-labelledby="jobs-heading"
          className="rounded-xl border border-slate-800 bg-[#0e1223] p-6 lg:col-span-7"
        >
          <div className="flex items-center justify-between">
            <h2 id="jobs-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-50">
              <Database className="h-5 w-5 text-slate-400" aria-hidden="true" />
              Orchestrated Jobs
            </h2>
            <span className="font-mono text-xs text-slate-400">{jobs.length} total</span>
          </div>

          <div className="mt-4 space-y-3">
            {loading ? (
              <p className="py-8 text-center text-sm text-slate-400">Loading jobs...</p>
            ) : jobs.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">
                No jobs yet. Launch a crawl job on the left to watch live worker telemetry.
              </p>
            ) : (
              jobs.map((job) => (
                <Link
                  key={job.id}
                  href={`/jobs/${job.id}`}
                  className="block cursor-pointer rounded-lg border border-slate-800 bg-slate-950/70 p-4 transition hover:border-slate-600"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100">{job.name}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-xs font-medium ${
                        job.status === "RUNNING"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : job.status === "PAUSED"
                            ? "bg-amber-500/15 text-amber-400"
                            : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                      {job._count.records} records · {job.totalCompleted}/{job.totalQueued} tasks ·{" "}
                      {job._count.deadLetters} DLQ
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      Inspect <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              ))
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
