import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  vus: 20,
  duration: "30s",
  thresholds: {
    http_req_duration: ["p(95)<150"],
    http_req_failed: ["rate<0.01"]
  }
};

const BASE_URL = __ENV.API_URL || "http://localhost:4000";

export default function () {
  const health = http.get(`${BASE_URL}/health`);
  check(health, { "health 200": (r) => r.status === 200 });

  const jobs = http.get(`${BASE_URL}/api/jobs`);
  check(jobs, { "jobs 200": (r) => r.status === 200 });

  sleep(0.2);
}
