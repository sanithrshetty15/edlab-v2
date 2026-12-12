import { useState } from "react";
import { settingsApi } from "../../api/services";
import {
  Alert,
  AppButton,
  ErrorState,
  Field,
  Panel,
  Select,
  TextInput,
} from "../app/Ui";
import { formatDate, formatDateRange, formatLabDateTime } from "../../utils/format";

const YEARS = [1, 2, 3, 4];

function rangeLabel(from, to) {
  if (!from && !to) return "All time";
  if (from && to) return formatDateRange(from, to);
  if (from) return `From ${formatDate(from)}`;
  return `Until ${formatDate(to)}`;
}

function exportFileName(year, from, to) {
  if (from && to) return `lab-hours-year-${year}-${from}-to-${to}.pdf`;
  if (from) return `lab-hours-year-${year}-from-${from}.pdf`;
  if (to) return `lab-hours-year-${year}-until-${to}.pdf`;
  return `lab-hours-year-${year}.pdf`;
}

async function buildReportPdf(year, from, to, rows) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margin = 14;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("Lab hours report", margin, 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Year ${year} · ${rangeLabel(from, to)}`, margin, 25);
  doc.text(`Generated ${formatLabDateTime(new Date())}`, margin, 31);

  const body = [...rows]
    .sort((first, second) =>
      String(first.name || "").localeCompare(String(second.name || "")),
    )
    .map((row) => [
      row.name || "",
      row.usn || "—",
      (Number(row.total_seconds || 0) / 3600).toFixed(2),
    ]);

  autoTable(doc, {
    startY: 36,
    head: [["Name", "USN", "Hours Spent in Lab"]],
    body,
    styles: { fontSize: 9, cellPadding: 2.5, overflow: "linebreak" },
    headStyles: { fillColor: [31, 41, 55], textColor: 255, fontStyle: "bold" },
    columnStyles: {
      0: { cellWidth: 90 },
      1: { cellWidth: 45 },
      2: { cellWidth: "auto", halign: "right" },
    },
    showHead: "everyPage",
    margin: { top: 14, right: margin, bottom: 16, left: margin },
  });

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 8, {
      align: "right",
    });
  }

  return doc;
}

export default function DownloadDataPanel() {
  const [year, setYear] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [empty, setEmpty] = useState(false);
  const [validationError, setValidationError] = useState("");

  const resetFeedback = () => {
    setEmpty(false);
    setError(null);
    setValidationError("");
  };

  const handleDownload = async () => {
    if (!year || loading) return;
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setValidationError("From date must be on or before To date.");
      return;
    }

    setValidationError("");
    setError(null);
    setEmpty(false);
    setLoading(true);

    try {
      const result = await settingsApi.attendanceExport({
        academic_year: Number(year),
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      const rows = result?.rows ?? [];
      if (!rows.length) {
        setEmpty(true);
        return;
      }
      const doc = await buildReportPdf(Number(year), dateFrom, dateTo, rows);
      doc.save(exportFileName(year, dateFrom, dateTo));
    } catch (downloadError) {
      setError(downloadError);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div id="download-data-panel">
      <Panel
        title="Download data"
        subtitle="Export recorded lab hours for a year."
      >
        <div className="lab-form-stack">
          <div className="lab-form-grid lab-form-grid--3">
            <Field label="Year" htmlFor="download-year">
              <Select
                id="download-year"
                value={year}
                onChange={(event) => {
                  setYear(event.target.value);
                  resetFeedback();
                }}
              >
                <option value="">Select year</option>
                {YEARS.map((value) => (
                  <option key={value} value={value}>
                    Year {value}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="From" htmlFor="download-from" hint="Optional">
              <TextInput
                id="download-from"
                type="date"
                value={dateFrom}
                onChange={(event) => {
                  setDateFrom(event.target.value);
                  resetFeedback();
                }}
              />
            </Field>
            <Field label="To" htmlFor="download-to" hint="Optional">
              <TextInput
                id="download-to"
                type="date"
                value={dateTo}
                onChange={(event) => {
                  setDateTo(event.target.value);
                  resetFeedback();
                }}
              />
            </Field>
          </div>

          <p className="lab-muted lab-small">
            Includes all recorded sessions, regardless of earlier resets.
          </p>

          {validationError && (
            <Alert tone="danger" title="Check the dates">
              {validationError}
            </Alert>
          )}
          {empty && (
            <Alert tone="info" title="No members in this year">
              The selected year has no members, so no PDF was downloaded.
            </Alert>
          )}
          {error && <ErrorState error={error} title="Download failed" />}

          <div className="lab-settings-actions">
            <AppButton
              variant="primary"
              onClick={handleDownload}
              loading={loading}
              disabled={!year}
            >
              Download PDF
            </AppButton>
          </div>
        </div>
      </Panel>
    </div>
  );
}
