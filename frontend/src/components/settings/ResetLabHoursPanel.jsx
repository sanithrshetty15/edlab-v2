import { useEffect, useMemo, useState } from "react";
import { membersManagementApi } from "../../api/services";
import { Modal } from "../app/Modal";
import {
  Alert,
  AppButton,
  Checkbox,
  ErrorState,
  Field,
  LoadingState,
  Panel,
  Select,
  TextInput,
} from "../app/Ui";
import { formatLabDateTime, pluralize } from "../../utils/format";

const YEARS = [1, 2, 3, 4];

async function loadYearMembers(year) {
  const members = [];
  let page = 1;
  let totalPages;
  do {
    const result = await membersManagementApi.list({
      academic_year: String(year),
      page,
      per_page: 100,
    });
    members.push(...(result?.members ?? []));
    totalPages = result?.pagination?.total_pages ?? 1;
    page += 1;
  } while (page <= totalPages);
  return members;
}

export default function ResetLabHoursPanel() {
  const [year, setYear] = useState("");
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState(null);
  const [loadVersion, setLoadVersion] = useState(0);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState(null);
  const [resetResult, setResetResult] = useState(null);

  useEffect(() => {
    if (!year) return undefined;

    let cancelled = false;

    loadYearMembers(Number(year))
      .then((loaded) => {
        if (!cancelled) setMembers(loaded);
      })
      .catch((error) => {
        if (!cancelled) setMembersError(error);
      })
      .finally(() => {
        if (!cancelled) setMembersLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [year, loadVersion]);

  const handleYearChange = (value) => {
    setYear(value);
    setMembers([]);
    setMembersError(null);
    setMembersLoading(Boolean(value));
    setMemberSearch("");
    setSelectedIds([]);
    setPreview(null);
    setPreviewError(null);
    setResetResult(null);
  };

  const handleRetry = () => {
    setMembers([]);
    setMembersError(null);
    setMembersLoading(true);
    setLoadVersion((current) => current + 1);
  };

  const filteredMembers = useMemo(() => {
    const term = memberSearch.trim().toLowerCase();
    if (!term) return members;
    return members.filter((member) =>
      `${member.name || ""} ${member.usn || ""} ${member.login_id || ""}`
        .toLowerCase()
        .includes(term),
    );
  }, [members, memberSearch]);

  const allFilteredSelected =
    filteredMembers.length > 0 &&
    filteredMembers.every((member) => selectedIds.includes(member.id));

  const clearPreview = () => {
    setPreview(null);
    setPreviewError(null);
  };

  const toggleMember = (id) => {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((value) => value !== id)
        : [...current, id],
    );
    clearPreview();
    setResetResult(null);
  };

  const selectAllFiltered = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      filteredMembers.forEach((member) => next.add(member.id));
      return Array.from(next);
    });
    clearPreview();
    setResetResult(null);
  };

  const clearSelection = () => {
    setSelectedIds([]);
    clearPreview();
    setResetResult(null);
  };

  const handlePreview = async () => {
    if (!year || previewLoading) return;
    setPreviewLoading(true);
    setPreviewError(null);
    setPreview(null);
    setResetResult(null);
    try {
      const result = await membersManagementApi.resetLabHours({
        academic_year: Number(year),
        member_ids: selectedIds,
        confirm_text: "RESET",
        dry_run: true,
      });
      setPreview(result);
    } catch (error) {
      setPreviewError(error);
    } finally {
      setPreviewLoading(false);
    }
  };

  const openConfirm = () => {
    setConfirmText("");
    setResetError(null);
    setConfirmOpen(true);
  };

  const closeConfirm = () => {
    if (resetLoading) return;
    setConfirmOpen(false);
    setConfirmText("");
    setResetError(null);
  };

  const handleConfirm = async () => {
    if (confirmText !== "RESET" || resetLoading) return;
    setResetLoading(true);
    setResetError(null);
    try {
      const result = await membersManagementApi.resetLabHours({
        academic_year: Number(year),
        member_ids: selectedIds,
        confirm_text: "RESET",
        dry_run: false,
      });
      setResetResult(result);
      setPreview(null);
      setSelectedIds([]);
      setConfirmOpen(false);
      setConfirmText("");
    } catch (error) {
      setResetError(error);
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <Panel
      title="Reset lab hours"
      subtitle="Start hours from zero without deleting attendance records."
    >
      <div className="lab-form-stack">
        {resetResult && (
          <Alert tone="success" title="Lab hours reset">
            {resetResult.affected} {pluralize(resetResult.affected, "member")} reset at{" "}
            {formatLabDateTime(resetResult.reset_at)}.
          </Alert>
        )}

        <Field label="Year" htmlFor="reset-year">
          <Select
            id="reset-year"
            value={year}
            onChange={(event) => handleYearChange(event.target.value)}
          >
            <option value="">Select year</option>
            {YEARS.map((value) => (
              <option key={value} value={value}>
                Year {value}
              </option>
            ))}
          </Select>
        </Field>

        <p className="lab-muted lab-small">
          <a className="lab-text-link" href="#download-data-panel">
            Download the data first
          </a>
        </p>

        {!year ? (
          <p className="lab-muted">Choose a year to load its members.</p>
        ) : membersLoading ? (
          <LoadingState compact rows={3} label="Loading members" />
        ) : membersError ? (
          <ErrorState
            error={membersError}
            title="Members could not be loaded"
            onRetry={handleRetry}
            compact
          />
        ) : (
          <>
            <p className="lab-muted lab-small">
              {selectedIds.length > 0
                ? `${selectedIds.length} selected. Only the selected members will be reset.`
                : `No students are ticked, so the reset applies to the whole of Year ${year}.`}
            </p>

            <div className="lab-settings-checklist">
              <TextInput
                type="search"
                value={memberSearch}
                onChange={(event) => setMemberSearch(event.target.value)}
                placeholder="Search members"
                aria-label="Search members"
              />
              <div className="lab-settings-checklist__actions">
                <AppButton
                  variant="outline"
                  size="sm"
                  onClick={selectAllFiltered}
                  disabled={!filteredMembers.length || allFilteredSelected}
                >
                  Select all
                </AppButton>
                <AppButton
                  variant="ghost"
                  size="sm"
                  onClick={clearSelection}
                  disabled={!selectedIds.length}
                >
                  Clear
                </AppButton>
              </div>
              {filteredMembers.length ? (
                <div className="lab-settings-checklist__list">
                  {filteredMembers.map((member) => (
                    <Checkbox
                      key={member.id}
                      label={`${member.name}${member.usn ? ` · ${member.usn}` : ""}`}
                      checked={selectedIds.includes(member.id)}
                      onChange={() => toggleMember(member.id)}
                    />
                  ))}
                </div>
              ) : (
                <p className="lab-muted lab-small">No members match your search.</p>
              )}
            </div>

            {previewError && (
              <ErrorState error={previewError} title="Preview failed" compact />
            )}
            {preview && (
              <Alert
                tone={preview.affected > 0 ? "info" : "warning"}
                title="Preview"
              >
                {preview.affected > 0
                  ? `${preview.affected} ${pluralize(preview.affected, "member")} will be reset.`
                  : "No members will be reset for this selection."}
              </Alert>
            )}

            <div className="lab-settings-actions">
              <AppButton
                variant="outline"
                onClick={handlePreview}
                loading={previewLoading}
                disabled={membersLoading}
              >
                Preview
              </AppButton>
              {preview?.affected > 0 && (
                <AppButton variant="danger" onClick={openConfirm}>
                  Reset lab hours
                </AppButton>
              )}
            </div>
          </>
        )}
      </div>

      <Modal
        open={confirmOpen}
        onClose={closeConfirm}
        dismissible={!resetLoading}
        title="Reset lab hours"
        description="Confirm the reset before it is recorded."
        footer={
          <>
            <AppButton
              variant="ghost"
              onClick={closeConfirm}
              disabled={resetLoading}
            >
              Cancel
            </AppButton>
            <AppButton
              variant="danger"
              onClick={handleConfirm}
              disabled={confirmText !== "RESET"}
              loading={resetLoading}
            >
              Reset lab hours
            </AppButton>
          </>
        }
      >
        <div className="lab-form-stack">
          <p>
            Lab hours become 0 from now on. No login or logout records are deleted.
          </p>
          <p className="lab-muted">
            {selectedIds.length > 0
              ? `${selectedIds.length} selected ${pluralize(selectedIds.length, "member")} will be reset.`
              : `All members in Year ${year} will be reset.`}
          </p>
          <Field
            label="Type RESET to confirm"
            htmlFor="reset-confirmation-text"
            hint="The confirm button stays disabled until the word RESET is entered."
          >
            <TextInput
              id="reset-confirmation-text"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              autoComplete="off"
            />
          </Field>
          {resetError && (
            <ErrorState error={resetError} title="Reset failed" compact />
          )}
        </div>
      </Modal>
    </Panel>
  );
}