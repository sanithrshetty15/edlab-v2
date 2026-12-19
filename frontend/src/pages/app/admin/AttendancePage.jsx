import { useCallback, useMemo, useState } from "react";
import {
  attendanceApi,
  attendanceTerminalsApi,
  membersManagementApi,
} from "../../../api/services";
import { useApiResource } from "../../../hooks/useApiResource";
import { useSilentPoll } from "../../../hooks/useSilentPoll";
import { Modal } from "../../../components/app/Modal";
import DataTable from "../../../components/app/DataTable";
import {
  Alert,
  AppButton,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  PageHeader,
  Panel,
  Select,
  StatCard,
  Tabs,
  TextInput,
} from "../../../components/app/Ui";
import {
  CheckCircleIcon,
  ClockIcon,
  PlusIcon,
  RefreshIcon,
  UsersIcon,
} from "../../../components/app/AppIcons";
import {
  daysAgoIso,
  formatDurationSeconds,
  formatNumber,
  formatTime,
  toIsoDate,
  titleCase,
} from "../../../utils/format";

const SOURCE_OPTIONS = ["manual", "biometric", "card", "other"];

function kolkataDate(value) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

const EVENT_LABELS = {
  entry: "Entry",
  exit: "Exit",
  auto_logout: "Auto logout",
  duplicate: "Duplicate",
  no_match: "Not recognized",
  unknown_slot: "Unmapped slot",
  member_inactive: "Member inactive",
  user_disabled: "Account disabled",
};

const EVENT_TONES = {
  entry: "success",
  exit: "info",
  auto_logout: "warning",
  duplicate: "warning",
  no_match: "danger",
  unknown_slot: "danger",
  member_inactive: "danger",
  user_disabled: "danger",
};

function eventLabel(outcome) {
  return EVENT_LABELS[outcome] || titleCase(outcome || "event");
}

function eventTone(outcome) {
  return EVENT_TONES[outcome] || "neutral";
}

function mapLiveEvent(event) {
  const member = event.member;
  const unrecognized = event.outcome === "no_match";
  const terminalName = event.terminal?.name || event.terminal?.device_uid || "Attendance terminal";
  return {
    id: event.id,
    name: unrecognized ? "Fingerprint not recognized" : (member?.name || "—"),
    usn: unrecognized ? "-" : (member?.usn || "—"),
    event: eventLabel(event.outcome),
    eventTone: eventTone(event.outcome),
    time: formatTime(event.occurred_at),
    terminal: terminalName,
    date: kolkataDate(event.occurred_at),
    occurred_at: event.occurred_at,
  };
}

function LiveEventBadge({ row }) {
  return <Badge tone={row.eventTone}>{row.event}</Badge>;
}

function ManualAttendanceDialog({ members, onClose, onSaved }) {
  const [memberId, setMemberId] = useState("");
  const [date, setDate] = useState(toIsoDate(new Date()));
  const [time, setTime] = useState(
    `${String(new Date().getHours()).padStart(2, "0")}:${String(new Date().getMinutes()).padStart(2, "0")}`,
  );
  const [source, setSource] = useState("manual");
  const [deviceReference, setDeviceReference] = useState("");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const nextErrors = {};
    if (!memberId) nextErrors.memberId = "Choose a member.";
    if (!date) nextErrors.date = "Choose an entry date.";
    if (!time) nextErrors.time = "Choose an entry time.";
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      const result = await attendanceApi.create({
        member_id: memberId,
        entry_date: date,
        entry_time: `${date}T${time}:00`,
        source,
        device_reference: deviceReference.trim() || undefined,
      });
      onSaved(result);
      onClose();
    } catch (error) {
      setFormError(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Record manual attendance"
      description="Creates an official attendance entry for an active member."
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </AppButton>
          <AppButton form="attendance-form" type="submit" variant="primary" loading={saving}>
            Record entry
          </AppButton>
        </>
      }
    >
      <form id="attendance-form" className="lab-form-stack" onSubmit={handleSubmit} noValidate>
        {formError && (
          <Alert tone="danger" title="Attendance could not be recorded">
            {formError.message}
          </Alert>
        )}
        <Field label="Member" htmlFor="attendance-member" error={errors.memberId} required>
          <Select
            id="attendance-member"
            value={memberId}
            onChange={(event) => setMemberId(event.target.value)}
            disabled={saving}
          >
            <option value="">Select an active member</option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name} · {member.login_id}
              </option>
            ))}
          </Select>
        </Field>
        <div className="lab-form-grid">
          <Field label="Entry date" htmlFor="attendance-date" error={errors.date} required>
            <TextInput
              id="attendance-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="Entry time" htmlFor="attendance-time" error={errors.time} required>
            <TextInput
              id="attendance-time"
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
              disabled={saving}
            />
          </Field>
        </div>
        <Field label="Source" htmlFor="attendance-source">
          <Select
            id="attendance-source"
            value={source}
            onChange={(event) => setSource(event.target.value)}
            disabled={saving}
          >
            {SOURCE_OPTIONS.map((option) => (
              <option key={option} value={option}>{titleCase(option)}</option>
            ))}
          </Select>
        </Field>
        <Field
          label="Device reference"
          htmlFor="attendance-device"
          hint="Optional identifier for a device or manual register."
        >
          <TextInput
            id="attendance-device"
            value={deviceReference}
            onChange={(event) => setDeviceReference(event.target.value)}
            disabled={saving}
          />
        </Field>
      </form>
    </Modal>
  );
}

