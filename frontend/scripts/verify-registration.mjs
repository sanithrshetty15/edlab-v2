import { execFile, spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const execFileAsync = promisify(execFile);
const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(frontendDir, "..");
const shotDir = path.join(repoRoot, "docs/registration");
const outDir = "/tmp/opencode/registration-stubdist";
const PORT = 4183;
const BASE = `http://localhost:${PORT}`;
const API = "https://api.stub.test";
const viteBin = path.join(frontendDir, "node_modules", ".bin", "vite");

const ADMIN = { id: 1, name: "Admin", email: "admin@edwins.test", role: "admin" };
const TERMINAL = {
  id: 1,
  name: "Main Gate",
  device_uid: "att-main",
  slots_used: 12,
  slot_capacity: 1000,
};

const results = [];
const check = (name, ok, extra = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` :: ${extra}` : ""}`);
};

function makeState({
  members = [],
  scripts = [],
  createError = null,
  sessionCreateError = null,
  terminal = {},
} = {}) {
  return {
    members: members.map((member) => ({ ...member })),
    scripts: scripts.map((script) =>
      script.map((entry) => (typeof entry === "string" ? { status: entry } : entry)),
    ),
    currentScript: [],
    scriptIndex: 0,
    session: null,
    sessionCount: 0,
    nextMemberId: 101,
    createError,
    sessionCreateError,
    terminal: {
      online: true,
      connected: true,
      available: true,
      readiness: "ready",
      ...terminal,
    },
    createBodies: [],
    sessionCreateBodies: [],
    cancelledSessions: [],
    legacyCancelled: [],
  };
}

function terminalPayload(state) {
  return {
    ...TERMINAL,
    online: state.terminal.online,
    reader: {
      connected: state.terminal.connected,
      available: state.terminal.available,
      readiness: state.terminal.readiness,
      last_seen_at: new Date().toISOString(),
    },
    active_session: state.session?.is_active ? state.session : null,
    cleanup_session: null,
  };
}

function filterMembers(state, url) {
  const search = (url.searchParams.get("search") || "").toLowerCase();
  const status = url.searchParams.get("status") || "";
  let members = state.members;
  if (search) {
    members = members.filter((member) =>
      [member.name, member.usn, member.roll_number, member.login_id, member.email].some(
        (value) => String(value || "").toLowerCase().includes(search),
      ),
    );
  }
  if (status) {
    members = members.filter((member) => member.status === status);
  }
  return members;
}

async function installStub(page, state) {
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const json = (status, body) =>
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

    if (request.method() === "OPTIONS") return json(204, {});

    if (pathname.endsWith("/auth/me")) {
      return json(200, { success: true, user: ADMIN });
    }

    if (pathname.endsWith("/members-management") && request.method() === "GET") {
      const members = filterMembers(state, url);
      return json(200, {
        success: true,
        members,
        pagination: { page: 1, per_page: 20, total: members.length, total_pages: 1 },
      });
    }

    if (pathname.endsWith("/members-management") && request.method() === "POST") {
      const body = JSON.parse(request.postData() || "{}");
      state.createBodies.push(body);
      if (state.createError) {
        return json(state.createError.status, state.createError.body);
      }
      const member = {
        id: state.nextMemberId++,
        name: body.name,
        login_id: body.usn || body.roll_number,
        usn: body.usn,
        roll_number: body.roll_number,
        branch: body.branch,
        section: body.section,
        academic_year: body.academic_year,
        email: body.email,
        phone: body.phone,
        status: "pending_enrollment",
        enrollment_status: "pending_details",
      };
      state.members = [member, ...state.members];
      return json(201, {
        success: true,
        message: "Member details saved.",
        member,
        enrollment: { status: "pending_details" },
      });
    }

    const memberMatch = pathname.match(/\/members-management\/(\d+)$/);
    if (memberMatch && request.method() === "GET") {
      const member = state.members.find((item) => item.id === Number(memberMatch[1]));
      return json(200, { success: true, member, enrollment: null });
    }

    const legacyCancelMatch = pathname.match(
      /\/members-management\/(\d+)\/fingerprint-enrollment$/,
    );
    if (legacyCancelMatch && request.method() === "DELETE") {
      const memberId = Number(legacyCancelMatch[1]);
      state.legacyCancelled.push(memberId);
      state.members = state.members.filter((member) => member.id !== memberId);
      return json(200, { success: true, message: "Fingerprint enrollment cancelled" });
    }

    if (pathname.endsWith("/attendance-terminals") && request.method() === "GET") {
      return json(200, { success: true, terminals: [terminalPayload(state)] });
    }

    if (pathname.endsWith("/enrollment-sessions") && request.method() === "POST") {
      const body = JSON.parse(request.postData() || "{}");
      state.sessionCreateBodies.push(body);
      if (state.sessionCreateError) {
        return json(422, { success: false, message: state.sessionCreateError });
      }
      const attempt = state.sessionCount;
      state.sessionCount += 1;
      state.currentScript =
        state.scripts[attempt] || state.scripts[state.scripts.length - 1] || [
          { status: "waiting_for_finger" },
        ];
      state.scriptIndex = 0;
      const member = state.members.find((item) => item.id === Number(body.member_id));
      state.session = {
        id: state.sessionCount,
        session_uid: `sess-${state.sessionCount}`,
        member_id: Number(body.member_id),
        member_name: member?.name,
        member_login_id: member?.login_id,
        status: "pending",
        is_active: true,
        fingerprint_slot: 12 + state.sessionCount,
        error_code: null,
        error_message: null,
      };
      return json(201, { success: true, enrollment: state.session });
    }

    const sessionMatch = pathname.match(/\/enrollment-sessions\/([^/]+)$/);
    if (sessionMatch && request.method() === "GET") {
      if (!state.session) return json(404, { success: false, message: "Not found" });
      const entry =
        state.currentScript[state.scriptIndex] ||
        state.currentScript[state.currentScript.length - 1] ||
        { status: "waiting_for_finger" };
      state.scriptIndex += 1;
      const terminalStatus = ["completed", "failed", "cancelled", "expired"].includes(
        entry.status,
      );
      state.session = {
        ...state.session,
        session_uid: sessionMatch[1],
        status: entry.status,
        is_active: !terminalStatus,
        error_code: entry.error_code || null,
        error_message: entry.error_message || null,
      };
      if (entry.status === "completed") {
        state.members = state.members.map((member) =>
          member.id === state.session.member_id
            ? { ...member, status: "active", enrollment_status: "finalized" }
            : member,
        );
      }
      return json(200, { success: true, enrollment: state.session });
    }

    if (sessionMatch && request.method() === "DELETE") {
      state.cancelledSessions.push(sessionMatch[1]);
      if (state.session) {
        state.session = { ...state.session, status: "cancelled", is_active: false };
      }
      return json(200, { success: true, enrollment: state.session });
    }

    return json(200, {
      success: true,
      members: [],
      pagination: { page: 1, per_page: 20, total: 0, total_pages: 1 },
      terminals: [],
      devices: [],
      logs: [],
      events: [],
      summary: {},
      stats: {},
    });
  });
}

async function openScenario(state, viewport = { width: 1280, height: 950 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: "block" });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));
  await installStub(page, state);
  await page.addInitScript(() => sessionStorage.setItem("edwinslab.session.token", "stub-token"));
  await page.goto(`${BASE}/app/members`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /add member/i }).first().waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /add member/i }).first().click();
  await page.locator("#add-member-form").waitFor();
  return { context, page, consoleErrors };
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(shotDir, name) });
}

async function fillMemberForm(page, values) {
  await page.locator("#add-member-name").fill(values.name);
  await page
    .getByRole("button", {
      name: values.identifierType === "roll_number" ? "Roll Number" : "USN",
      exact: true,
    })
    .click();
  await page.locator("#add-member-identifier").fill(values.identifier);
  await page.locator("#add-member-year").selectOption(String(values.year));
  await page.locator("#add-member-branch").fill(values.branch);
  await page.locator("#add-member-section").fill(values.section);
  if (values.email) await page.locator("#add-member-email").fill(values.email);
  if (values.phone) await page.locator("#add-member-phone").fill(values.phone);
}

async function submitDetails(page) {
  await page.getByRole("button", { name: "Continue to fingerprint" }).click();
  await page.getByRole("heading", { name: "Add member · Fingerprint" }).waitFor();
}

async function stopRegistration(page) {
  await page.getByRole("button", { name: "Stop registration" }).click();
  await page.getByRole("heading", { name: "Stop registration?" }).waitFor();
}

function unexpectedErrors(errors) {
  return errors.filter(
    (text) => !/status of (409|422|404)/.test(text) && !/Failed to load resource/.test(text),
  );
}

const browser = await chromium.launch();
let server;

try {
  await fs.mkdir(shotDir, { recursive: true });
  console.log("Building stubbed frontend…");
  await execFileAsync(
    viteBin,
    ["build", "--outDir", outDir, "--emptyOutDir"],
    { cwd: frontendDir, env: { ...process.env, VITE_API_BASE_URL: API } },
  );

  server = spawn(
    viteBin,
    ["preview", "--outDir", outDir, "--port", String(PORT), "--strictPort"],
    { cwd: frontendDir, stdio: "ignore" },
  );

  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(BASE);
      if (response.ok) break;
    } catch {
      // Keep waiting for the preview server.
    }
    await sleep(100);
  }

  // ---------------------------------------------------------------------
  // Happy path: offline reader -> connecting -> both scans -> success
  // ---------------------------------------------------------------------
  {
    const state = makeState({
      members: [
        {
          id: 9,
          name: "Existing Member",
          login_id: "4AL24CS009",
          usn: "4AL24CS009",
          branch: "CSE",
          section: "A",
          academic_year: 2,
          status: "active",
          email: "old@gmail.com",
        },
      ],
      scripts: [
        [
          "pending",
          "waiting_for_finger",
          "finger_detected",
          "waiting_for_finger",
          "captured",
          "completed",
        ],
      ],
      terminal: { online: false, connected: false, readiness: "not_ready" },
    });
    const { context, page, consoleErrors } = await openScenario(state);

    await fillMemberForm(page, {
      name: "  Asha Rao  ",
      identifierType: "usn",
      identifier: "4al25cs101",
      year: 2,
      branch: "CSE",
      section: "B",
      email: "Asha@Gmail.com",
    });
    await shot(page, "01-add-member-details.png");
    await submitDetails(page);

    await page.getByText("Waiting for the terminal. Check that it is powered and connected to Wi-Fi.").waitFor({ timeout: 10000 });
    await shot(page, "02-reader-checking.png");

    state.terminal.online = true;
    state.terminal.connected = true;
    state.terminal.readiness = "ready";
    await page.getByText("Connecting to the reader, this can take a few seconds.").waitFor({ timeout: 10000 });
    await shot(page, "03-scan-connecting.png");

    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });
    await shot(page, "04-scan-ready.png");

    await page.getByText("Reading, hold still").waitFor({ timeout: 6000 });
    await shot(page, "05-scan-reading.png");

    await page.getByText("Lift your finger, then place the same finger again.").waitFor({ timeout: 6000 });
    await shot(page, "06-scan-one-captured.png");

    await page.getByText("Place the same finger again").waitFor({ timeout: 6000 });
    await shot(page, "07-scan-two-ready.png");

    await page.getByText("Saving fingerprint").waitFor({ timeout: 6000 });
    await shot(page, "08-scan-saving.png");

    await page.getByText("Asha Rao is now active").waitFor({ timeout: 10000 });
    await sleep(900);
    await shot(page, "09-member-registered.png");

    const createBody = state.createBodies[0];
    check("request: name is trimmed", createBody?.name === "Asha Rao");
    check("request: USN is uppercased", createBody?.usn === "4AL25CS101");
    check("request: email is lowercased", createBody?.email === "asha@gmail.com");
    check("request: identifier type is sent", createBody?.identifier_type === "usn");
    check(
      "session: created for the new member",
      state.sessionCreateBodies[0]?.member_id === 101,
      JSON.stringify(state.sessionCreateBodies[0]),
    );
    check(
      "session: enroll operation requested",
      state.sessionCreateBodies[0]?.operation === "enroll",
    );

    const summary = page.locator(".lab-add-member__summary");
    check("success: name shown", (await summary.getByText("Asha Rao").count()) > 0);
    check("success: login ID shown", (await summary.getByText("4AL25CS101").count()) > 0);
    check("success: year shown", (await summary.getByText("Year 2").count()) > 0);
    check("success: branch shown", (await summary.getByText("CSE").count()) > 0);
    check("success: section shown", (await summary.getByText("B", { exact: true }).count()) > 0);
    check("success: slot shown", (await summary.getByText("13", { exact: true }).count()) > 0);
    check("success: active badge shown", (await summary.getByText("Active").count()) > 0);

    const dashOffset = await page
      .locator(".lab-add-member__success-check")
      .evaluate((element) => getComputedStyle(element).strokeDashoffset);
    check("success: tick is drawn", dashOffset === "0px" || dashOffset === "0", dashOffset);

    await page.getByRole("button", { name: "Add another member" }).click();
    await page.locator("#add-member-form").waitFor();
    check(
      "success: add another resets the form",
      (await page.locator("#add-member-name").inputValue()) === "",
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByRole("heading", { name: "Add member" }).waitFor({ state: "detached" });

    const row = page.getByRole("row", { name: /Asha Rao/ });
    await row.waitFor();
    check("list: new member is active", (await row.getByText("Active").count()) > 0);
    check("console: happy path has no unexpected errors", unexpectedErrors(consoleErrors).length === 0, unexpectedErrors(consoleErrors).join(" | "));
    await context.close();
  }

  // ---------------------------------------------------------------------
  // Failure mapping, retry, and keep as awaiting fingerprint
  // ---------------------------------------------------------------------
  {
    const state = makeState({
      scripts: [
        [
          "waiting_for_finger",
          {
            status: "failed",
            error_code: "samples_did_not_match",
            error_message: "The two scans did not produce a usable template",
          },
        ],
        [
          "waiting_for_finger",
          {
            status: "failed",
            error_code: "duplicate_fingerprint",
            error_message: "Fingerprint already exists",
          },
        ],
      ],
    });
    const { context, page, consoleErrors } = await openScenario(state);
    await fillMemberForm(page, {
      name: "Ravi Kumar",
      identifierType: "usn",
      identifier: "4AL25CS102",
      year: 3,
      branch: "ISE",
      section: "A",
    });
    await submitDetails(page);

    await page.getByText("The two scans did not match, try again.").waitFor({ timeout: 10000 });
    await shot(page, "10-scan-failed.png");
    check("failure: mismatch message mapped", true);

    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("This finger is already registered.").waitFor({ timeout: 10000 });
    check("failure: duplicate message mapped", true);
    check("failure: retry created a new session", state.sessionCount === 2);

    await stopRegistration(page);
    await shot(page, "11-stop-registration.png");
    await page.getByRole("button", { name: "Keep as awaiting fingerprint" }).click();
    await page.getByRole("heading", { name: "Stop registration?" }).waitFor({ state: "detached" });
    // sess-2 is already terminal ("failed"), so Keep must not send a cancel for it.
    check(
      "keep: terminal session not cancelled",
      state.cancelledSessions.length === 0,
      JSON.stringify(state.cancelledSessions),
    );
    const pendingRow = page.getByRole("row", { name: /Ravi Kumar/ });
    await pendingRow.waitFor();
    check("keep: pending member remains", (await pendingRow.getByText("Awaiting fingerprint").count()) > 0);
    check("console: failure path has no unexpected errors", unexpectedErrors(consoleErrors).length === 0, unexpectedErrors(consoleErrors).join(" | "));
    await context.close();
  }

  // ---------------------------------------------------------------------
  // Resume from the member list, then discard
  // ---------------------------------------------------------------------
  {
    const state = makeState({
      scripts: [["waiting_for_finger"], ["waiting_for_finger"]],
    });
    const { context, page, consoleErrors } = await openScenario(state);
    await fillMemberForm(page, {
      name: "Meera Nair",
      identifierType: "roll_number",
      identifier: "R-103",
      year: 1,
      branch: "ECE",
      section: "C",
    });
    await submitDetails(page);
    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });

    await stopRegistration(page);
    await page.getByRole("button", { name: "Keep as awaiting fingerprint" }).click();
    await page.getByRole("heading", { name: "Stop registration?" }).waitFor({ state: "detached" });

    const row = page.getByRole("row", { name: /Meera Nair/ });
    await row.waitFor();
    check(
      "keep: active session cancelled via attendance endpoint",
      state.cancelledSessions.includes("sess-1"),
      JSON.stringify(state.cancelledSessions),
    );
    check("keep: member not deleted", state.legacyCancelled.length === 0 && state.members.some((m) => m.id === 101));
    await row.getByRole("button", { name: "Resume enrollment" }).click();
    await page.getByRole("heading", { name: "Add member · Fingerprint" }).waitFor();
    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });
    check("resume: reuses the pending member", state.sessionCreateBodies[1]?.member_id === 101);

    await stopRegistration(page);
    await page.getByRole("button", { name: "Discard member" }).click();
    await page.getByRole("heading", { name: "Stop registration?" }).waitFor({ state: "detached" });
    check(
      "discard: attendance session cancelled",
      state.cancelledSessions.includes("sess-2"),
      JSON.stringify(state.cancelledSessions),
    );
    check(
      "discard: legacy pending member deleted",
      state.legacyCancelled.includes(101),
      JSON.stringify(state.legacyCancelled),
    );
    await page.getByRole("row", { name: /Meera Nair/ }).waitFor({ state: "detached" });
    check("discard: member removed from list", true);
    check("console: resume/discard has no unexpected errors", unexpectedErrors(consoleErrors).length === 0, unexpectedErrors(consoleErrors).join(" | "));
    await context.close();
  }

  // ---------------------------------------------------------------------
  // Duplicate pending identifier offers resume instead of a duplicate
  // ---------------------------------------------------------------------
  {
    const state = makeState({
      members: [
        {
          id: 77,
          name: "Ravi Kumar",
          login_id: "4AL25CS777",
          usn: "4AL25CS777",
          branch: "CSE",
          section: "A",
          academic_year: 2,
          status: "pending_enrollment",
          enrollment_status: "pending_details",
        },
      ],
      scripts: [["waiting_for_finger"]],
      createError: {
        status: 422,
        body: { success: false, message: "This USN is already registered" },
      },
    });
    const { context, page, consoleErrors } = await openScenario(state);
    await fillMemberForm(page, {
      name: "Ravi Kumar",
      identifierType: "usn",
      identifier: "4AL25CS777",
      year: 2,
      branch: "CSE",
      section: "A",
    });
    await page.getByRole("button", { name: "Continue to fingerprint" }).click();
    await page.getByText("This member is already awaiting fingerprint enrollment").waitFor();
    await shot(page, "12-duplicate-pending.png");
    check("duplicate: no second member created", state.members.length === 1);
    await page
      .locator(".lab-alert")
      .getByRole("button", { name: "Resume enrollment" })
      .click();
    await page.getByRole("heading", { name: "Add member · Fingerprint" }).waitFor();
    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });
    check(
      "duplicate: resumes the existing pending member",
      state.sessionCreateBodies[0]?.member_id === 77,
      JSON.stringify(state.sessionCreateBodies[0]),
    );
    await stopRegistration(page);
    await page.getByRole("button", { name: "Keep as awaiting fingerprint" }).click();
    await page.getByRole("heading", { name: "Stop registration?" }).waitFor({ state: "detached" });
    check("console: duplicate path has no unexpected errors", unexpectedErrors(consoleErrors).length === 0, unexpectedErrors(consoleErrors).join(" | "));
    await context.close();
  }

  // ---------------------------------------------------------------------
  // Mobile layout: full-screen dialog, no horizontal overflow
  // ---------------------------------------------------------------------
  {
    const state = makeState({ scripts: [["waiting_for_finger"]] });
    const { context, page, consoleErrors } = await openScenario(state, {
      width: 390,
      height: 844,
    });
    await fillMemberForm(page, {
      name: "Mobile Member",
      identifierType: "usn",
      identifier: "4AL25CS104",
      year: 1,
      branch: "CSE",
      section: "A",
    });
    const box = await page.locator(".lab-add-member-modal").boundingBox();
    check(
      "mobile: dialog fills the viewport",
      Boolean(box) && box.width >= 389 && box.height >= 843 && box.x === 0 && box.y === 0,
      JSON.stringify(box),
    );
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    check("mobile: no horizontal overflow", overflow <= 0, String(overflow));
    await shot(page, "13-mobile-details.png");
    await submitDetails(page);
    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });
    await shot(page, "14-mobile-ready.png");
    check("console: mobile path has no unexpected errors", unexpectedErrors(consoleErrors).length === 0, unexpectedErrors(consoleErrors).join(" | "));
    await context.close();
  }

  // ---------------------------------------------------------------------
  // Automated layout checks at 360 and 1280 (no screenshot review)
  // ---------------------------------------------------------------------
  for (const width of [360, 1280]) {
    const state = makeState({ scripts: [["waiting_for_finger"]] });
    const { context, page, consoleErrors } = await openScenario(state, { width, height: 900 });
    await fillMemberForm(page, {
      name: "Layout Check",
      identifierType: "usn",
      identifier: "4AL25CS199",
      year: 1,
      branch: "CSE",
      section: "A",
    });
    await submitDetails(page);
    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });

    const scroll = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    check(
      `layout@${width}: no horizontal scroll`,
      scroll.scrollWidth <= scroll.innerWidth,
      `${scroll.scrollWidth} > ${scroll.innerWidth}`,
    );

    // Text inside the dialog that is clipped by its own box (scrollWidth beyond clientWidth
    // on non-scrolling elements), plus text that spills outside its nearest box.
    // Text elements only. Decorative aria-hidden rings are excluded because they are
    // meant to extend past the fingerprint circle.
    const clipped = await page.evaluate(() => {
      const dialog = document.querySelector(".lab-modal") || document.body;
      const issues = [];
      for (const el of dialog.querySelectorAll("p, span, h1, h2, h3, h4, label, button, dt, dd, li")) {
        if (el.closest("[aria-hidden='true']")) continue;
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !["auto", "scroll"].includes(style.overflowX)) {
          issues.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]} "${el.textContent.trim().slice(0, 30)}" scroll=${el.scrollWidth} client=${el.clientWidth}`);
        }
      }
      return issues.slice(0, 8);
    });
    check(`layout@${width}: no clipped text in containers`, clipped.length === 0, clipped.join(" | "));

    // Overlap check between the real leaf regions on the scan step.
    const boxes = await page.evaluate(() => {
      const pick = (label, selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, label };
      };
      return [
        pick("stepper", ".lab-registration-progress"),
        pick("scan-stage", ".lab-scan__fingerprint"),
        pick("status", ".lab-scan__status"),
        pick("buttons", ".lab-modal__footer"),
      ].filter(Boolean);
    });
    const overlaps = [];
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const hit = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        if (hit && a.w > 0 && b.w > 0) overlaps.push(`${a.label} x ${b.label}`);
      }
    }
    check(`layout@${width}: no overlapping stepper/stage/status/buttons`, overlaps.length === 0, `${boxes.length} regions; ${overlaps.join(", ")}`);
    check(`console: layout@${width} has no unexpected errors`, unexpectedErrors(consoleErrors).length === 0, unexpectedErrors(consoleErrors).join(" | "));
    await context.close();
  }

  // ---------------------------------------------------------------------
  // Success tick: finishes within 1.5 s, and is immediately visible under reduced motion
  // ---------------------------------------------------------------------
  {
    const state = makeState({ scripts: [["waiting_for_finger", "waiting_for_finger", "completed"]] });
    const { context, page } = await openScenario(state, { width: 1280, height: 900 });
    await fillMemberForm(page, {
      name: "Tick Timing",
      identifierType: "usn",
      identifier: "4AL25CS198",
      year: 2,
      branch: "CSE",
      section: "B",
    });
    await submitDetails(page);
    await page.getByText("Reader is ready. Place the finger on the sensor.").waitFor({ timeout: 10000 });
    // Read the real CSS animation timing of the tick (delay + duration) and the time it
    // takes to reach its final state, instead of polling a value that may already be final.
    await page.getByText("Asha Rao is now active").waitFor({ timeout: 10000 }).catch(() => {});
    const timing = await page.locator(".lab-add-member__success-check").first().waitFor({ timeout: 15000 }).then(
      () =>
        page.evaluate(() => {
          const el = document.querySelector(".lab-add-member__success-check");
          const anim = el.getAnimations().find((a) => a.animationName === "lab-success-draw");
          if (!anim) return { error: "no lab-success-draw animation" };
          const t = anim.effect.getComputedTiming();
          return { endMs: t.endTime, delay: t.delay, duration: t.duration, playState: anim.playState };
        }),
    );
    check(
      "tick: draw animation ends within 1.5 s",
      typeof timing.endMs === "number" && timing.endMs <= 1500,
      JSON.stringify(timing),
    );
    await context.close();
  }

  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    const state = makeState({ scripts: [["waiting_for_finger", "waiting_for_finger", "completed"]] });
    await installStub(page, state);
    await page.addInitScript(() => sessionStorage.setItem("edwinslab.session.token", "stub-token"));
    await page.goto(`${BASE}/app/members`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /add member/i }).first().click();
    await page.locator("#add-member-form").waitFor();
    await fillMemberForm(page, {
      name: "Reduced Motion",
      identifierType: "usn",
      identifier: "4AL25CS197",
      year: 2,
      branch: "CSE",
      section: "B",
    });
    await submitDetails(page);
    await page.locator(".lab-add-member__success-check").waitFor({ timeout: 15000 });
    const rm = await page.evaluate(() => {
      const el = document.querySelector(".lab-add-member__success-check");
      const cs = getComputedStyle(el);
      return { offset: cs.strokeDashoffset, animation: cs.animationName, opacity: getComputedStyle(el.closest("svg") || el).opacity };
    });
    check(
      "reduced-motion: tick visible immediately",
      rm.offset === "0px" && rm.animation === "none" && rm.opacity !== "0",
      JSON.stringify(rm),
    );
    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.kill("SIGTERM");
}

const failed = results.filter((result) => !result.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
