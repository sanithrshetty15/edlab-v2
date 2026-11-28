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
async function installStub(page) {
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS") return json(route, 204, {});
    if (pathname.endsWith("/auth/me")) return json(route, 200, { success: true, user: ADMIN });
    if (pathname.endsWith("/attendance-terminals")) return json(route, 200, { success: true, terminals: [TERMINAL] });
    if (pathname.endsWith("/members-management")) {
      return json(route, 200, { success: true, members: [], pagination: { page: 1, per_page: 20, total: 0, total_pages: 1 } });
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
} finally {
  await browser.close();
  if (server) server.kill();
}
console.log(failures === 0 ? `\nAll ${ROUTES.length} routes loaded with no console errors.` : `\n${failures} route(s) failed.`);
process.exitCode = failures === 0 ? 0 : 1;
