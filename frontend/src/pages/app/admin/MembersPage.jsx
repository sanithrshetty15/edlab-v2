import { useCallback, useEffect, useState } from "react";
import { membersManagementApi } from "../../../api/services";
import { useApiResource } from "../../../hooks/useApiResource";
import AddMemberDialog from "./AddMemberDialog";
import { ConfirmDialog, Modal } from "../../../components/app/Modal";
import {
  Alert,
  AppButton,
  Avatar,
  Badge,
  DefinitionList,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  PageHeader,
  Pagination,
  Panel,
  Select,
  StatusBadge,
  Tabs,
  TextInput,
} from "../../../components/app/Ui";
import {
  EditIcon,
  ExternalIcon,
  KeyIcon,
  MailIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  UserIcon,
  UsersIcon,
  XCircleIcon,
} from "../../../components/app/AppIcons";
import {
  formatDate,
  formatHoursMinutes,
  formatRelative,
  safeHttpUrl,
  titleCase,
} from "../../../utils/format";

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "pending_enrollment", label: "Awaiting fingerprint" },
  { value: "inactive", label: "Inactive" },
  { value: "deactivated", label: "Deactivated" },
];

const YEAR_TABS = [
  { value: "1", label: "Year 1" },
  { value: "2", label: "Year 2" },
  { value: "3", label: "Year 3" },
  { value: "4", label: "Year 4" },
];

function readYearFromUrl() {
  if (typeof window === "undefined") return "1";
  const value = new URLSearchParams(window.location.search).get("year");
  return ["1", "2", "3", "4"].includes(value) ? value : "1";
}

function MemberStatusBadge({ status }) {
  return (
    <StatusBadge status={status}>
      {status === "pending_enrollment" ? "Awaiting fingerprint" : undefined}
    </StatusBadge>
  );
}

