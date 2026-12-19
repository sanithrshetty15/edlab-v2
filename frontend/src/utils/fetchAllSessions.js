const PAGE_SIZE = 100;
const MAX_PAGES = 30;

function totalOf(result) {
  return (
    result?.total_count ??
    result?.pagination?.total_count ??
    result?.total ??
    result?.sessions?.length ??
    0
  );
}

export async function fetchAllSessions(fetchPage, query, signal) {
  const first = await fetchPage({ ...query, page: 1, page_size: PAGE_SIZE }, { signal });
  const total = totalOf(first);
  const sessions = [...(first?.sessions ?? [])];
  const pages = Math.min(Math.ceil(total / PAGE_SIZE), MAX_PAGES);

  if (pages > 1) {
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, index) =>
        fetchPage({ ...query, page: index + 2, page_size: PAGE_SIZE }, { signal }),
      ),
    );
    rest.forEach((result) => sessions.push(...(result?.sessions ?? [])));
  }

  return { sessions, total_count: total };
}

export function dateKey(value) {
  return String(value ?? "").slice(0, 10);
}

export function labDateKey(isoValue) {
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}

export function dayHeading(key) {
  const [year, month, day] = String(key).split("-").map(Number);
  if (!year || !month || !day) return key;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
