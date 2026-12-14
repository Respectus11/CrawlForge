"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Download,
  Pause,
  Play,
  Radio,
  RotateCcw
} from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface TelemetryItem {
  type: string;
  message: string;
  timestamp: string;
  domain?: string;
}

interface DeadLetterItem {
  id: string;
  url: string;
  domain: string;
  error: string;
  attempts: number;
  replayed: boolean;
}

interface RecordItem {
  id: string;
  url: string;
  contentHash: string;
  data: Record<string, string>;
  createdAt: string;
}

interface JobDetailResponse {
  job: {
    id: string;
    name: string;
    status: string;
    totalQueued: number;
    totalCompleted: number;
    totalFailed: number;
    rateLimitPerSecond: number;
  };
  deadLetters: DeadLetterItem[];
  queueCounts: Record<string, number>;
}

export default function JobDetailPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [detail, setDetail] = useState<JobDetailResponse | null>(null);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [events, setEvents] = useState<TelemetryItem[]>([]);
  const [streamConnected, setStreamConnected] = useState(false);

  async function loadJob() {
    const [detailRes, recRes] = await Promise.all([
      fetch(`${API_URL}/api/jobs/${id}`, { cache: "no-store" }),
      fetch(`${API_URL}/api/jobs/${id}/records`, { cache: "no-store" })
    ]);
    if (detailRes.ok) {
      setDetail((await detailRes.json()) as JobDetailResponse);
    }
    if (recRes.ok) {
      const body = (await recRes.json()) as { records: RecordItem[] };
      setRecords(body.records);
    }
  }

  useEffect(() => {
    void loadJob();
    const timer = setInterval(() => void loadJob(), 3000);

    const es = new EventSource(`${API_URL}/api/jobs/${id}/stream`);
    es.onopen = () => setStreamConnected(true);
    es.onerror = () => setStreamConnected(false);
    es.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as TelemetryItem;
        setEvents((prev) => [parsed, ...prev].slice(0, 60));
      } catch {
        // Ignore malformed SSE lines
      }
    };

    return () => {
      clearInterval(timer);
      es.close();
    };
  }, [id]);

  async function togglePause() {
    if (!detail) return;
    const action = detail.job.status === "PAUSED" ? "resume" : "pause";
    await fetch(`${API_URL}/api/jobs/${id}/${action}`, { method: "POST" });
    await loadJob();
  }

  async function replayDlq(dlqId: string) {
    await fetch(`${API_URL}/api/dlq/${dlqId}/replay`, { method: "POST" });
    await loadJob();
  }

  if (!detail) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-12 text-sm text-slate-400">
        Loading job telemetry...
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Control Plane
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-slate-50">{detail.job.name}</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-300">
            <Radio
              className={`h-3.5 w-3.5 ${streamConnected ? "text-emerald-400" : "text-slate-500"}`}
              aria-hidden="true"
            />
            {streamConnected ? "SSE Live" : "SSE Reconnecting"}
          </span>

          <button
            type="button"
            onClick={() => void togglePause()}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800"
          >
            {detail.job.status === "PAUSED" ? (
              <>
                <Play className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                Resume Checkpoint
              </>
            ) : (
              <>
                <Pause className="h-4 w-4 text-amber-400" aria-hidden="true" />
                Pause Job
              </>
            )}
          </button>

          <a
            href={`${API_URL}/api/jobs/${id}/records?format=json`}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-500"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export JSON
          </a>

          <a
            href={`${API_URL}/api/jobs/${id}/records?format=csv`}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-100 hover:bg-slate-800"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </a>
        </div>
      </div>

      <section className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-[#0e1223] p-4">
          <p className="text-xs text-slate-400">Status</p>
          <p className="mt-1 font-mono text-lg font-semibold text-slate-100">{detail.job.status}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0e1223] p-4">
          <p className="text-xs text-slate-400">Tasks Completed</p>
          <p className="mt-1 font-mono text-lg font-semibold text-emerald-400">
            {detail.job.totalCompleted} / {detail.job.totalQueued}
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0e1223] p-4">
          <p className="text-xs text-slate-400">Deduplicated Records</p>
          <p className="mt-1 font-mono text-lg font-semibold text-slate-100">{records.length}</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-[#0e1223] p-4">
          <p className="text-xs text-slate-400">Dead-Letter Queue</p>
          <p className="mt-1 font-mono text-lg font-semibold text-red-400">
            {detail.deadLetters.length}
          </p>
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-800 bg-[#0e1223] p-5">
          <h2 className="text-base font-semibold text-slate-50">Live Worker Telemetry</h2>
          <div className="mt-3 max-h-80 space-y-2 overflow-y-auto font-mono text-xs">
            {events.length === 0 ? (
              <p className="text-slate-500">Waiting for worker events...</p>
            ) : (
              events.map((ev, i) => (
                <div
                  key={`${ev.timestamp}-${i}`}
                  className="rounded border border-slate-800/80 bg-slate-950/70 px-3 py-2"
                >
                  <span className="text-emerald-400">[{ev.type}]</span>{" "}
                  <span className="text-slate-300">{ev.message}</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-[#0e1223] p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-50">
            <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
            Dead-Letter Queue
          </h2>
          <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
            {detail.deadLetters.length === 0 ? (
              <p className="text-xs text-slate-500">No dead-lettered tasks.</p>
            ) : (
              detail.deadLetters.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded border border-slate-800 bg-slate-950/70 p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-slate-200">{item.url}</p>
                    <p className="mt-1 text-red-400">{item.error}</p>
                  </div>
                  <button
                    type="button"
                    disabled={item.replayed}
                    onClick={() => void replayDlq(item.id)}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.replayed ? "Replayed" : "Replay"}
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="mt-8 rounded-xl border border-slate-800 bg-[#0e1223] p-5">
        <h2 className="text-base font-semibold text-slate-50">Extracted Records</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-4">URL</th>
                <th className="py-2 pr-4">Content Hash</th>
                <th className="py-2">Extracted Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {records.map((rec) => (
                <tr key={rec.id}>
                  <td className="max-w-xs truncate py-2.5 pr-4 text-slate-200">{rec.url}</td>
                  <td className="py-2.5 pr-4 text-slate-400">{rec.contentHash.slice(0, 12)}...</td>
                  <td className="py-2.5 text-emerald-300">{JSON.stringify(rec.data)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
