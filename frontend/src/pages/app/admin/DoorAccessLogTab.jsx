import { useEffect, useMemo, useState } from "react";
import { doorAccessApi } from "../../../api/services";
import {
  Alert,
  AppButton,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Pagination,
  Panel,
  SegmentedControl,
  TextInput,
} from "../../../components/app/Ui";
import { SearchIcon, CheckIcon } from "../../../components/app/AppIcons";
import { useApiResource } from "../../../hooks/useApiResource";
import { useSilentPoll } from "../../../hooks/useSilentPoll";
import {
  daysAgoIso,
  formatDate,
  formatDateRange,
  formatNumber,
  formatTime,
  pluralize,
  toIsoDate,
} from "../../../utils/format";

const PAGE_SIZE = 50;
const RANGE_OPTIONS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "custom", label: "Custom" },
];

function rangeDates(id) {
  const today = toIsoDate(new Date());
  if (id === "today") return { from: today, to: today };
  if (id === "7d") return { from: daysAgoIso(6), to: today };
  if (id === "30d") return { from: daysAgoIso(29), to: today };
  return { from: "", to: "" };
}

function normalizeLogPage(result, fallbackPage) {
  const directItems = result?.items ?? result?.logs ?? result?.entries;
  const nestedItems = result?.data?.items ?? result?.data?.logs;
  const items = Array.isArray(result)
    ? result
    : Array.isArray(directItems)
      ? directItems
      : Array.isArray(nestedItems)
        ? nestedItems
        : [];
  const totalValue = result?.total ?? result?.count ?? result?.data?.total;
  const total = Number(totalValue);
  const pageSizeValue = result?.page_size ?? result?.pageSize ?? result?.data?.page_size;
  const pageSize = Number(pageSizeValue);
  return {
    items,
    total: Number.isFinite(total) ? total : items.length,
    page: Number(result?.page ?? fallbackPage) || fallbackPage,
    page_size: Number.isFinite(pageSize) && pageSize > 0 ? pageSize : PAGE_SIZE,
  };
}

function logName(item) {
  return item?.name || item?.name_snapshot || item?.member_name || "Unknown member";
}

function logUsn(item) {
  return item?.usn || item?.usn_snapshot || "—";
}

