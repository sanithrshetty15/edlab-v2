import React from "react";
import { useCallback, useMemo } from "react";
import { ArrowUpIcon, SearchIcon } from "./AppIcons";
import { EmptyState, ErrorState, LoadingState } from "./Ui";
import { formatDate } from "../../utils/format";
import "./DataTable.css";

export default function DataTable({
  columns = [],
  rows = [],
  rowKey = (row, index) => row.id ?? index,
  loading = false,
  error = null,
  onRetry,
  emptyState,
  search = "",
  onSearchChange,
  searchPlaceholder = "Search",
  sort = null,
  sortOrder = "desc",
  onSortChange,
  serialLabel = null,
  groupKey = null,
  groupLabel,
  onRowClick,
  loadingLabel = "Loading",
  errorTitle = "Unavailable",
  ariaLabel = "Table",
  tableClassName = "",
}) {
  const normalizedOrder = String(sortOrder || "desc").toLowerCase();
  const label = groupLabel || formatDate;

  const handleSort = useCallback((sortKey) => {
    if (!sortKey || !onSortChange) return;
    const nextOrder = sort === sortKey && normalizedOrder === "asc" ? "desc" : "asc";
    onSortChange(sortKey, nextOrder);
  }, [sort, normalizedOrder, onSortChange]);

  const searchRows = useMemo(() => {
    if (!search) return rows;
    const q = search.trim().toLowerCase();
    const keys = columns.map((column) => column.key).filter(Boolean);
    return rows.filter((row) =>
      keys.some((key) => {
        const value = row[key];
        return value != null && String(value).toLowerCase().includes(q);
      })
    );
  }, [rows, search, columns]);

  const sortedRows = useMemo(() => {
    let result = searchRows;
    if (sort) {
      result = [...searchRows].sort((a, b) => {
        const av = a[sort];
        const bv = b[sort];
        const an = Number(av);
        const bn = Number(bv);
        let cmp;
        if (
          String(av).trim() !== "" &&
          String(bv).trim() !== "" &&
          !Number.isNaN(an) &&
          !Number.isNaN(bn)
        ) {
          cmp = an - bn;
        } else {
          cmp = String(av == null ? "" : av).localeCompare(String(bv == null ? "" : bv));
        }
        return normalizedOrder === "desc" ? -cmp : cmp;
      });
    }
    return result;
  }, [searchRows, sort, normalizedOrder]);

  const groups = useMemo(() => {
    if (!groupKey) return null;
    const map = new Map();
    for (const row of sortedRows) {
      const key = row[groupKey];
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return [...map.entries()].sort(([a], [b]) => {
      const da = a ? new Date(a).getTime() : NaN;
      const db = b ? new Date(b).getTime() : NaN;
      if (Number.isNaN(da) && Number.isNaN(db)) return 0;
      if (Number.isNaN(da)) return 1;
      if (Number.isNaN(db)) return -1;
      return db - da;
    });
  }, [sortedRows, groupKey]);

  const colSpan = (serialLabel ? 1 : 0) + columns.length;

  return (
    <div className="lab-datatable" aria-busy={loading ? "true" : undefined}>
      <div className="lab-datatable__toolbar">
        <label className="lab-search lab-datatable__search">
          <SearchIcon />
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange?.(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            disabled={loading && !rows.length}
          />
        </label>
        <span className="lab-datatable__count">{searchRows.length} sessions</span>
      </div>

      {loading ? (
        <div className="lab-datatable__state">
          <LoadingState label={loadingLabel} rows={6} />
        </div>
      ) : error ? (
        <div className="lab-datatable__state">
          <ErrorState error={error} onRetry={onRetry} title={errorTitle} />
        </div>
      ) : searchRows.length === 0 ? (
        <div className="lab-datatable__state">
          {emptyState || (
            <EmptyState title="No records found" description="Try adjusting the filters or search." />
          )}
        </div>
      ) : (
        <div className="lab-table-wrap lab-datatable__wrap">
          <table className={`lab-table lab-datatable__table ${tableClassName}`} aria-label={ariaLabel}>
            <thead>
              <tr>
                {serialLabel && <th scope="col" className="lab-datatable__serial">{serialLabel}</th>}
                {columns.map((column) => {
                  const active = column.sortKey && sort === column.sortKey;
                  return column.sortKey && onSortChange ? (
                    <th key={column.key} scope="col" aria-sort={active ? normalizedOrder : "none"} className={column.className || undefined}>
                      <button
                        type="button"
                        className="lab-datatable__sort"
                        onClick={() => handleSort(column.sortKey)}
                        aria-label={`Sort by ${column.label}`}
                      >
                        <span>{column.label}</span>
                        {active && <ArrowUpIcon className={`lab-datatable__sort-icon ${normalizedOrder === "desc" ? "is-desc" : ""}`} />}
                      </button>
                    </th>
                  ) : (
                    <th key={column.key} scope="col" className={column.className || undefined}>
                      {column.label}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {groups ? (
                groups.map(([key, groupRows]) => (
                  <React.Fragment key={key}>
                    <tr className="lab-datatable__group">
                      <td colSpan={colSpan}>
                        {label(key)}
                        <span className="lab-datatable__group-count">{groupRows.length} records</span>
                      </td>
                    </tr>
                    {groupRows.map((row, index) => (
                      <tr
                        key={rowKey(row, index)}
                        onClick={onRowClick ? () => onRowClick(row) : undefined}
                        className={onRowClick ? "is-clickable" : undefined}
                      >
                        {serialLabel && <td className="lab-datatable__serial">{index + 1}</td>}
                        {columns.map((column) => (
                          <td key={column.key} className={column.className || undefined}>
                            {column.render ? column.render(row, index) : row[column.key]}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </React.Fragment>
                ))
              ) : (
                sortedRows.map((row, index) => (
                  <tr
                    key={rowKey(row, index)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={onRowClick ? "is-clickable" : undefined}
                  >
                    {serialLabel && <td className="lab-datatable__serial">{index + 1}</td>}
                    {columns.map((column) => (
                      <td key={column.key} className={column.className || undefined}>
                        {column.render ? column.render(row, index) : row[column.key]}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
