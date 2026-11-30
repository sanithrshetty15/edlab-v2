// Loads every admin route against the stubbed API and fails on any console error or page error.
import { execFile, spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const execFileAsync = promisify(execFile);
const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = "/tmp/opencode/smoke-stubdist";
const PORT = 4184;
const BASE = `http://localhost:${PORT}`;
const API = "https://api.stub.test";
const viteBin = path.join(frontendDir, "node_modules", ".bin", "vite");
const ROUTES = [
  "/app/dashboard",
  "/app/members",
  "/app/attendance",
  "/app/devices",
  "/app/profile",
  "/app/settings",
];

const ADMIN = { id: 1, name: "Admin", email: "admin@edwins.test", role: "admin" };
const TERMINAL = { id: 1, name: "Main Gate", device_uid: "att-main", slots_used: 12, slot_capacity: 1000, online: true, connected: true, readiness: "ready" };
const MEMBER = {
  id: 7,
  name: "Ada Lovelace",
  login_id: "ada",
  usn: "1AB21CS001",
  email: "ada@edwins.test",
  status: "active",
  academic_year: 2,
  branch: "CSE",
  section: "A",
  created_at: "2025-01-01T00:00:00Z",
};
const ATTENDANCE_RECORD = {
  id: 11,
  entry_date: "2026-11-30",
  entry_time: "2026-11-30T09:00:00Z",
  exit_time: "2026-11-30T10:00:00Z",
  source: "biometric",
  created_by: "Biometric sync",
  member: MEMBER,
};
const ATTENDANCE_SUMMARY = {
  AllTimeSeconds: 7200,
  TodaySeconds: 3600,
  ThisWeekSeconds: 5400,
  ThisMonthSeconds: 7200,
  RangeTotalSeconds: 7200,
  DaySecondsPerDay: { "2026-11-30": 3600 },
  LongestSessionSeconds: 3600,
  CurrentSession: null,
};

const json = (route, status, body) =>
  route.fulfill({
    status,
    contentType: "application/json",
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "*",
    },
    body: JSON.stringify(body),
  });

// Generic stub: every list endpoint gets an empty list, every detail gets a minimal object.
async function installStub(page, { attendanceData = false } = {}) {
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/css", body: "/* stub fonts */" }),
  );
  await page.route("https://fonts.gstatic.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "font/woff2", body: "" }),
  );
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    if (request.method() === "OPTIONS") return json(route, 204, {});
    if (attendanceData && pathname.endsWith("/attendance-summary")) {
      const range = url.searchParams.get("range") || "30d";
      return json(route, 200, {
        success: true,
        summary: {
          ...ATTENDANCE_SUMMARY,
          RangeTotalSeconds: range === "7d" ? 3600 : ATTENDANCE_SUMMARY.RangeTotalSeconds,
        },
      });
    }
    if (attendanceData && pathname.endsWith("/attendance-terminals/live")) {
      return json(route, 200, { success: true, events: [], latest_id: null, server_time: new Date().toISOString(), online_threshold_seconds: 30 });
    }
    if (attendanceData && pathname.endsWith("/attendance/analytics")) {
      return json(route, 200, { success: true, analytics: { total_events: 1, unique_members: 1, login_events: 0, average_daily_attendance: 1 } });
    }
    if (attendanceData && pathname.endsWith("/attendance")) {
      return json(route, 200, { success: true, attendance: [ATTENDANCE_RECORD], pagination: { page: 1, per_page: 25, total: 1, total_pages: 1 } });
    }
    if (pathname.endsWith("/auth/me")) return json(route, 200, { success: true, user: ADMIN });
    if (pathname.endsWith("/attendance-terminals")) return json(route, 200, { success: true, terminals: [TERMINAL] });
    if (pathname.endsWith("/members-management")) {
      return json(route, 200, {
        success: true,
        members: attendanceData ? [MEMBER] : [],
        pagination: { page: 1, per_page: 20, total: attendanceData ? 1 : 0, total_pages: 1 },
      });
    }
    if (pathname.includes("/attendance")) {
      return json(route, 200, { success: true, records: [], events: [], latest_id: null, stats: { events_30d: 0, unique_visitors: 0, open_sessions: 0, avg_per_day: 0 }, pagination: { page: 1, per_page: 20, total: 0, total_pages: 1 } });
    }
    return json(route, 200, { success: true, data: [], items: [], members: [], terminals: [] });
  });
}

let server;
const browser = await chromium.launch();
let failures = 0;
try {
  console.log("Building stubbed frontend…");
  await execFileAsync(viteBin, ["build", "--outDir", outDir, "--emptyOutDir"], {
    cwd: frontendDir,
    env: { ...process.env, VITE_API_BASE_URL: API },
  });
  server = spawn(viteBin, ["preview", "--outDir", outDir, "--port", String(PORT), "--strictPort"], {
    cwd: frontendDir,
    stdio: "ignore",
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(BASE)).ok) break;
    } catch {
      // wait for preview server
    }
    await sleep(100);
  }

  for (const route of ROUTES) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
    await installStub(page);
    await page.addInitScript(() => sessionStorage.setItem("edwinslab.session.token", "stub-token"));
    await page.goto(`${BASE}${route}`, { waitUntil: "load" });
    await sleep(1500);
    const url = new URL(page.url());
    const ok = errors.length === 0 && url.pathname === route;
    if (!ok) failures += 1;
    console.log(`${ok ? "PASS" : "FAIL"} ${route} (final path ${url.pathname})${errors.length ? "\n  " + errors.join("\n  ") : ""}`);
    await context.close();
  }

  console.log("\nAttendance member drawer smoke…");
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
    await installStub(page, { attendanceData: true });
    await page.addInitScript(() => sessionStorage.setItem("edwinslab.session.token", "stub-token"));
    await page.goto(`${BASE}/app/attendance`, { waitUntil: "load" });
    await page.getByRole("tab", { name: "Records" }).click();
    await page.getByRole("row", { name: new RegExp(MEMBER.name) }).click();
    await page.getByText("Member Attendance Summary").waitFor();
    const switchedRange = page.waitForResponse(
      (response) =>
        response.url().includes("/attendance-summary") &&
        response.url().includes("range=7d"),
    );
    await page.getByRole("button", { name: "7d", exact: true }).click();
    await switchedRange;
    await sleep(300);
    const ok = errors.length === 0;
    if (!ok) failures += 1;
    console.log(
      `${ok ? "PASS" : "FAIL"} /app/attendance member drawer range switch${errors.length ? "\n  " + errors.join("\n  ") : ""}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.kill();
}
console.log(failures === 0 ? `\nAll ${ROUTES.length} routes loaded with no console errors.` : `\n${failures} route(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