function sessionExitCell(session) {
  if (session.auto_closed) return <Badge tone="warning">Auto logout</Badge>;
  if (!session.exited_at) return <Badge tone="accent">In lab</Badge>;
  return session.exited_at;
}

function sessionSpentCell(session) {
  if (!session.exited_at) return "-";
  if (session.auto_closed) return "00:00:00";
  return formatDurationSeconds(session.seconds_spent);
}

const SESSION_COLUMNS = [
  {
    key: "name",
    label: "NAME",
    sortKey: "member_name",
    render: (session) => <strong>{session.member_name || session.name || "Unknown member"}</strong>,
  },
  {
    key: "usn",
    label: "USN",
    sortKey: "usn",
    render: (session) => session.usn || "—",
  },
  {
    key: "entered_at",
    label: "TIME ENTERED",
    sortKey: "entered_at",
    render: (session) => session.entered_at || "—",
  },
  {
    key: "exited_at",
    label: "EXIT TIME",
    sortKey: "exited_at",
    render: sessionExitCell,
  },
  {
    key: "seconds_spent",
    label: "TIME SPENT",
    sortKey: "seconds_spent",
    render: sessionSpentCell,
  },
];

const LIVE_COLUMNS = [
  {
    key: "name",
    label: "NAME",
    render: (row) => <strong>{row.name}</strong>,
  },
  {
    key: "usn",
    label: "USN",
    render: (row) => row.usn,
  },
  {
    key: "event",
    label: "EVENT",
    sortKey: "event",
    render: LiveEventBadge,
  },
  {
    key: "time",
    label: "TIME",
    sortKey: "occurred_at",
    render: (row) => row.time,
  },
  {
    key: "terminal",
    label: "TERMINAL",
    render: (row) => row.terminal,
  },
];

const DEFAULT_FILTERS = {
  date: "",
  memberId: "",
  year: "",
  source: "",
  search: "",
  sort: "entered_at",
  order: "desc",
};

async function fetchAllSessions(query) {
  const pageSize = 100;
  const first = await attendanceApi.sessions({ ...query, page: 1, page_size: pageSize });
  const sessions = Array.isArray(first?.sessions) ? [...first.sessions] : [];
  const total_count =
    first?.total_count ?? first?.pagination?.total_count ?? first?.total ?? sessions.length;
  const totalPages = Math.max(1, Math.ceil(total_count / pageSize));
  const maxPages = Math.min(totalPages, 30);
  if (maxPages > 1) {
    const rest = await Promise.all(
      [...Array(maxPages - 1)].map((index) =>
        attendanceApi.sessions({ ...query, page: index + 2, page_size: pageSize })
      )
    );
    for (const page of rest) {
      const pageSessions = Array.isArray(page?.sessions) ? page.sessions : [];
      sessions.push(...pageSessions);
    }
  }
  return sessions;
}

