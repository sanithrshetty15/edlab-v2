import { useMemo, useState } from "react";
import { attendanceApi } from "../../api/services";
import { useApiResource } from "../../hooks/useApiResource";
import DataTable from "../../components/app/DataTable";
import {
  AppButton,
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  Panel,
  StatCard,
} from "../../components/app/Ui";
import {
  CheckCircleIcon,
  ClockIcon,
  RefreshIcon,
  ShieldIcon,
  UsersIcon,
} from "../../components/app/AppIcons";
import {
  daysAgoIso,
  formatClockTime,
  formatDate,
  formatDurationSeconds,
  formatNumber,
  toIsoDate,
  titleCase,
} from "../../utils/format";

formatClockTime;
  titleCase;

function minutesBetween(start, end) {
  const from = new Date(start).getTime();
  const to = end ? new Date(end).getTime() : Date.now();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.round((to - from) / 60000);
}

function formatDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "—";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return `${hours}h ${String(rest).padStart(2, "0")}m`;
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
    key: "entered_at",
    label: "ENTERED TIME",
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
  search: "",
  sort: "entered_at",
  order: "desc",
};

async function fetchAllSessions(query) {
  const pageSize = 100;
  const first = await attendanceApi.mySessions({ ...query, page: 1, page_size: pageSize });
  const sessions = Array.isArray(first?.sessions) ? [...first.sessions] : [];
  const total_count =
    first?.total_count ?? first?.pagination?.total_count ?? first?.total ?? sessions.length;
  const totalPages = Math.max(1, Math.ceil(total_count / pageSize));
  const maxPages = Math.min(totalPages, 30);
  if (maxPages > 1) {
    const rest = await Promise.all(
      [...Array(maxPages - 1)].map((index) =>
        attendanceApi.mySessions({ ...query, page: index + 2, page_size: pageSize })
      )
    );
    for (const page of rest) {
      const pageSessions = Array.isArray(page?.sessions) ? page.sessions : [];
      sessions.push(...pageSessions);
    }
  }
  return sessions;
}

// SessionItem component for member attendance timeline
function SessionItem({ record }) {
  const minutes = minutesBetween(record.entry_time, record.exit_time);
  return (
    <li className="lab-timeline__item">
      <span className={`lab-timeline__dot ${record.exit_time ? "is-done" : "is-live"}`} />
      <div className="lab-timeline__content">
        <div className="lab-timeline__row">
          <span>{formatDate(record.entry_date)}</span>
          {!record.exit_time ? (
            <Badge tone="accent">In lab now</Badge>
          ) : (
            <Badge tone="neutral">{formatDuration(minutes)}</Badge>
          )}
        </div>
        <p>
          {formatClockTime(record.entry_time)} in
          {record.exit_time
            ? ` · ${formatClockTime(record.exit_time)} out`
            : " · session open"}
        </p>
        <p className="lab-muted">
          {titleCase(record.source || "manual")}
          {record.device_reference ? ` · ${record.device_reference}` : ""}
        </p>
      </div>
    </li>
  );
}