function EditMemberDialog({ member, onClose, onSaved }) {
  const [name, setName] = useState(member.name || "");
  const [usn, setUsn] = useState(member.usn || "");
  const [rollNumber, setRollNumber] = useState(member.roll_number || "");
  const [academicYear, setAcademicYear] = useState(member.academic_year || "");
  const [branch, setBranch] = useState(member.branch || "");
  const [section, setSection] = useState(member.section || "");
  const [phone, setPhone] = useState(member.phone || "");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;

    const nextErrors = {};
    if (!name.trim()) nextErrors.name = "Name is required.";
    if (!usn.trim() && !rollNumber.trim()) {
      nextErrors.usn = "Enter a USN or a Roll Number.";
    }
    if (phone && !/^\+?[1-9]\d{7,14}$/.test(phone.trim())) {
      nextErrors.phone = "Use an international format such as +919876543210.";
    }
    if (academicYear && (Number(academicYear) < 1 || Number(academicYear) > 4)) {
      nextErrors.academicYear = "Academic year must be between 1 and 4.";
    }
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length) return;

    const payload = {
      name: name.trim(),
      usn: usn.trim(),
      roll_number: rollNumber.trim(),
      academic_year: academicYear,
      branch: branch.trim(),
      section: section.trim(),
      phone: phone.trim(),
    };

    const unchanged = Object.entries(payload).every(([key, value]) => {
      const current = member[key];
      if (key === "academic_year") return String(current || "") === String(value || "");
      return String(current || "") === String(value || "");
    });
    if (unchanged) {
      setFormError(new Error("No fields have changed."));
      return;
    }

    setSaving(true);
    try {
      const result = await membersManagementApi.updateFields(member.id, payload);
      onSaved(result);
      onClose();
    } catch (error) {
      setFormError(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Edit official member fields"
      description="These fields are part of the official member record."
      size="lg"
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </AppButton>
          <AppButton form="edit-member-form" type="submit" variant="primary" loading={saving}>
            Save fields
          </AppButton>
        </>
      }
    >
      <form id="edit-member-form" className="lab-form-stack" onSubmit={handleSubmit} noValidate>
        {formError && (
          <Alert tone="danger" title="Member could not be updated">
            {formError.message}
          </Alert>
        )}

        <div className="lab-form-grid">
          <Field label="Full name" htmlFor="member-name" error={errors.name} required>
            <TextInput
              id="member-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={saving}
            />
          </Field>
          <Field
            label="USN"
            htmlFor="member-usn"
            error={errors.usn}
            hint="Provide either a USN or a Roll Number."
          >
            <TextInput
              id="member-usn"
              value={usn}
              onChange={(event) => setUsn(event.target.value)}
              disabled={saving}
            />
          </Field>
          <Field
            label="Roll number"
            htmlFor="member-roll"
            error={errors.rollNumber}
          >
            <TextInput
              id="member-roll"
              value={rollNumber}
              onChange={(event) => setRollNumber(event.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="Academic year" htmlFor="member-year" error={errors.academicYear}>
            <Select
              id="member-year"
              value={academicYear}
              onChange={(event) => setAcademicYear(event.target.value)}
              disabled={saving}
            >
              <option value="">Not set</option>
              {[1, 2, 3, 4].map((year) => (
                <option key={year} value={year}>Year {year}</option>
              ))}
            </Select>
          </Field>
          <Field label="Branch" htmlFor="member-branch">
            <TextInput
              id="member-branch"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="Section" htmlFor="member-section">
            <TextInput
              id="member-section"
              value={section}
              onChange={(event) => setSection(event.target.value)}
              disabled={saving}
            />
          </Field>
        </div>

        <Field
          label="Phone"
          htmlFor="member-phone"
          hint="Changing the phone updates the linked user record as well."
          error={errors.phone}
        >
          <TextInput
            id="member-phone"
            type="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+919876543210"
            disabled={saving}
          />
        </Field>
      </form>
    </Modal>
  );
}

function MemberDetail({
  member,
  loading,
  error,
  onClose,
  onEdit,
  onEnroll,
  onForceReset,
  onDeactivate,
  onStatusChange,
  statusBusy,
}) {
  const [summary, setSummary] = useState(null);
  const [summaryResetAt, setSummaryResetAt] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState(null);
  const memberId = member?.id;

  const fetchSummary = useCallback(async () => {
    if (!memberId) return;
    setSummary(null);
    setSummaryResetAt(null);
    setSummaryError(null);
    setSummaryLoading(true);
    try {
      const result = await membersManagementApi.attendanceSummary(memberId);
      setSummary(result.summary);
      setSummaryResetAt(result.reset_at || null);
    } catch (fetchError) {
      setSummaryError(fetchError);
    } finally {
      setSummaryLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    if (!memberId) return undefined;
    const timeoutId = window.setTimeout(() => {
      fetchSummary();
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [fetchSummary, memberId]);

  const labHourItems = summary
    ? [
        { label: "Since last reset", value: formatHoursMinutes(summary.AllTimeSeconds) },
        { label: "Today", value: formatHoursMinutes(summary.TodaySeconds) },
        { label: "This week", value: formatHoursMinutes(summary.ThisWeekSeconds) },
        { label: "This month", value: formatHoursMinutes(summary.ThisMonthSeconds) },
        ...(summaryResetAt ? [{ label: "Last reset", value: formatDate(summaryResetAt) }] : []),
      ]
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={member?.name || "Member record"}
      description={member ? `${member.login_id || "No login ID"} · ${member.email || "No email"}` : undefined}
      size="lg"
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose}>Close</AppButton>
          <AppButton variant="outline" onClick={onForceReset} disabled={!member}>
            <KeyIcon className="h-4 w-4" />
            Force password reset
          </AppButton>
          <AppButton variant="outline" onClick={onEdit} disabled={!member}>
            <EditIcon className="h-4 w-4" />
            Edit fields
          </AppButton>
          {member?.status === "pending_enrollment" && (
            <AppButton variant="primary" onClick={onEnroll}>
              <ShieldIcon className="h-4 w-4" />
              Fingerprint enrollment
            </AppButton>
          )}
        </>
      }
    >
      {loading ? (
        <LoadingState rows={8} />
      ) : error ? (
        <ErrorState error={error} title="Member could not be loaded" />
      ) : member ? (
        <div className="lab-member-detail">
          <div className="lab-member-detail__identity">
            <Avatar name={member.name} size="lg" />
            <div>
              <div className="lab-member-detail__badges">
                <MemberStatusBadge status={member.status} />
              </div>
              <p className="lab-muted lab-small">
                Member since {formatDate(member.created_at)}
              </p>
            </div>
          </div>

          <div className="lab-member-detail__section">
            <h3>Lab hours</h3>
            {summaryLoading ? (
              <LoadingState rows={2} compact label="Loading lab hours" />
            ) : summaryError ? (
              <ErrorState
                error={summaryError}
                title="Lab hours could not be loaded"
                onRetry={fetchSummary}
                compact
              />
            ) : summary ? (
              <DefinitionList items={labHourItems} />
            ) : null}
          </div>

          <div className="lab-member-detail__section">
            <h3>Status</h3>
            {member.status === "pending_enrollment" ? (
              <Alert tone="warning" title="Fingerprint enrollment required">
                This account cannot be activated until the member completes two matching
                fingerprint scans on the enrollment reader.
              </Alert>
            ) : (
              <div className="lab-member-detail__status-actions">
                {["active", "inactive", "deactivated"].map((status) => (
                  <AppButton
                    key={status}
                    variant={member.status === status ? "primary" : "outline"}
                    size="sm"
                    disabled={member.status === status || Boolean(statusBusy)}
                    loading={statusBusy === status}
                    onClick={() => onStatusChange(status)}
                  >
                    {titleCase(status)}
                  </AppButton>
                ))}
              </div>
            )}
          </div>

          <DefinitionList
            items={[
              { label: "Login ID", value: member.login_id },
              { label: "USN", value: member.usn },
              { label: "Roll number", value: member.roll_number },
              { label: "Academic year", value: member.academic_year ? `Year ${member.academic_year}` : "—" },
              { label: "Branch", value: member.branch },
              { label: "Section", value: member.section },
              { label: "Email", value: member.email },
              { label: "Phone", value: member.phone || "—" },
            ]}
          />

          <div className="lab-member-detail__section">
            <h3>Account</h3>
            <ul className="lab-contact-list">
              <li>
                <ShieldIcon className="h-4 w-4" />
                <div>
                  <span>User account</span>
                  <strong>
                    {member.user?.active ? "Active" : "Inactive"} · {titleCase(member.user?.role)}
                  </strong>
                </div>
              </li>
              <li>
                <MailIcon className="h-4 w-4" />
                <div>
                  <span>Account email</span>
                  <strong>{member.user?.email || member.email || "—"}</strong>
                </div>
              </li>
              <li>
                <UserIcon className="h-4 w-4" />
                <div>
                  <span>Last updated</span>
                  <strong>{member.updated_at ? formatRelative(member.updated_at) : "—"}</strong>
                </div>
              </li>
            </ul>
          </div>

          <div className="lab-member-detail__section">
            <h3>Profile</h3>
            <p className="lab-profile-bio">
              {member.bio || "No bio provided."}
            </p>
            {Array.isArray(member.interests) && member.interests.length > 0 && (
              <div className="lab-interest-chips">
                {member.interests.map((interest) => (
                  <Badge key={interest} tone="neutral">{interest}</Badge>
                ))}
              </div>
            )}
            <div className="lab-social-links">
              {[
                ["GitHub", member.github_url],
                ["LinkedIn", member.linkedin_url],
                ["Portfolio", member.portfolio_url],
              ].map(([label, value]) => {
                const url = safeHttpUrl(value);
                if (!url) return null;
                return (
                  <a key={label} href={url} target="_blank" rel="noreferrer noopener" className="lab-social-link">
                    {label}
                    <ExternalIcon className="h-3.5 w-3.5" />
                  </a>
                );
              })}
            </div>
          </div>

          {member.status !== "pending_enrollment" && (
            <div className="lab-member-detail__danger">
              <div>
                <h3>Deactivate member</h3>
                <p>Revokes access and marks the member record as deactivated.</p>
              </div>
              <AppButton variant="danger" onClick={onDeactivate}>
                <XCircleIcon className="h-4 w-4" />
                Deactivate
              </AppButton>
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}

export default function MembersPage() {
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState(() => ({
    search: "",
    status: "",
    year: readYearFromUrl(),
    page: 1,
  }));
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [actionBusy, setActionBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [actionError, setActionError] = useState(null);

  const query = {
    page: filters.page,
    per_page: 20,
    search: filters.search || undefined,
    status: filters.status || undefined,
    academic_year: filters.year,
  };

  const resource = useApiResource(
    () => membersManagementApi.list(query),
    `members-${JSON.stringify(query)}`,
  );

  const members = resource.data?.members ?? [];

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("year") === filters.year) return;
    url.searchParams.set("year", filters.year);
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, [filters.year]);

  useEffect(() => {
    const handlePopState = () => {
      setFilters((current) => ({ ...current, year: readYearFromUrl(), page: 1 }));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const handleYearChange = (year) => {
    if (year === filters.year) return;
    setFilters((current) => ({ ...current, year, page: 1 }));
    const url = new URL(window.location.href);
    url.searchParams.set("year", year);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };

  const loadMember = async (id) => {
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const result = await membersManagementApi.get(id);
      setDetail(result.member);
    } catch (error) {
      setDetailError(error);
    } finally {
      setDetailLoading(false);
    }
  };

  const refreshMember = async () => {
    if (!selectedId) return;
    const result = await membersManagementApi.get(selectedId);
    setDetail(result.member);
  };

  const handleStatusChange = async (status) => {
    if (!detail || actionBusy) return;
    setActionBusy(status);
    setActionError(null);
    try {
      const result = await membersManagementApi.updateStatus(detail.id, status);
      setDetail((current) => ({ ...current, ...result.member }));
      setNotice(`Member status changed to ${status}.`);
      resource.reload();
    } catch (error) {
      setActionError(error);
    } finally {
      setActionBusy(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    setActionBusy(confirmAction.type);
    setActionError(null);
    try {
      if (confirmAction.type === "reset") {
        const result = await membersManagementApi.forcePasswordReset(confirmAction.member.id);
        setDetail((current) => current ? { ...current, must_change_password: true } : current);
        setNotice(result.message || "Password reset forced.");
      } else if (confirmAction.type === "deactivate") {
        await membersManagementApi.deactivate(confirmAction.member.id);
        setNotice("Member account deactivated.");
        setDetail(null);
        setSelectedId(null);
        resource.reload();
      }
      setConfirmAction(null);
    } catch (error) {
      setActionError(error);
    } finally {
      setActionBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Admin console"
        title="Members"
        description="Search, review and manage official member records."
        actions={
          <AppButton variant="primary" onClick={() => setAdding({})}>
            <PlusIcon className="h-4 w-4" />
            Add member
          </AppButton>
        }
      />

      {notice && (
        <Alert tone="success" title="Done" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {actionError && (
        <Alert tone="danger" title="Action failed" onDismiss={() => setActionError(null)}>
          {actionError.message}
        </Alert>
      )}

      <Panel padded={false}>
        <form
          className="lab-toolbar lab-toolbar--wrap"
          onSubmit={(event) => {
            event.preventDefault();
            setFilters((current) => ({ ...current, search: searchInput.trim(), page: 1 }));
          }}
        >
          <Tabs
            tabs={YEAR_TABS}
            value={filters.year}
            onChange={handleYearChange}
            label="Filter by academic year"
          />
          <div className="lab-toolbar__right">
            <div className="lab-search">
              <SearchIcon className="h-4 w-4" />
              <input
                type="search"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search by member name"
                aria-label="Search members by name"
              />
            </div>
            <Select
              value={filters.status}
              onChange={(event) =>
                setFilters((current) => ({ ...current, status: event.target.value, page: 1 }))
              }
              aria-label="Filter by status"
              className="lab-select--compact"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </Select>
            <AppButton type="submit" variant="outline" size="sm">
              Apply
            </AppButton>
          </div>
        </form>

        <div className="lab-list-panel__body">
          {resource.loading ? (
            <LoadingState rows={8} />
          ) : resource.error ? (
            <ErrorState error={resource.error} onRetry={resource.reload} title="Member records are unavailable" />
          ) : members.length === 0 ? (
            <EmptyState
              icon={UsersIcon}
              title="No members found"
              description="Adjust the search or filters to find a member record."
            />
          ) : (
            <div className="lab-table-wrap">
              <table className="lab-table lab-table--members">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Year</th>
                    <th className="lab-col-branch">Branch / Section</th>
                    <th>Status</th>
                    <th>Hours</th>
                    <th className="lab-col-joined">Joined</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr
                      key={member.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`View ${member.name}`}
                      onClick={() => loadMember(member.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          loadMember(member.id);
                        }
                      }}
                    >
                      <td>
                        <div className="lab-member-cell">
                          <Avatar name={member.name} size="sm" />
                          <div>
                            <strong>{member.name}</strong>
                            <span>
                              {member.usn ||
                                (member.roll_number ? `Roll ${member.roll_number}` : "No USN")}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{member.academic_year ? `Year ${member.academic_year}` : "—"}</td>
                      <td className="lab-col-branch">
                        {member.branch || "—"}
                        {member.section ? ` · ${member.section}` : ""}
                      </td>
                      <td>
                        <MemberStatusBadge status={member.status} />
                      </td>
                      <td>{formatHoursMinutes(member.total_seconds)}</td>
                      <td className="lab-col-joined">{formatDate(member.created_at)}</td>
                      <td>
                        <div className="lab-member-row-actions">
                          {member.status === "pending_enrollment" && (
                            <AppButton
                              variant="outline"
                              size="sm"
                              onClick={(event) => {
                                event.stopPropagation();
                                setAdding({ resumeMember: member });
                              }}
                              onKeyDown={(event) => event.stopPropagation()}
                            >
                              Resume enrollment
                            </AppButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {resource.data?.pagination && (
          <Pagination
            page={resource.data.pagination.page}
            totalPages={resource.data.pagination.total_pages}
            totalCount={resource.data.pagination.total_count}
            onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
            loading={resource.loading}
          />
        )}
      </Panel>

      {(selectedId || detailLoading) && (
        <MemberDetail
          member={detail}
          loading={detailLoading}
          error={detailError}
          statusBusy={actionBusy}
          onClose={() => {
            setSelectedId(null);
            setDetail(null);
            setDetailError(null);
          }}
          onEdit={() => setEditing(detail)}
          onEnroll={() => {
            const pendingMember = detail;
            setSelectedId(null);
            setDetail(null);
            setDetailError(null);
            setAdding({ resumeMember: pendingMember });
          }}
          onForceReset={() => setConfirmAction({ type: "reset", member: detail })}
          onDeactivate={() => setConfirmAction({ type: "deactivate", member: detail })}
          onStatusChange={handleStatusChange}
        />
      )}

      {adding && (
        <AddMemberDialog
          key={adding.resumeMember?.id ?? "new"}
          resumeMember={adding.resumeMember || null}
          onClose={(result) => {
            setAdding(null);
            if (result?.notice) setNotice(result.notice);
            resource.reload();
          }}
onCreated={(result) => {
      setNotice(null);
      const year = result?.member?.academic_year || "1";
      setFilters((current) => ({ ...current, page: 1, year }));
      resource.reload();
    }}
          onFinalized={(result) => {
            setNotice(result?.message || "Fingerprint enrollment complete. Member activated.");
            resource.reload();
          }}
          onViewMember={(member) => {
            setAdding(null);
            resource.reload();
            loadMember(member.id);
          }}
        />
      )}

      {editing && (
        <EditMemberDialog
          key={editing.id}
          member={editing}
          onClose={() => setEditing(null)}
          onSaved={async (result) => {
            setNotice(result.message || "Member fields updated.");
            const year = result?.member?.academic_year || filters.year || "1";
            setFilters((current) => ({ ...current, page: 1, year }));
            try {
              await refreshMember();
            } catch (error) {
              setActionError(error);
            }
          }}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirmAction}
        title={
          confirmAction?.type === "reset"
            ? "Force a password reset?"
            : "Deactivate this member?"
        }
        description={
          confirmAction?.type === "reset"
            ? `${confirmAction?.member?.name || "This member"} will be required to set a new password on the next sign-in.`
            : `${confirmAction?.member?.name || "This member"} will lose access and the record will be marked deactivated.`
        }
        confirmLabel={confirmAction?.type === "reset" ? "Force reset" : "Deactivate member"}
        destructive={confirmAction?.type === "deactivate"}
        loading={Boolean(actionBusy)}
      />
    </>
  );
}
