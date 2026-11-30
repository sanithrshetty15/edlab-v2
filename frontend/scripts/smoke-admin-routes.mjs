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
  "/app/door-access",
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
const DOOR_DEVICE = {
  id: 3,
  name: "Workshop Door",
  device_uid: "door-main",
  device_type: "door_access",
  online: true,
  last_seen_at: new Date().toISOString(),
  readers: [
    {
      key: "door",
      label: "Door reader",
      connected: true,
      available: true,
      readiness: "ready",
      last_seen_at: new Date().toISOString(),
    },
  ],
};
const DOOR_MEMBERS = [
  {
    id: 7,
    name: "Ada Lovelace",
    usn: "1AB21CS001",
    year: 2,
    email: "ada@edwins.test",
    slot: 4,
    is_active: true,
    status: "enrolled",
    enrollment: { status: "completed", fingerprint_slot: 4 },
  },
  {
    id: 8,
    name: "Grace Hopper",
    usn: "1AB21CS002",
    year: 3,
    email: "grace@edwins.test",
    slot: null,
    is_active: true,
    status: "pending_enrollment",
    enrollment: null,
  },
];
const DOOR_LOG = [
  {
    id: 31,
    name_snapshot: "Ada Lovelace",
    usn_snapshot: "1AB21CS001",
    occurred_at: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    time: "9:12 AM",
  },
  {
    id: 32,
    name_snapshot: "Grace Hopper",
    usn_snapshot: "1AB21CS002",
    occurred_at: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    time: "9:18 AM",
  },
];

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
async function installStub(page, { attendanceData = false, doorData = false, doorComplete = false } = {}) {
  const doorMembers = DOOR_MEMBERS.map((member) => ({ ...member }));
  const activeDoorSessions = new Set();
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
    if (doorData && pathname.endsWith("/door-access/logs")) {
      const query = (url.searchParams.get("q") || "").trim().toLowerCase();
      const items = DOOR_LOG.filter(
        (item) =>
          !query ||
          item.name_snapshot.toLowerCase().includes(query) ||
          item.usn_snapshot.toLowerCase().includes(query),
      );
      return json(route, 200, {
        success: true,
        items,
        total: items.length,
        page: Number(url.searchParams.get("page") || 1),
        page_size: Number(url.searchParams.get("page_size") || 50),
      });
    }
    if (doorData) {
      const enrollmentMatch = pathname.match(/\/door-access\/members\/(\d+)\/enrollment$/);
      const cancelMatch = pathname.match(/\/door-access\/members\/(\d+)\/enrollment\/cancel$/);
      if (cancelMatch) {
        activeDoorSessions.delete(cancelMatch[1]);
        return json(route, 200, { success: true });
      }
      if (enrollmentMatch) {
        const id = enrollmentMatch[1];
        if (request.method() === "POST") {
          activeDoorSessions.add(id);
          return json(route, 200, {
            success: true,
            enrollment: {
              status: "waiting_for_finger",
              session_uid: `door-session-${id}`,
              member_id: Number(id),
              is_active: true,
              fingerprint_slot: 9,
            },
          });
        }
        if (activeDoorSessions.has(id)) {
          return json(route, 200, {
            success: true,
            enrollment: {
              status: doorComplete ? "completed" : "waiting_for_finger",
              session_uid: `door-session-${id}`,
              member_id: Number(id),
              is_active: doorComplete ? false : true,
              fingerprint_slot: 9,
            },
          });
        }
        return json(route, 200, { success: true, status: "none" });
      }
      const memberMatch = pathname.match(/\/door-access\/members\/(\d+)$/);
      if (memberMatch) {
        const id = Number(memberMatch[1]);
        const index = doorMembers.findIndex((member) => member.id === id);
        if (request.method() === "PATCH") {
          const payload = request.postDataJSON();
          const updated = {
            ...doorMembers[index],
            ...payload,
            updated_at: new Date().toISOString(),
          };
          doorMembers[index] = updated;
          return json(route, 200, { success: true, member: updated });
        }
        if (request.method() === "DELETE") {
          if (index >= 0) doorMembers.splice(index, 1);
          return json(route, 200, { success: true });
        }
      }
      if (pathname.endsWith("/door-access/members")) {
        if (request.method() === "POST") {
          const payload = request.postDataJSON();
          const created = {
            id: 21,
            slot: null,
            is_active: true,
            status: "pending_enrollment",
            enrollment: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...payload,
          };
          doorMembers.unshift(created);
          return json(route, 200, { success: true, member: created });
        }
        return json(route, 200, { success: true, members: doorMembers });
      }
    }
    if (doorData && pathname.endsWith("/devices")) {
      return json(route, 200, { success: true, devices: [DOOR_DEVICE] });
    }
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

  console.log("\nDoor access smoke…");
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
    await installStub(page, { doorData: true });
    await page.addInitScript(() => sessionStorage.setItem("edwinslab.session.token", "stub-token"));
    await page.goto(`${BASE}/app/door-access`, { waitUntil: "load" });
    await page.getByRole("heading", { name: "Door Access" }).waitFor();
    await page.getByRole("row", { name: new RegExp(DOOR_MEMBERS[0].name) }).waitFor();
    await page.getByRole("button", { name: `Edit ${DOOR_MEMBERS[0].name}` }).click();
    await page.getByLabel("Full name").fill("Ada King");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByRole("row", { name: /Ada King/ }).waitFor();
    await page.getByRole("button", { name: "Delete Ada King" }).click();
    await page.getByRole("heading", { name: "Delete door member?" }).waitFor();
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("row", { name: /Ada King/ }).waitFor();
    await page.getByRole("button", { name: "Add door member" }).click();
    await page.getByLabel("Full name").fill("Test Door Member");
    await page.getByLabel("USN").fill("1AB21CS099");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page
      .getByRole("heading", { name: "Place a finger on the door reader" })
      .waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Close and keep member" }).click();
    await page.getByRole("heading", { name: "Stop fingerprint enrollment?" }).waitFor();
    await page
      .getByRole("dialog", { name: "Stop fingerprint enrollment?" })
      .getByRole("button", { name: "Close and keep member" })
      .click();
    await page.getByRole("row", { name: /Test Door Member/ }).waitFor();
    await page.getByRole("tab", { name: "Access log" }).click();
    await page.getByText(DOOR_LOG[1].name_snapshot).waitFor();
    const url = new URL(page.url());
    const ok = errors.length === 0 && url.searchParams.get("tab") === "log";
    if (!ok) failures += 1;
    console.log(
      `${ok ? "PASS" : "FAIL"} /app/door-access add member and access log (final path ${url.pathname}${url.search})${errors.length ? "\n  " + errors.join("\n  ") : ""}`,
    );
    await context.close();
  }

  console.log("\nDoor enrollment success smoke…");
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, serviceWorkers: "block" });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));
    await installStub(page, { doorData: true, doorComplete: true });
    await page.addInitScript(() => sessionStorage.setItem("edwinslab.session.token", "stub-token"));
    await page.goto(`${BASE}/app/door-access`, { waitUntil: "load" });
    await page.getByRole("button", { name: "Add door member" }).click();
    await page.getByLabel("Full name").fill("Success Door Member");
    await page.getByLabel("USN").fill("1AB21CS098");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page
      .getByRole("heading", { name: "Success Door Member is enrolled for door access" })
      .waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: "Done" }).click();
    const memberRow = page.getByRole("row", { name: /Success Door Member/ });
    await memberRow.waitFor();
    await memberRow.getByText("Enrolled", { exact: true }).waitFor();
    const ok = errors.length === 0;
    if (!ok) failures += 1;
    console.log(
      `${ok ? "PASS" : "FAIL"} /app/door-access fingerprint success flow${errors.length ? "\n  " + errors.join("\n  ") : ""}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.kill();
}
console.log(failures === 0 ? `\nAll ${ROUTES.length} routes loaded with no console errors.` : `\n${failures} route(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