export default function AttendancePage() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState("live");
  const [liveSearch, setLiveSearch] = useState("");

  const recordsQuery = useMemo(() => ({}), []);

  const liveQuery = useMemo(() => ({ limit: 50 }), []);
  const analyticsQuery = useMemo(
    () => ({ date_from: daysAgoIso(29), date_to: toIsoDate(new Date()) }),
    [],
  );

  const recordsResource = useApiResource(
    () => fetchAllSessions(recordsQuery),
    "attendance-sessions-all",
  );
  const analyticsResource = useApiResource(
    () => attendanceApi.analytics(analyticsQuery),
    "attendance-analytics",
  );
  const membersResource = useApiResource(
    () => membersManagementApi.list({ per_page: 100, status: "active" }),
    "attendance-member-options",
  );

  const [liveEvents, setLiveEvents] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshAll = useCallback(() => setRefreshKey((current) => current + 1), []);

  const liveFeed = useSilentPoll(
    (signal) => attendanceTerminalsApi.live(liveQuery, { signal }),
    {
      enabled: tab === "live",
      intervalMs: 3000,
      deps: [liveQuery, refreshKey],
      onData: (result) => {
        const incoming = Array.isArray(result?.events) ? [...result.events].reverse().map(mapLiveEvent) : [];
        setLiveEvents(incoming);
      },
    },
  );

  useSilentPoll(
    () => fetchAllSessions(recordsQuery),
    {
      enabled: tab === "records",
      intervalMs: 4000,
      deps: [recordsQuery, refreshKey],
      onData: (result) => recordsResource.setData(() => result),
    },
  );
  useSilentPoll(
    (signal) => attendanceApi.analytics(analyticsQuery, { signal }),
    {
      enabled: true,
      intervalMs: 5000,
      deps: [analyticsQuery, refreshKey],
      onData: (result) => analyticsResource.setData(() => result),
    },
  );

  const allSessions = recordsResource.data ?? [];
  const sessions = useMemo(() => {
    return allSessions.filter((session) => {
      if (filters.date && session.date !== filters.date) return false;
      if (filters.memberId && String(session.member_id) !== String(filters.memberId)) return false;
      if (filters.year && String(session.academic_year) !== String(filters.year)) return false;
      if (filters.source && session.source !== filters.source) return false;
      return true;
    });
  }, [filters.date, filters.memberId, filters.year, filters.source]);

  const analytics = analyticsResource.data?.analytics;
  const members = membersResource.data?.members ?? [];
  const { status: liveStatus, error: liveError } = liveFeed;

  const handleTabChange = useCallback((newTab) => {
    setTab(newTab);
  }, []);

  const refreshPage = useCallback(() => {
    recordsResource.reload();
    analyticsResource.reload();
  }, [recordsResource, analyticsResource]);

  return (
    <>
      <PageHeader
        eyebrow="Admin console"
        title="Attendance"
        description="Review lab sessions, record manual entries and close open check-ins."
        actions={
          <>
            <AppButton variant="outline" onClick={refreshPage} loading={recordsResource.loading}>
              <RefreshIcon className="h-4 w-4" />
              Refresh
            </AppButton>
            <AppButton variant="primary" onClick={() => setFormOpen(true)}>
              <PlusIcon className="h-4 w-4" />
              Record entry
            </AppButton>
          </>
        }
      />

      {notice && (
        <Alert tone="success" title="Done" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      <div className="lab-stat-grid lab-stat-grid--4">
        <StatCard
          label="Events in 30 days"
          value={formatNumber(analytics?.total_events)}
          hint="Entry and exit events"
          icon={ClockIcon}
          loading={analyticsResource.loading}
        />
        <StatCard
          label="Unique visitors"
          value={formatNumber(analytics?.unique_members)}
          hint="Members who visited the lab"
          icon={UsersIcon}
          tone="accent"
          loading={analyticsResource.loading}
        />
        <StatCard
          label="Open sessions"
          value={formatNumber(analytics?.login_events)}
          hint="Entries without an exit"
          icon={CheckCircleIcon}
          loading={analyticsResource.loading}
        />
        <StatCard
          label="Average per day"
          value={analytics?.average_daily_attendance ?? "—"}
          hint="Recorded events per day"
          icon={ClockIcon}
          loading={analyticsResource.loading}
        />
      </div>

      <Panel padded={false}>
        <div className="lab-toolbar lab-toolbar--wrap">
          <div className="lab-filter-row">
            <Field label="Date" htmlFor="attendance-filter-date" className="lab-field--inline">
              <TextInput
                id="attendance-filter-date"
                type="date"
                value={filters.date}
                onChange={(event) => setFilters((current) => ({ ...current, date: event.target.value }))}
              />
            </Field>
            <Field label="Member" htmlFor="attendance-filter-member" className="lab-field--inline">
              <Select
                id="attendance-filter-member"
                value={filters.memberId}
                onChange={(event) => setFilters((current) => ({ ...current, memberId: event.target.value }))}
                className="lab-select--compact"
              >
                <option value="">All members</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
              </Select>
            </Field>
            <Field label="Year" htmlFor="attendance-filter-year" className="lab-field--inline">
              <Select
                id="attendance-filter-year"
                value={filters.year}
                onChange={(event) => setFilters((current) => ({ ...current, year: event.target.value }))}
                className="lab-select--compact"
              >
                <option value="">All years</option>
                {[1, 2, 3, 4].map((year) => (
                  <option key={year} value={year}>Year {year}</option>
                ))}
              </Select>
            </Field>
            <Field label="Source" htmlFor="attendance-filter-source" className="lab-field--inline">
              <Select
                id="attendance-filter-source"
                value={filters.source}
                onChange={(event) => setFilters((current) => ({ ...current, source: event.target.value }))}
                className="lab-select--compact"
              >
                <option value="">All sources</option>
                {SOURCE_OPTIONS.map((source) => (
                  <option key={source} value={source}>{titleCase(source)}</option>
                ))}
              </Select>
            </Field>
            <AppButton
              variant="ghost"
              size="sm"
              onClick={() => setFilters(DEFAULT_FILTERS)}
            >
              Clear filters
            </AppButton>
          </div>
        </div>

        <div className="lab-toolbar lab-toolbar--wrap">
          <Tabs
            tabs={[
              { value: "live", label: "Live feed" },
              { value: "records", label: "Records" },
            ]}
            value={tab}
            onChange={handleTabChange}
            lab="tabs"
          />
        </div>

        {tab === "records" ? (
          <DataTable
            columns={SESSION_COLUMNS}
            rows={sessions}
            loading={recordsResource.loading}
            error={recordsResource.error}
            onRetry={recordsResource.reload}
            serialLabel="SL. NO"
            groupKey="date"
            search={filters.search}
            onSearchChange={(search) => setFilters((current) => ({ ...current, search }))}
            searchPlaceholder="Search name or USN"
            sort={filters.sort}
            sortOrder={filters.order}
            onSortChange={(sort, order) => setFilters((current) => ({ ...current, sort, order }))}
            emptyState={
              <EmptyState
                icon={ClockIcon}
                title="No attendance sessions found"
                description="Adjust the filters or record a manual entry."
                action={
                  <AppButton variant="primary" onClick={() => setFormOpen(true)}>
                    <PlusIcon className="h-4 w-4" />
                    Record entry
                  </AppButton>
                }
              />
            }
            errorTitle="Attendance sessions are unavailable"
            loadingLabel="Loading attendance sessions"
            ariaLabel="Attendance sessions"
          />
        ) : tab === "live" ? (
          <Panel title="Live feed" subtitle="Fingerprint scans appear here as the attendance terminal submits them.">
            {liveStatus !== "live" ? (
              <LoadingState label="Waiting for attendance events" rows={5} />
            ) : liveError && !liveEvents.length ? (
              <ErrorState
                error={liveError}
                title="The live feed is unavailable"
                compact
              />
            ) : liveEvents.length ? (
              <DataTable
                columns={LIVE_COLUMNS}
                rows={liveEvents}
                loading={false}
                serialLabel="SL. NO"
                groupKey="date"
                search={liveSearch}
                onSearchChange={setLiveSearch}
                searchPlaceholder="Search name, USN or event"
                sort="occurred_at"
                sortOrder="desc"
                emptyState={
                  <EmptyState
                    icon={ClockIcon}
                    title={liveSearch ? "No events match your search" : "No attendance events yet"}
                    description={
                      liveSearch
                        ? "Clear the search to see every scan received by the backend."
                        : "Scan a finger on an enrolled attendance terminal and the event will appear here within a few seconds."
                    }
                  />
                }
                errorTitle="Live feed is unavailable"
                loadingLabel="Loading live feed"
                ariaLabel="Live attendance feed"
              />
            ) : (
              <EmptyState
                icon={ClockIcon}
                title="No attendance events yet"
                description="Scan a finger on an enrolled attendance terminal and the event will appear here within a few seconds."
              />
            )}
          </Panel>
        ) : null}
      </Panel>

      {formOpen && (
        <ManualAttendanceDialog
          members={members}
          onClose={() => setFormOpen(false)}
          onSaved={(result) => {
            setNotice(result.message || "Attendance recorded.");
            refreshAll();
            refreshPage();
          }}
        />
      )}
    </>
  );
}
