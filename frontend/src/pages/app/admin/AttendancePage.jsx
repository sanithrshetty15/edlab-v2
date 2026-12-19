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
  Field,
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
import {
  dateKey,
  dayHeading,
  fetchAllSessions,
  labDateKey,
} from "../../../utils/fetchAllSessions";

const SOURCE_OPTIONS = ["manual", "biometric", "card", "other"];

const OUTCOME_META = {
  entry: { label: "Entry", tone: "success" },
  exit: { label: "Exit", tone: "info" },
  auto_logout: { label: "Auto logout", tone: "warning" },
  duplicate: { label: "Duplicate", tone: "warning" },
  no_match: { label: "Not recognized", tone: "danger" },
  unknown_slot: { label: "Unmapped slot", tone: "danger" },
  member_inactive: { label: "Member inactive", tone: "danger" },
  user_disabled: { label: "Account disabled", tone: "danger" },
};

const OUTCOME_FALLBACK = {
  no_match: "Fingerprint not recognized",
  unknown_slot: "Fingerprint not enrolled on this terminal",
  member_inactive: "Inactive member",
  user_disabled: "Disabled member account",
};

function outcomeMeta(outcome) {
  return (
    OUTCOME_META[outcome] || {
      label: titleCase(outcome || "event"),
      tone: "neutral",
    }
  );
}

function toLiveRow(event) {
  const member = event.member;
  return {
    id: event.id,
    occurred_at: event.occurred_at,
    outcome: event.outcome,
    name: member?.name || OUTCOME_FALLBACK[event.outcome] || "Attendance event",
    usn: member?.usn || member?.login_id || "-",
    terminal: event.terminal?.name || event.terminal?.device_uid || "Attendance terminal",
    slot: event.fingerprint_slot,
    syncedLate: Boolean(event.synced_late),
  };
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
    sortValue: (session) => (session.member_name || session.name || "").toLowerCase(),
    render: (session) => <strong>{session.member_name || session.name || "Unknown member"}</strong>,
  },
  {
    key: "usn",
    label: "USN",
    sortValue: (session) => session.usn || "",
    render: (session) => session.usn || "-",
  },
  {
    key: "entered_at",
    label: "TIME ENTERED",
    sortValue: (session) => session.entered_at || "",
    render: (session) => session.entered_at || "-",
  },
  {
    key: "exited_at",
    label: "EXIT TIME",
    sortValue: (session) => session.exited_at || "99:99:99",
    render: sessionExitCell,
  },
  {
    key: "seconds_spent",
    label: "TIME SPENT",
    sortValue: (session) => session.seconds_spent ?? -1,
    render: sessionSpentCell,
  },
];

const LIVE_COLUMNS = [
  {
    key: "name",
    label: "NAME",
    sortValue: (row) => row.name.toLowerCase(),
    render: (row) => <strong>{row.name}</strong>,
  },
  {
    key: "usn",
    label: "USN",
    sortValue: (row) => row.usn,
    render: (row) => row.usn,
  },
  {
    key: "event",
    label: "EVENT",
    sortValue: (row) => outcomeMeta(row.outcome).label,
    render: (row) => {
      const meta = outcomeMeta(row.outcome);
      return (
        <>
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {row.syncedLate && <Badge tone="neutral">Synced late</Badge>}
        </>
      );
    },
  },
  {
    key: "time",
    label: "TIME",
    sortValue: (row) => row.occurred_at,
    render: (row) => formatTime(row.occurred_at),
  },
  {
    key: "terminal",
    label: "TERMINAL",
    sortValue: (row) => row.terminal.toLowerCase(),
    render: (row) => `${row.terminal}${row.slot ? ` · slot ${row.slot}` : ""}`,
  },
];

const DEFAULT_FILTERS = {
  date: "",
  memberId: "",
  year: "",
  source: "",
};

const sessionSearchText = (session) =>
  `${session.member_name || session.name || ""} ${session.usn || ""}`;
const liveSearchText = (row) => `${row.name} ${row.usn}`;
const sessionGroupKey = (session) => dateKey(session.date);
const liveGroupKey = (row) => labDateKey(row.occurred_at);
const fetchSessionsPage = (query, options) => attendanceApi.sessions(query, options);

export default function AttendancePage() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState("live");

  const recordsQuery = useMemo(
    () => ({
      date: filters.date || undefined,
      member_id: filters.memberId || undefined,
      academic_year: filters.year || undefined,
      source: filters.source || undefined,
      sort: "entered_at",
      order: "desc",
    }),
    [filters],
  );

  const liveQuery = useMemo(() => ({ limit: 100 }), []);
  const analyticsQuery = useMemo(
    () => ({ date_from: daysAgoIso(29), date_to: toIsoDate(new Date()) }),
    [],
  );

  const recordsResource = useApiResource(
    () => fetchAllSessions(fetchSessionsPage, recordsQuery),
    `attendance-sessions-${JSON.stringify(recordsQuery)}`,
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
        setLiveEvents(Array.isArray(result?.events) ? result.events : []);
      },
    },
  );

  useSilentPoll(
    (signal) => fetchAllSessions(fetchSessionsPage, recordsQuery, signal),
    {
      enabled: tab === "records",
      intervalMs: 15000,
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

  const sessions = recordsResource.data?.sessions ?? [];
  const liveRows = useMemo(() => liveEvents.map(toLiveRow), [liveEvents]);
  const analytics = analyticsResource.data?.analytics;
  const members = membersResource.data?.members ?? [];
  const { status: liveStatus, error: liveError } = liveFeed;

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
                onChange={(event) =>
                  setFilters((current) => ({ ...current, date: event.target.value }))
                }
              />
            </Field>
            <Field label="Member" htmlFor="attendance-filter-member" className="lab-field--inline">
              <Select
                id="attendance-filter-member"
                value={filters.memberId}
                onChange={(event) =>
                  setFilters((current) => ({ ...current, memberId: event.target.value }))
                }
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
                onChange={(event) =>
                  setFilters((current) => ({ ...current, year: event.target.value }))
                }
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
                onChange={(event) =>
                  setFilters((current) => ({ ...current, source: event.target.value }))
                }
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
              onClick={() => setFilters({ ...DEFAULT_FILTERS })}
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
            onChange={setTab}
            lab="tabs"
          />
        </div>

        {tab === "records" ? (
          <DataTable
            key="records"
            columns={SESSION_COLUMNS}
            rows={sessions}
            loading={recordsResource.loading && !recordsResource.data}
            error={recordsResource.error}
            onRetry={recordsResource.reload}
            searchText={sessionSearchText}
            searchPlaceholder="Search name or USN"
            groupKey={sessionGroupKey}
            groupLabel={dayHeading}
            defaultSort="entered_at"
            defaultOrder="desc"
            countLabel="sessions"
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
        ) : (
          <DataTable
            key="live"
            columns={LIVE_COLUMNS}
            rows={liveRows}
            loading={liveStatus !== "live" && !liveRows.length}
            error={liveError && !liveRows.length ? liveError : null}
            searchText={liveSearchText}
            searchPlaceholder="Search name or USN"
            groupKey={liveGroupKey}
            groupLabel={dayHeading}
            defaultSort="time"
            defaultOrder="desc"
            countLabel="scans"
            emptyState={
              <EmptyState
                icon={ClockIcon}
                title="No attendance events yet"
                description="Scan a finger on an enrolled attendance terminal and the event will appear here within a few seconds."
              />
            }
            errorTitle="The live feed is unavailable"
            loadingLabel="Waiting for attendance events"
            ariaLabel="Live attendance feed"
          />
        )}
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