export default function DoorAccessLogTab() {
  const today = useMemo(() => toIsoDate(new Date()), []);
  const [range, setRange] = useState("today");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [draftFrom, setDraftFrom] = useState(today);
  const [draftTo, setDraftTo] = useState(today);
  const [rangeError, setRangeError] = useState(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const params = useMemo(() => {
    const next = { page, page_size: PAGE_SIZE };
    if (from) next.from = from;
    if (to) next.to = to;
    if (query) next.q = query;
    return next;
  }, [from, page, query, to]);

  const requestKey = `${from}:${to}:${query}:${page}`;
  const resource = useApiResource(
    () => doorAccessApi.listLogs(params),
    `door-logs:${requestKey}`,
    { enabled: !rangeError },
  );

  const handlePollData = (result) => {
    resource.setData(normalizeLogPage(result, 1));
  };

  const poll = useSilentPoll(
    (signal) => doorAccessApi.listLogs({ ...params, page: 1 }, { signal }),
    {
      enabled: page === 1 && !rangeError,
      intervalMs: 5000,
      deps: [from, to, query, page, rangeError],
      onData: handlePollData,
    },
  );

  const data = useMemo(() => {
    if (!resource.data) return null;
    return {
      ...normalizeLogPage(resource.data, page),
    };
  }, [page, resource.data]);

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pageSize = data?.page_size || PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeLabel =
    from && to && from === to
      ? formatDate(from)
      : from || to
        ? formatDateRange(from, to)
        : "All time";

  const selectRange = (value) => {
    setRange(value);
    setRangeError(null);
    if (value === "custom") return;
    const next = rangeDates(value);
    setFrom(next.from);
    setTo(next.to);
    setDraftFrom(next.from);
    setDraftTo(next.to);
    setPage(1);
  };

  const applyCustomRange = () => {
    if (draftFrom && draftTo && draftFrom > draftTo) {
      setRangeError("The start date must be on or before the end date.");
      return;
    }
    setRangeError(null);
    setFrom(draftFrom);
    setTo(draftTo);
    setPage(1);
  };

  const liveLabel =
    poll.status === "reconnecting" ? "Reconnecting" : page === 1 ? "Live" : `Page ${page}`;
  const liveTone =
    poll.status === "reconnecting" ? "warning" : page === 1 ? "success" : "neutral";

  return (
    <Panel
      title="Access log"
      subtitle="Fingerprint unlocks recorded by the door reader."
      actions={
        <Badge tone={liveTone} dot>
          {liveLabel}
        </Badge>
      }
      padded={false}
    >
      <div className="lab-toolbar lab-toolbar--wrap">
        <div className="lab-door-log__ranges">
          <SegmentedControl
            options={RANGE_OPTIONS}
            value={range}
            onChange={selectRange}
            label="Access log date range"
          />
        </div>
        <div className="lab-toolbar__right">
          <span className="lab-toolbar__label">{rangeLabel}</span>
          <div className="lab-search">
            <SearchIcon className="h-4 w-4" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or USN"
              aria-label="Search access log by name or USN"
            />
          </div>
        </div>
      </div>

      {range === "custom" && (
        <div className="lab-filter-row lab-door-log__custom">
          <Field label="From" htmlFor="door-log-from" className="lab-field--inline">
            <TextInput
              id="door-log-from"
              type="date"
              value={draftFrom}
              max={today}
              onChange={(event) => setDraftFrom(event.target.value)}
            />
          </Field>
          <Field label="To" htmlFor="door-log-to" className="lab-field--inline">
            <TextInput
              id="door-log-to"
              type="date"
              value={draftTo}
              max={today}
              onChange={(event) => setDraftTo(event.target.value)}
            />
          </Field>
          <AppButton variant="outline" size="sm" onClick={applyCustomRange}>
            Apply
          </AppButton>
          {rangeError && <span className="lab-field__error">{rangeError}</span>}
        </div>
      )}

      {poll.status === "reconnecting" && page === 1 && (
        <div className="lab-door-log__notice">
          <Alert tone="warning" title="Live updates paused">
            The access log could not be refreshed. Showing the last loaded results and retrying.
          </Alert>
        </div>
      )}

      <div className="lab-list-panel__body">
        {rangeError ? (
          <Alert tone="warning" title="Choose a valid date range">
            {rangeError}
          </Alert>
        ) : resource.loading ? (
          <LoadingState rows={8} />
        ) : resource.error ? (
          <ErrorState
            error={resource.error}
            onRetry={resource.reload}
            title="Access log is unavailable"
          />
        ) : !items.length ? (
          <EmptyState
            icon={CheckIcon}
            title="No door unlocks found"
            description={
              query
                ? "No unlocks match this search. Try a different name or USN."
                : "No fingerprint unlocks were recorded for this date range."
            }
            action={
              <AppButton
                variant="outline"
                size="sm"
                onClick={() => {
                  selectRange("today");
                  setSearch("");
                }}
              >
                Show today
              </AppButton>
            }
          />
        ) : (
          <>
            <div className="lab-table-wrap">
              <table className="lab-table lab-table--compact lab-door-log__table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <tr key={item.id ?? `${item.occurred_at || item.date}-${index}`}>
                      <td data-label="Member">
                        <span className="lab-member-cell">
                          <strong>{logName(item)}</strong>
                          <span>{logUsn(item)}</span>
                        </span>
                      </td>
                      <td data-label="Date">
                        {formatDate(item.date || item.occurred_at)}
                      </td>
                      <td data-label="Time">
                        {item.time || formatTime(item.occurred_at)}
                      </td>
                      <td data-label="Result">
                        <Badge tone="success" dot>Unlocked</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lab-door-log__footer">
              <span>
                {formatNumber(total)} {pluralize(total, "unlock")}
              </span>
              <Pagination
                page={page}
                totalPages={totalPages}
                onPageChange={setPage}
                loading={resource.loading}
              />
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
