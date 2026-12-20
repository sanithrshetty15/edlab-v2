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

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const templateDataUrl = await new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.src = "../../assets/images/lab-hours-template.png";
  });

  doc.addImage(templateDataUrl, "JPEG", 0, 0, pageWidth, pageHeight, "lab-template", "FAST");

  const body = [...rows].map((row, index) => {
    const hours = Number(row.total_seconds || 0) / 3600;
    const totalSeconds = Math.round(hours * 3600);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    const timeStr = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return [index + 1, row.name || "", row.usn || "", timeStr];
  });

  autoTable(doc, {
    startY: 140,
    head: [["SL. NO", "NAME", "USN", "TIME SPENT (HH:MM:SS)"]],
    body,
    styles: {
      font: "helvetica",
      fontSize: 10,
      cellPadding: 6,
      overflow: "visible",
      fillColor: false,
      valign: "middle",
    },
    headStyles: {
      fillColor: ["#ececec"],
      textColor: "#000",
      fontStyle: "bold",
      fontSize: 9,
      minCellHeight: 26,
      halign: "center",
      valign: "middle",
      overflow: "visible",
    },
    columnStyles: {
      0: { cellWidth: 45, halign: "center" },
      1: { cellWidth: 200, halign: "left" },
      2: { cellWidth: 120, halign: "left" },
      3: { cellWidth: 142, halign: "right" },
    },
    theme: "grid",
    showHead: "everyPage",
    margin: { top: 140, left: 44, right: 44, bottom: 50 },
    tableLineStyle: {
      lineColor: "#222222",
      lineWidth: 0.7,
    },
    headLineStyle: {
      lineColor: "#222222",
      lineWidth: 0.7,
    },
    willDrawPage: (data) => {
      doc.addImage("lab-template", "JPEG", 0, 0, pageWidth, pageHeight);
    },
  });

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    doc.text(
      `Page ${page} of ${pageCount}`,
      pageWidth - 44,
      pageHeight - 8,
      { align: "right" }
    );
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
