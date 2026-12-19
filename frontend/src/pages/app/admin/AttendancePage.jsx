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
  LogoutIcon,
  PlusIcon,
  RefreshIcon,
  UsersIcon,
  AlertIcon,
} from "../../../components/app/AppIcons";
import {
  daysAgoIso,
  formatDate,
  formatDurationSeconds,
  formatNumber,
  formatTime,
  toIsoDate,
  titleCase,
  formatRelative,
} from "../../../utils/format";

const SOURCE_OPTIONS = ["manual", "biometric", "card", "other"];

function LiveEvent({ event }) {
  const OUTCOME_META = {
    entry: { label: "Entry", tone: "success", icon: CheckCircleIcon, iconTone: "accent" },
    exit: { label: "Exit", tone: "info", icon: ClockIcon, iconTone: "info" },
    auto_logout: {
      label: "Auto logout",
      tone: "warning",
      icon: LogoutIcon,
      iconTone: "warning",
      subtitle: "Did not log out - 0 h credited",
    },
    duplicate: { label: "Duplicate", tone: "warning", icon: ClockIcon, iconTone: "warning" },
    no_match: { label: "Not recognized", tone: "danger", icon: AlertIcon, iconTone: "warning" },
    unknown_slot: { label: "Unmapped slot", tone: "danger", icon: AlertIcon, iconTone: "warning" },
    member_inactive: { label: "Member inactive", tone: "danger", icon: AlertIcon, iconTone: "warning" },
    user_disabled: { label: "Account disabled", tone: "danger", icon: AlertIcon, iconTone: "warning" },
  };

  const OUTCOME_FALLBACK = {
    no_match: "Fingerprint not recognized",
    unknown_slot: "Fingerprint not enrolled on this terminal",
    member_inactive: "Inactive member",
    user_disabled: "Disabled member account",
  };

  const meta = OUTCOME_META[event.outcome] || {
    label: titleCase(event.outcome || "event"),
    tone: "neutral",
    icon: ClockIcon,
    iconTone: "neutral",
  };
  const Icon = meta.icon;
  const member = event.member;
  const secondary = member
    ? [member.login_id, member.usn].filter(Boolean).join(" · ")
    : event.member_identifier || "No member matched";
  const terminalName = event.terminal?.name || event.terminal?.device_uid || "Attendance terminal";

  return (
    <li className="lab-feed__item">
      <span className={`lab-activity__icon lab-activity__icon--${meta.iconTone}`} aria-hidden="true">
        <Icon className="h-4 w-4" />
      </span>
      <div className="lab-feed__copy">
        <div className="lab-live-event__title">
          <strong>{member?.name || OUTCOME_FALLBACK[event.outcome] || "Attendance event"}</strong>
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {event.synced_late && <Badge tone="neutral">Synced late</Badge>}
        </div>
        {meta.subtitle && <p>{meta.subtitle}</p>}
        <p>{secondary}</p>
        <p>
          {terminalName}
          {member?.academic_year ? ` · Year ${member.academic_year}` : ""}
          {event.fingerprint_slot ? ` · slot ${event.fingerprint_slot}` : ""}
        </p>
      </div>
      <div className="lab-live-event__time">
        <time dateTime={event.occurred_at}>{formatTime(event.occurred_at)}</time>
        <span>{formatRelative(event.occurred_at)}</span>
      </div>
    </li>
  );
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
    key: "date",
    label: "DATE",
    sortKey: "date",
    render: (session) => formatDate(session.date),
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

const DEFAULT_FILTERS = {
  page: 1,
  pageSize: 10,
  date: "",
  memberId: "",
  year: "",
  source: "",
  search: "",
  sort: "entered_at",
  order: "desc",
};

export default function AttendancePage() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState(null);
  const [tab, setTab] = useState("live");

  const recordsQuery = useMemo(
    () => ({
      page: filters.page,
      page_size: filters.pageSize,
      date: filters.date || undefined,
      member_id: filters.memberId || undefined,
      academic_year: filters.year || undefined,
      source: filters.source || undefined,
      search: filters.search.trim() || undefined,
      sort: filters.sort,
      order: filters.order,
    }),
    [filters],
  );

  const liveQuery = useMemo(() => ({ limit: 50 }), []);
  const analyticsQuery = useMemo(
    () => ({ date_from: daysAgoIso(29), date_to: toIsoDate(new Date()) }),
    [],
  );

  const recordsResource = useApiResource(
    () => attendanceApi.sessions(recordsQuery),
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
        const incoming = Array.isArray(result?.events)
          ? [...result.events].reverse()
          : [];
        setLiveEvents(incoming);
      },
    },
  );

  useSilentPoll(
    (signal) => attendanceApi.sessions(recordsQuery, { signal }),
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

  const sessions = recordsResource.data?.sessions ?? [];
  const sessionsTotal = recordsResource.data?.total_count
    ?? recordsResource.data?.pagination?.total_count
    ?? recordsResource.data?.total
    ?? 0;
  const sessionsPage = recordsResource.data?.page ?? filters.page;
  const sessionsPageSize = recordsResource.data?.page_size ?? filters.pageSize;
  const analytics = analyticsResource.data?.analytics;
  const members = membersResource.data?.members ?? [];
  const { status: liveStatus, error: liveError } = liveFeed;

  const handleTabChange = useCallback((newTab) => {
    setTab(newTab);
    if (newTab === "records") {
      setFilters((current) => ({ ...current, page: 1 }));
    }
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
                onChange={(event) =>
                  setFilters((current) => ({ ...current, date: event.target.value, page: 1 }))
                }
              />
            </Field>
            <Field label="Member" htmlFor="attendance-filter-member" className="lab-field--inline">
              <Select
                id="attendance-filter-member"
                value={filters.memberId}
                onChange={(event) =>
                  setFilters((current) => ({ ...current, memberId: event.target.value, page: 1 }))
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
                  setFilters((current) => ({ ...current, year: event.target.value, page: 1 }))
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
                  setFilters((current) => ({ ...current, source: event.target.value, page: 1 }))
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
            page={sessionsPage}
            pageSize={sessionsPageSize}
            totalCount={sessionsTotal}
            onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
            onPageSizeChange={(pageSize) => setFilters((current) => ({ ...current, page: 1, pageSize }))}
            search={filters.search}
            onSearchChange={(search) => setFilters((current) => ({ ...current, page: 1, search }))}
            searchPlaceholder="Search name or USN"
            sort={filters.sort}
            sortOrder={filters.order}
            onSortChange={(sort, order) => setFilters((current) => ({ ...current, page: 1, sort, order }))}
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
              <ul className="lab-feed lab-live-feed">
                {liveEvents.map((event) => (
                  <LiveEvent key={event.id} event={event} />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={ClockIcon}
                title={liveEvents.length ? "No events match these filters" : "No attendance events yet"}
                description={
                  liveEvents.length
                    ? "Clear the filters to see every scan received by the backend."
                    : "Scan a finger on an enrolled attendance terminal and the event will appear here within a few seconds."
                }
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
