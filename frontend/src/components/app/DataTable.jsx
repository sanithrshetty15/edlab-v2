import { ArrowUpIcon, SearchIcon } from "./AppIcons";
import { AppButton, EmptyState, ErrorState, LoadingState } from "./Ui";

function pageItems(page, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  if (page <= 3) {
    return [1, 2, 3, 4, "ellipsis-end", totalPages];
  }
  if (page >= totalPages - 2) {
    return [1, "ellipsis-start", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }
  return [1, "ellipsis-start", page - 1, page, page + 1, "ellipsis-end", totalPages];
}

export default function DataTable({
  columns,
  rows = [],
  rowKey = (row, index) => row.id ?? index,
  loading = false,
  error = null,
  onRetry,
  emptyState,
  page = 1,
  pageSize = 10,
  totalCount = 0,
  pageSizeOptions = [10, 25, 50, 100],
  onPageChange,
  onPageSizeChange,
  search = "",
  onSearchChange,
  searchPlaceholder = "Search",
  sort = null,
  sortOrder = "asc",
  onSortChange,
  serialLabel = null,
  onRowClick,
  loadingLabel = "Loading sessions",
  errorTitle = "Sessions are unavailable",
  ariaLabel = "Sessions table",
  tableClassName = "",
}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safePageSize = Math.max(1, Number(pageSize) || 10);
  const safeTotal = Math.max(0, Number(totalCount) || 0);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const start = safeTotal === 0 ? 0 : (safePage - 1) * safePageSize + 1;
  const end = safeTotal === 0 ? 0 : Math.min(safeTotal, safePage * safePageSize);
  const normalizedOrder = String(sortOrder || "asc").toLowerCase();

  const handleSort = (sortKey) => {
    if (!sortKey || !onSortChange) return;
    const nextOrder = sort === sortKey && normalizedOrder === "asc" ? "desc" : "asc";
    onSortChange(sortKey, nextOrder);
  };

  return (
    <div className="lab-datatable" aria-busy={loading ? "true" : undefined}>
      <div className="lab-datatable__toolbar">
        <label className="lab-datatable__size">
          <span>Show</span>
          <select
            value={safePageSize}
            onChange={(event) => onPageSizeChange?.(Number(event.target.value))}
            aria-label="Entries per page"
            disabled={loading}
          >
            {pageSizeOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
          <span>entries</span>
        </label>
        {onSearchChange && (
          <label className="lab-search lab-datatable__search">
            <SearchIcon />
            <input
              type="search"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              disabled={loading && !rows.length}
            />
          </label>
        )}
      </div>

      {loading ? (
        <div className="lab-datatable__state">
          <LoadingState label={loadingLabel} rows={6} />
        </div>
      ) : error ? (
        <div className="lab-datatable__state">
          <ErrorState error={error} onRetry={onRetry} title={errorTitle} />
        </div>
      ) : rows.length === 0 ? (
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
                  const ariaSort = column.sortKey
                    ? active
                      ? normalizedOrder === "asc" ? "ascending" : "descending"
                      : "none"
                    : undefined;
                  return (
                    <th key={column.key} scope="col" aria-sort={ariaSort} className={column.className || undefined}>
                      {column.sortKey && onSortChange ? (
                        <button
                          type="button"
                          className={`lab-datatable__sort ${active ? "is-active" : ""}`}
                          onClick={() => handleSort(column.sortKey)}
                          aria-label={`Sort by ${column.label}`}
                        >
                          <span>{column.label}</span>
                          <ArrowUpIcon
                            className={`lab-datatable__sort-icon ${active ? "is-active" : ""} ${active && normalizedOrder === "desc" ? "is-desc" : ""}`}
                          />
                        </button>
                      ) : column.label}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={rowKey(row, index)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={onRowClick ? "is-clickable" : undefined}
                >
                  {serialLabel && (
                    <td className="lab-datatable__serial">
                      {(safePage - 1) * safePageSize + index + 1}
                    </td>
                  )}
                  {columns.map((column) => (
                    <td key={column.key} className={column.className || undefined}>
                      {column.render ? column.render(row, index) : row[column.key]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="lab-datatable__footer">
        <p className="lab-datatable__summary">
          Showing {start} to {end} of {safeTotal} entries
        </p>
        <nav className="lab-datatable__pagination" aria-label="Table pagination">
          <AppButton
            variant="outline"
            size="sm"
            onClick={() => onPageChange?.(Math.max(safePage - 1, 1))}
            disabled={safePage <= 1 || loading}
          >
            Previous
          </AppButton>
          <div className="lab-datatable__pages">
            {pageItems(safePage, totalPages).map((item) => (
              typeof item === "number" ? (
                <button
                  key={item}
                  type="button"
                  className={`lab-datatable__page ${item === safePage ? "is-active" : ""}`}
                  onClick={() => onPageChange?.(item)}
                  aria-label={`Go to page ${item}`}
                  aria-current={item === safePage ? "page" : undefined}
                  disabled={loading}
                >
                  {item}
                </button>
              ) : (
                <span key={item} className="lab-datatable__ellipsis" aria-hidden="true">…</span>
              )
            ))}
          </div>
          <AppButton
            variant="outline"
            size="sm"
            onClick={() => onPageChange?.(Math.min(safePage + 1, totalPages))}
            disabled={safePage >= totalPages || loading}
          >
            Next
          </AppButton>
        </nav>
      </div>
    </div>
  );
}
