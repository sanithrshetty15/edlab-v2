import { Fragment, useMemo, useState } from "react";
import "./DataTable.css";
import { ArrowUpIcon, SearchIcon } from "./AppIcons";
import { EmptyState, ErrorState, LoadingState } from "./Ui";

function compareValues(a, b) {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export default function DataTable({
  columns,
  rows = [],
  rowKey = (row, index) => row.id ?? index,
  loading = false,
  error = null,
  onRetry,
  emptyState,
  searchText,
  searchPlaceholder = "Search",
  groupKey,
  groupLabel,
  defaultSort,
  defaultOrder = "desc",
  serialLabel = "SL. NO",
  loadingLabel = "Loading",
  errorTitle = "Records are unavailable",
  ariaLabel = "Records table",
  countLabel = "records",
}) {
  const [sortKey, setSortKey] = useState(defaultSort);
  const [sortOrder, setSortOrder] = useState(defaultOrder);
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term || !searchText) return rows;
    return rows.filter((row) => searchText(row).toLowerCase().includes(term));
  }, [rows, search, searchText]);

  const groups = useMemo(() => {
    const column = columns.find((item) => item.key === sortKey);
    const direction = sortOrder === "asc" ? 1 : -1;
    const sorter = column?.sortValue
      ? (a, b) => direction * compareValues(column.sortValue(a), column.sortValue(b))
      : () => 0;

    const buckets = new Map();
    filtered.forEach((row) => {
      const key = groupKey ? groupKey(row) : "all";
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(row);
    });

    return [...buckets.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, items]) => ({ key, items: [...items].sort(sorter) }));
  }, [columns, filtered, groupKey, sortKey, sortOrder]);

  const handleSort = (key) => {
    if (key === sortKey) {
      setSortOrder((current) => (current === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortOrder("asc");
  };

  let body;
  if (loading) {
    body = (
      <div className="lab-datatable__state">
        <LoadingState label={loadingLabel} rows={6} />
      </div>
    );
  } else if (error) {
    body = (
      <div className="lab-datatable__state">
        <ErrorState error={error} onRetry={onRetry} title={errorTitle} />
      </div>
    );
  } else if (rows.length === 0) {
    body = (
      <div className="lab-datatable__state">
        {emptyState || (
          <EmptyState title="No records found" description="Try adjusting the filters." />
        )}
      </div>
    );
  } else if (filtered.length === 0) {
    body = (
      <div className="lab-datatable__state">
        <EmptyState title="No matches" description="Nothing matches your search." />
      </div>
    );
  } else {
    body = (
      <div className="lab-datatable__wrap">
        <table className="lab-datatable__table" aria-label={ariaLabel}>
          <thead>
            <tr>
              <th scope="col" className="lab-datatable__serial">{serialLabel}</th>
              {columns.map((column) => {
                const active = column.sortValue && sortKey === column.key;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      active ? (sortOrder === "asc" ? "ascending" : "descending") : undefined
                    }
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        className={`lab-datatable__sort${active ? " is-active" : ""}`}
                        onClick={() => handleSort(column.key)}
                        aria-label={`Sort by ${column.label}`}
                      >
                        <span>{column.label}</span>
                        {active && (
                          <ArrowUpIcon
                            className={`lab-datatable__sort-icon${sortOrder === "desc" ? " is-desc" : ""}`}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.key}>
                {groupKey && (
                  <tr className="lab-datatable__group">
                    <th scope="colgroup" colSpan={columns.length + 1}>
                      <span>{groupLabel ? groupLabel(group.key) : group.key}</span>
                      <em>
                        {group.items.length} {group.items.length === 1 ? "record" : "records"}
                      </em>
                    </th>
                  </tr>
                )}
                {group.items.map((row, index) => (
                  <tr key={rowKey(row, index)}>
                    <td className="lab-datatable__serial">{index + 1}</td>
                    {columns.map((column) => (
                      <td key={column.key}>
                        {column.render ? column.render(row, index) : row[column.key]}
                      </td>
                    ))}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="lab-datatable" aria-busy={loading ? "true" : undefined}>
      <div className="lab-datatable__toolbar">
        {searchText ? (
          <label className="lab-datatable__search">
            <SearchIcon />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
            />
          </label>
        ) : (
          <span />
        )}
        {!loading && !error && (
          <p className="lab-datatable__count">
            {filtered.length} {countLabel}
          </p>
        )}
      </div>
      {body}
    </div>
  );
}