export default function MemberAttendancePage() {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const sessionsQuery = useMemo(
    () => ({
      page: filters.page,
      page_size: filters.pageSize,
      search: filters.search.trim() || undefined,
      sort: filters.sort,
      order: filters.order,
    }),
    [filters],
  );

  const statsResource = useApiResource(
    () =>
      Promise.all([
        attendanceApi.today(),
        attendanceApi.dailySummary({ date_from: daysAgoIso(29), date_to: toIsoDate(new Date()) }),
        attendanceApi.summary({ date_from: daysAgoIso(29), date_to: toIsoDate(new Date()) }),
      ]).then(([today, daily, summary]) => ({ today, daily, summary })),
    "member-attendance-stats",
  );
  const sessionsResource = useApiResource(
    () => fetchAllSessions(sessionsQuery),
    "member-attendance-sessions-all",
  );

  const sessions = sessionsResource.data ?? [];
  const today = statsResource.data?.today?.today ?? [];
  const todaySummary = statsResource.data?.today?.summary;
  const daily = statsResource.data?.daily?.daily_summary ?? [];
  const openSessions = statsResource.data?.summary?.summary?.total_login_events ?? 0;

  const totalMinutes = today.reduce(
    (sum, record) => sum + minutesBetween(record.entry_time, record.exit_time),
    0,
  );
  const activeNow = today.some((record) => !record.exit_time);
  const daysPresent = daily.length;

  const refreshPage = () => {
    statsResource.reload();
    sessionsResource.reload();
  };

  return (
    <>
      <PageHeader
        eyebrow="Member portal"
        title="My attendance"
        description="Your lab check-ins and check-outs, recorded by the lab's attendance system."
        actions={
          <AppButton
            variant="outline"
            onClick={refreshPage}
            loading={statsResource.loading || sessionsResource.loading}
          >
            <RefreshIcon className="h-4 w-4" />
            Refresh
          </AppButton>
        }
      />

      {statsResource.error ? (
        <ErrorState error={statsResource.error} onRetry={statsResource.reload} title="Attendance is unavailable" />
      ) : (
        <>
          <div className="lab-stat-grid">
            <StatCard
              label="Sessions today"
              value={formatNumber(today.length)}
              hint={todaySummary?.unique_members ? "Across the whole lab" : "Your recorded entries"}
              icon={ClockIcon}
              tone="accent"
              loading={statsResource.loading}
            />
            <StatCard
              label="Time in lab today"
              value={formatDuration(totalMinutes)}
              hint={activeNow ? "A session is currently open" : "Completed sessions only"}
              icon={CheckCircleIcon}
              loading={statsResource.loading}
            />
            <StatCard
              label="Days present (30d)"
              value={formatNumber(daysPresent)}
              hint="Days with at least one check-in"
              icon={UsersIcon}
              loading={statsResource.loading}
            />
            <StatCard
              label="Open sessions (30d)"
              value={formatNumber(openSessions)}
              hint="Sessions missing a check-out"
              icon={ShieldIcon}
              tone={openSessions ? "warning" : "neutral"}
              loading={statsResource.loading}
            />
          </div>

          <div className="lab-dashboard-grid">
            <Panel title="Today" subtitle="Your live lab activity for today.">
              {statsResource.loading ? (
                <LoadingState rows={3} compact />
              ) : today.length === 0 ? (
                <EmptyState
                  icon={ClockIcon}
                  title="No check-in yet today"
                  description="Check in with the lab attendance device or ask an admin to record your entry."
                />
              ) : (
                <ul className="lab-timeline">
                  {today.map((record) => (
                    <SessionItem key={record.id} record={record} />
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Last 30 days" subtitle="Daily session rhythm.">
              {statsResource.loading ? (
                <LoadingState rows={4} compact />
              ) : daily.length === 0 ? (
                <EmptyState
                  icon={ClockIcon}
                  title="No recent activity"
                  description="Your last 30 days will appear here after your first check-in."
                />
              ) : (
                <ul className="lab-activity-list">
                  {daily.slice(0, 10).map((day) => (
                    <li key={day.date}>
                      <div>
                        <strong>{formatDate(day.date)}</strong>
                        <span>
                          {day.logins} in · {day.logouts} out
                        </span>
                      </div>
                      <div className="lab-activity-list__bar" aria-hidden="true">
                        <span style={{ width: `${Math.min(100, Number(day.total_events) * 18)}%` }} />
                      </div>
                      <Badge tone="info">{day.total_events} events</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}

<Panel title="Your Lab Visit History" padded={false}>
        <DataTable
          columns={SESSION_COLUMNS}
          rows={sessions}
          loading={sessionsResource.loading}
          error={sessionsResource.error}
          onRetry={sessionsResource.reload}
          serialLabel="#"
          groupKey="date"
          search={filters.search}
          onSearchChange={(search) => setFilters((current) => ({ ...current, search }))}
          searchPlaceholder="Search lab visits"
          sort={filters.sort}
          sortOrder={filters.order}
          onSortChange={(sort, order) => setFilters((current) => ({ ...current, sort, order }))}
          emptyState={
            <EmptyState
              icon={ClockIcon}
              title="No attendance recorded"
              description="Once the lab records your first check-in, your session history appears here."
            />
          }
          errorTitle="Attendance history is unavailable"
          loadingLabel="Loading attendance history"
          ariaLabel="Your lab visit history"
          tableClassName="lab-table--compact"
        />
</Panel>
    </>
  );
}
