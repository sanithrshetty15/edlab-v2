import { useId, useMemo, useState } from "react";
import { doorAccessApi } from "../../../api/services";
import {
  Alert,
  AppButton,
  Badge,
  Checkbox,
  Field,
  Select,
  TextInput,
} from "../../../components/app/Ui";
import { Modal } from "../../../components/app/Modal";
import { AppLink } from "../../../components/app/Link";
import { ArrowRightIcon } from "../../../components/app/AppIcons";
import { titleCase } from "../../../utils/format";

const YEAR_OPTIONS = ["", "1", "2", "3", "4"];

const SKIP_REASON_LABELS = {
  already_imported: "Already copied to attendance",
  already_member: "A member with this USN already exists",
  inactive: "Door member is inactive",
  unnamed_slot: "Unnamed fingerprint slot",
  missing_usn: "USN is missing",
  invalid_usn: "USN is invalid",
  missing_academic_year: "Academic year is missing",
  invalid_email: "Email is not a valid address",
  email_in_use: "Email is already used by another member",
  login_id_taken: "Login ID is already taken",
  create_failed: "Member could not be created",
};

function resultList(result) {
  return Array.isArray(result?.results) ? result.results : [];
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function skippedResults(result) {
  return resultList(result).filter((item) => item.status === "skipped");
}

function skipReasonLabel(reason) {
  if (!reason) return "Skipped";
  return SKIP_REASON_LABELS[reason] || titleCase(reason);
}

function SkippedMembersTable({ results, membersByID }) {
  if (!results.length) return null;

  return (
    <>
      <p className="lab-toolbar__label">Skipped members</p>
      <div className="lab-table-wrap">
        <table className="lab-table lab-table--compact lab-copy-attendance__table">
          <thead>
            <tr>
              <th>Member</th>
              <th>USN</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {results.map((result, index) => {
              const member = membersByID.get(result.door_member_id);
              return (
                <tr key={`${result.door_member_id}-${index}`}>
                  <td data-label="Member">
                    {member?.name || `Door member #${result.door_member_id}`}
                  </td>
                  <td data-label="USN">{result.usn || member?.usn || "—"}</td>
                  <td data-label="Reason">{skipReasonLabel(result.reason)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function WarningRows({ results, membersByID }) {
  const warnings = results.filter((item) => item.warning);
  if (!warnings.length) return null;

  return (
    <>
      <p className="lab-toolbar__label">Warnings</p>
      <div className="lab-table-wrap">
        <table className="lab-table lab-table--compact lab-copy-attendance__table">
          <thead>
            <tr>
              <th>Member</th>
              <th>USN</th>
              <th>Warning</th>
            </tr>
          </thead>
          <tbody>
            {warnings.map((result, index) => {
              const member = membersByID.get(result.door_member_id);
              return (
                <tr key={`${result.door_member_id}-${index}`}>
                  <td data-label="Member">
                    {member?.name || `Door member #${result.door_member_id}`}
                  </td>
                  <td data-label="USN">{result.usn || member?.usn || "—"}</td>
                  <td data-label="Warning">{result.warning}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function CopyToAttendanceDialog({
  members = [],
  selectedIds = [],
  onClose,
  onCopied,
}) {
  const baseId = useId();
  const [values, setValues] = useState({
    branch: "",
    section: "",
    default_academic_year: "",
    include_inactive: false,
  });
  const [errors, setErrors] = useState({});
  const [requestError, setRequestError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(null);
  const [success, setSuccess] = useState(null);

  const selected = Array.isArray(selectedIds) ? selectedIds : [];
  const selectedCount = selected.length;
  const membersByID = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  );

  const scopeText = selectedCount
    ? `${selectedCount} selected door member${selectedCount === 1 ? "" : "s"} will be considered.`
    : `No members selected. All ${members.length} door member${members.length === 1 ? "" : "s"} will be considered.`;

  const update = (key) => (event) => {
    const value = key === "include_inactive" ? event.target.checked : event.target.value;
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setRequestError(null);
  };

  const buildPayload = (dryRun) => {
    const payload = {
      branch: values.branch.trim(),
      section: values.section.trim(),
      include_inactive: values.include_inactive,
      dry_run: dryRun,
    };
    if (values.default_academic_year) {
      payload.default_academic_year = Number(values.default_academic_year);
    }
    if (selectedCount) payload.door_member_ids = selected;
    return payload;
  };

  const handlePreview = async (event) => {
    event.preventDefault();
    if (loading) return;

    const nextErrors = {};
    if (!values.branch.trim()) nextErrors.branch = "Branch is required.";
    if (!values.section.trim()) nextErrors.section = "Section is required.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setLoading(true);
    setRequestError(null);
    try {
      const result = await doorAccessApi.copyMembersToAttendance(buildPayload(true));
      setPreview(result);
    } catch (error) {
      setRequestError(error);
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    const wouldCreate = numberOrZero(preview?.would_create);
    if (loading || !preview || wouldCreate === 0) return;

    setLoading(true);
    setRequestError(null);
    try {
      const result = await doorAccessApi.copyMembersToAttendance(buildPayload(false));
      setSuccess(result);
      onCopied?.(result);
    } catch (error) {
      setRequestError(error);
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (loading) return;
    setPreview(null);
    setRequestError(null);
  };

  const handleClose = () => {
    if (loading) return;
    onClose?.();
  };

  const wouldCreate = numberOrZero(preview?.would_create);
  const previewSkipped = skippedResults(preview);
  const created = numberOrZero(success?.created);
  const successSkipped = skippedResults(success);

  const footer = success ? (
    <AppButton variant="primary" onClick={handleClose}>
      Done
    </AppButton>
  ) : preview ? (
    <>
      <AppButton variant="ghost" onClick={handleBack} disabled={loading}>
        Back
      </AppButton>
      <AppButton
        variant="primary"
        onClick={handleCopy}
        loading={loading}
        disabled={wouldCreate === 0}
      >
        {wouldCreate > 0
          ? `Copy ${wouldCreate} member${wouldCreate === 1 ? "" : "s"}`
          : "Nothing to copy"}
      </AppButton>
    </>
  ) : (
    <>
      <AppButton variant="ghost" onClick={handleClose} disabled={loading}>
        Cancel
      </AppButton>
      <AppButton
        type="submit"
        form={`${baseId}-form`}
        variant="primary"
        loading={loading}
      >
        Preview
      </AppButton>
    </>
  );

  return (
    <Modal
      open
      onClose={handleClose}
      dismissible={!loading}
      title={success ? "Copy complete" : "Copy to attendance"}
      description={
        success
          ? "The copied door members are now in the attendance member list."
          : "Create attendance member records for door access members."
      }
      size="lg"
      footer={footer}
    >
      {success ? (
        <div className="lab-door-form" role="status" aria-live="polite">
          {requestError && (
            <Alert tone="danger" title="Copy failed">
              {requestError.message}
            </Alert>
          )}
          <Alert
            tone={created > 0 ? "success" : "warning"}
            title={created > 0 ? "Members copied to attendance" : "No members were copied"}
          >
            <p>
              {created} member{created === 1 ? "" : "s"} created
              {successSkipped.length > 0
                ? ` and ${successSkipped.length} skipped`
                : ""}.
            </p>
            <div className="lab-inline-link-row">
              <AppLink
                to={success.results && success.results.length > 0 && success.results[0].academic_year
                  ? `/app/members?year=${success.results[0].academic_year}`
                  : `/app/members`}
                className="lab-text-link"
              >
                Open Members
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </AppLink>
            </div>
          </Alert>
          <SkippedMembersTable results={successSkipped} membersByID={membersByID} />
          <WarningRows results={success.results} membersByID={membersByID} />
        </div>
      ) : preview ? (
        <div className="lab-door-form" role="status" aria-live="polite">
          {requestError && (
            <Alert tone="danger" title="Copy failed">
              {requestError.message}
            </Alert>
          )}
          <Alert tone="info" title="Preview ready">
            Review the result before creating any member records. Nothing has been copied yet.
          </Alert>
          <div className="lab-summary-pills">
            <Badge tone={wouldCreate > 0 ? "success" : "neutral"} dot>
              {wouldCreate} would be created
            </Badge>
            <Badge tone={previewSkipped.length > 0 ? "warning" : "neutral"} dot>
              {previewSkipped.length} skipped
            </Badge>
          </div>
          <p className="lab-door-form__note">
            {scopeText} Branch: {values.branch.trim() || "—"} · Section:{" "}
            {values.section.trim() || "—"}
            {values.default_academic_year
              ? ` · Fallback year: Year ${values.default_academic_year}`
              : ""}
          </p>
          {wouldCreate === 0 && (
            <Alert tone="warning" title="Nothing to copy">
              Every targeted door member was skipped. Adjust the door member records or include
              inactive members and preview again.
            </Alert>
          )}
          <SkippedMembersTable results={previewSkipped} membersByID={membersByID} />
          <WarningRows results={preview.results} membersByID={membersByID} />
        </div>
      ) : (
        <form
          id={`${baseId}-form`}
          className="lab-door-form"
          onSubmit={handlePreview}
          noValidate
        >
          {requestError && (
            <Alert tone="danger" title="Preview failed">
              {requestError.message}
            </Alert>
          )}
          <Alert tone="info" title="Before you copy">
            <p>{scopeText}</p>
            <p>
              Branch and section are required. Copied members start as awaiting fingerprint
              enrollment.
            </p>
          </Alert>
          <div className="lab-door-form__grid">
            <Field
              label="Branch"
              htmlFor={`${baseId}-branch`}
              error={errors.branch}
              required
            >
              <TextInput
                id={`${baseId}-branch`}
                value={values.branch}
                onChange={update("branch")}
                placeholder="CSE"
                autoComplete="off"
                autoFocus
                disabled={loading}
              />
            </Field>
            <Field
              label="Section"
              htmlFor={`${baseId}-section`}
              error={errors.section}
              required
            >
              <TextInput
                id={`${baseId}-section`}
                value={values.section}
                onChange={update("section")}
                placeholder="A"
                autoComplete="off"
                disabled={loading}
              />
            </Field>
            <Field
              label="Default academic year"
              htmlFor={`${baseId}-year`}
              hint="Used only when a door member has no year. Members without a year are skipped when this is empty."
              className="lab-span-2"
            >
              <Select
                id={`${baseId}-year`}
                value={values.default_academic_year}
                onChange={update("default_academic_year")}
                disabled={loading}
              >
                {YEAR_OPTIONS.map((option) => (
                  <option key={option || "none"} value={option}>
                    {option ? `Year ${option}` : "Use each member's year"}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field hint="Inactive door members are skipped unless this is checked.">
            <Checkbox
              label="Include inactive door members"
              checked={values.include_inactive}
              onChange={update("include_inactive")}
              disabled={loading}
            />
          </Field>
        </form>
      )}
    </Modal>
  );
}
