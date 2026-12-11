import { useEffect, useMemo, useState } from "react";
import { doorAccessApi } from "../../../api/services";
import {
  Alert,
  AppButton,
  Badge,
  Checkbox,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  PageHeader,
  Panel,
  Select,
  Tabs,
} from "../../../components/app/Ui";
import { Modal } from "../../../components/app/Modal";
import {
  CheckIcon,
  DoorIcon,
  EditIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UsersIcon,
} from "../../../components/app/AppIcons";
import { useApiResource } from "../../../hooks/useApiResource";
import { useSilentPoll } from "../../../hooks/useSilentPoll";
import AddDoorMemberDialog from "./AddDoorMemberDialog";
import CopyToAttendanceDialog from "./CopyToAttendanceDialog";
import EditDoorMemberDialog from "./EditDoorMemberDialog";
import DeleteDoorMemberDialog from "./DeleteDoorMemberDialog";
import DoorAccessLogTab from "./DoorAccessLogTab";
import FingerprintEnrollmentPanelDoor from "./FingerprintEnrollmentPanelDoor";
import "../../../components/app/door-access.css";

const STATUS_OPTIONS = [
  { value: "all", label: "All statuses" },
  { value: "enrolled", label: "Enrolled" },
  { value: "waiting", label: "Waiting for fingerprint" },
  { value: "enrolling", label: "Enrolling" },
  { value: "failed", label: "Failed" },
  { value: "disabled", label: "Disabled" },
];

function normalizeMembers(result) {
  if (!result) return [];
  if (Array.isArray(result)) return result;
  if (Array.isArray(result.members)) return result.members;
  if (Array.isArray(result.data?.members)) return result.data.members;
  return [];
}

function replaceMembers(current, updater) {
  const list = normalizeMembers(current);
  const nextList = updater(list);
  if (current && typeof current === "object" && !Array.isArray(current)) {
    return { ...current, members: nextList };
  }
  return { success: true, members: nextList };
}

function rawStatus(member) {
  return String(member?.status || "").toLowerCase();
}

function memberStatus(member) {
  if (member?.is_active === false) {
    return { label: "Disabled", tone: "danger", bucket: "disabled" };
  }
  const status = rawStatus(member);
  if (status === "deleting") return { label: "Removing", tone: "warning", bucket: "deleting" };
  if (status === "enrolling") return { label: "Enrolling", tone: "info", bucket: "enrolling" };
  if (status === "enrolled") return { label: "Enrolled", tone: "success", bucket: "enrolled" };
  if (status === "failed") return { label: "Failed", tone: "danger", bucket: "failed" };
  return { label: "Waiting for fingerprint", tone: "warning", bucket: "waiting" };
}

function fingerprintSlot(member) {
  return (
    member?.slot ??
    member?.fingerprint_slot ??
    member?.enrollment?.fingerprint_slot ??
    member?.enrollment?.slot ??
    null
  );
}

function canRetry(member) {
  const status = rawStatus(member);
  return status === "failed" || status === "pending_enrollment";
}

function readTabFromUrl() {
  if (typeof window === "undefined") return "members";
  const value = new URLSearchParams(window.location.search).get("tab");
  return value === "log" ? "log" : "members";
}

function writeTabToUrl(value) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("tab", value);
  window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
}

function DoorRetryDialog({ member, onClose, onUpdated }) {
  const [success, setSuccess] = useState(null);

  const handleSuccess = (result) => {
    setSuccess(result?.enrollment || null);
    onUpdated?.(result?.member || { ...member, status: "enrolled" });
  };

  const handleClose = () => {
    if (!success) doorAccessApi.cancelEnrollment(member.id).catch(() => {});
    onClose?.();
  };

  return (
    <Modal
      open
      onClose={handleClose}
      title={success ? "Fingerprint enrolled" : "Enroll fingerprint"}
      description={
        success
          ? "The door reader saved the fingerprint. The member can unlock the door now."
          : `Place the member's finger on the door reader twice to enroll ${member.name}.`
      }
      size="lg"
      footer={
        success ? (
          <AppButton variant="primary" onClick={onClose}>
            Done
          </AppButton>
        ) : (
          <AppButton variant="outline" onClick={handleClose}>
            Close and keep member
          </AppButton>
        )
      }
    >
      {success ? (
        <div className="lab-add-member__success">
          <div className="lab-add-member__success-mark" aria-hidden="true">
            <CheckIcon className="h-10 w-10" />
          </div>
          <div className="lab-add-member__success-copy" role="status" aria-live="polite">
            <h3>{member.name} is enrolled for door access</h3>
            <p>The fingerprint is stored on the door reader and access is active.</p>
          </div>
          <div className="lab-door-success__summary">
            <div>
              <span>Fingerprint slot</span>
              <strong>{success.fingerprint_slot ?? fingerprintSlot(member) ?? "—"}</strong>
            </div>
            <Badge tone="success" dot>Enrolled</Badge>
          </div>
        </div>
      ) : (
        <FingerprintEnrollmentPanelDoor member={member} onSuccess={handleSuccess} />
      )}
    </Modal>
  );
}

export default function DoorAccessPage() {
  const [tab, setTab] = useState(readTabFromUrl);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [addOpen, setAddOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [editMember, setEditMember] = useState(null);
  const [deleteMember, setDeleteMember] = useState(null);
  const [retryMember, setRetryMember] = useState(null);
  const [notice, setNotice] = useState(null);
  const [copyOpen, setCopyOpen] = useState(false);

  const resource = useApiResource(
    () => doorAccessApi.listMembers(),
    "door-members",
  );

  const poll = useSilentPoll(
    (signal) => doorAccessApi.listMembers(undefined, { signal }),
    {
      intervalMs: 5000,
      onData: (result) => resource.setData(result),
    },
  );

  useEffect(() => {
    const handlePopState = () => setTab(readTabFromUrl());
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const members = useMemo(() => normalizeMembers(resource.data), [resource.data]);

  const filteredMembers = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return members.filter((member) => {
      const status = memberStatus(member);
      if (statusFilter !== "all" && status.bucket !== statusFilter) return false;
      if (!needle) return true;
      return [member.name, member.usn, member.email]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [members, search, statusFilter]);

  const filteredIds = useMemo(
    () => filteredMembers.map((member) => member.id),
    [filteredMembers],
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filteredIds.length > 0 && filteredIds.every((id) => selectedIdSet.has(id));

  const toggleMemberSelection = (id) => {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  };

  const toggleAllFiltered = () => {
    setSelectedIds((current) => {
      const currentSet = new Set(current);
      if (filteredIds.every((id) => currentSet.has(id))) {
        return current.filter((id) => !filteredIds.includes(id));
      }
      filteredIds.forEach((id) => currentSet.add(id));
      return [...currentSet];
    });
  };

  const counts = useMemo(() => {
    const result = { total: members.length, enrolled: 0, waiting: 0 };
    members.forEach((member) => {
      const status = memberStatus(member);
      if (status.bucket === "enrolled") result.enrolled += 1;
      if (status.bucket === "waiting" || status.bucket === "enrolling") result.waiting += 1;
    });
    return result;
  }, [members]);

  const changeTab = (value) => {
    setTab(value);
    writeTabToUrl(value);
  };

  const upsertMember = (updated) => {
    if (!updated?.id) return;
    resource.setData((current) =>
      replaceMembers(current, (list) => {
        const exists = list.some((member) => member.id === updated.id);
        if (!exists) return [updated, ...list];
        return list.map((member) => (member.id === updated.id ? { ...member, ...updated } : member));
      }),
    );
  };

  const handleMemberCreated = (member) => {
    upsertMember(member);
    if (rawStatus(member) === "enrolled") {
      setNotice(`Fingerprint enrolled for ${member.name}.`);
    } else if (member?.name) {
      setNotice(`${member.name} added. Enroll the fingerprint when ready.`);
    }
  };

  const handleMemberSaved = (member) => {
    upsertMember(member);
    setNotice(`${member.name} updated.`);
  };

  const handleMemberDeleted = (member) => {
    resource.setData((current) =>
      replaceMembers(current, (list) => list.filter((item) => item.id !== member.id)),
    );
    setNotice(`${member.name} removed from door access.`);
  };

  const handleEnrolled = (member) => {
    upsertMember(member);
    setNotice(`Fingerprint enrolled for ${member.name}.`);
  };

  const handleMembersCopied = (result) => {
    const created = Number(result?.created) || 0;
    const skipped = Number(result?.skipped) || 0;
    setSelectedIds([]);
    if (created > 0) {
      setNotice(
        `${created} member${created === 1 ? "" : "s"} copied to attendance${skipped ? `; ${skipped} skipped` : ""}.`,
      );
    } else if (skipped > 0) {
      setNotice(`${skipped} door member${skipped === 1 ? "" : "s"} skipped. Nothing was copied.`);
    }
  };

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
  };

  const clearSelection = () => setSelectedIds([]);

  const tabs = [
    { value: "members", label: "Members", count: counts.total },
    { value: "log", label: "Access log" },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Admin console"
        title="Door Access"
        description="Manage who can unlock the door and review every fingerprint unlock."
        actions={
          tab === "members" ? (
            <>
              <AppButton variant="primary" onClick={() => setAddOpen(true)}>
                <PlusIcon className="h-4 w-4" />
                Add door member
              </AppButton>
              <AppButton variant="outline" onClick={() => setCopyOpen(true)}>
                <UsersIcon className="h-4 w-4" /> Copy to attendance
              </AppButton>
            </>
          ) : (
            <AppButton variant="outline" onClick={() => changeTab("members")}>
              View members
            </AppButton>
          )
        }
      />

      <Tabs tabs={tabs} value={tab} onChange={changeTab} label="Door access views" />

      {notice && (
        <Alert tone="success" title="Done" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {tab === "log" ? (
        <DoorAccessLogTab />
      ) : (
        <Panel padded={false}>
          <div className="lab-toolbar lab-toolbar--wrap">
            <div className="lab-search">
              <SearchIcon className="h-4 w-4" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, USN or email"
                aria-label="Search door members"
              />
            </div>
            <div className="lab-toolbar__right">
              <div className="lab-summary-pills">
                <Badge tone="success" dot>{counts.enrolled} enrolled</Badge>
                <Badge tone="warning" dot>{counts.waiting} waiting</Badge>
                {selectedIds.length > 0 && (
                  <>
                    <Badge tone="info">{selectedIds.length} selected</Badge>
                    <AppButton
                      variant="ghost"
                      size="sm"
                      onClick={clearSelection}
                    >
                      Clear
                    </AppButton>
                  </>
                )}
              </div>
              <Select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                aria-label="Filter door members by status"
                className="lab-select--compact"
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </Select>
            </div>
          </div>

          {poll.status === "reconnecting" && members.length > 0 && (
            <div className="lab-door-list__notice">
              <Alert tone="warning" title="Live updates paused">
                The door member list could not be refreshed. Showing the last loaded records and
                retrying.
              </Alert>
            </div>
          )}

          <div className="lab-list-panel__body">
            {resource.loading && !members.length ? (
              <LoadingState rows={6} />
            ) : resource.error && !members.length ? (
              <ErrorState
                error={resource.error}
                onRetry={resource.reload}
                title="Door members are unavailable"
              />
            ) : !members.length ? (
              <EmptyState
                icon={DoorIcon}
                title="No door members yet"
                description="Add a member, then enroll their fingerprint on the door reader."
                action={
                  <AppButton variant="primary" size="sm" onClick={() => setAddOpen(true)}>
                    <PlusIcon className="h-4 w-4" />
                    Add door member
                  </AppButton>
                }
              />
            ) : !filteredMembers.length ? (
              <EmptyState
                icon={SearchIcon}
                title="No members match these filters"
                description="Try a different name, USN or status."
                action={
                  <AppButton variant="outline" size="sm" onClick={clearFilters}>
                    Clear filters
                  </AppButton>
                }
              />
            ) : (
              <div className="lab-table-wrap">
                <table className="lab-table lab-table--members lab-door-members">
                    <thead>
                      <tr>
                        <th>
                          <div className="lab-door-member-select">
                            <Checkbox
                              label={<span className="lab-sr-only">Select all filtered door members</span>}
                              checked={allFilteredSelected}
                              onChange={toggleAllFiltered}
                            />
                            <span>Member</span>
                          </div>
                        </th>
                        <th>Year</th>
                        <th>Email</th>
                        <th>Fingerprint slot</th>
                        <th>Status</th>
                        <th className="lab-door-members__actions-head">Actions</th>
                      </tr>
                    </thead>
                  <tbody>
                    {filteredMembers.map((member) => {
                      const status = memberStatus(member);
                      const slot = fingerprintSlot(member);
                      return (
                        <tr
                          key={member.id}
                          className={status.bucket === "deleting" ? "is-removing" : undefined}
                        >
                          <td data-label="Member">
                            <div className="lab-door-member-select">
                              <Checkbox
                                label={<span className="lab-sr-only">Select {member.name || "door member"}</span>}
                                checked={selectedIdSet.has(member.id)}
                                onChange={() => toggleMemberSelection(member.id)}
                              />
                              <span className="lab-member-cell">
                                <strong>{member.name || "Unnamed member"}</strong>
                                <span>{member.usn || "No USN"}</span>
                              </span>
                            </div>
                          </td>
                          <td data-label="Year">{member.year ? `Year ${member.year}` : "—"}</td>
                          <td data-label="Email">{member.email || "—"}</td>
                          <td data-label="Fingerprint slot">
                            {slot !== null && slot !== undefined ? `Slot ${slot}` : "—"}
                          </td>
                          <td data-label="Status">
                            <Badge tone={status.tone} dot>{status.label}</Badge>
                          </td>
                          <td data-label="Actions">
                            <div className="lab-door-row-actions">
                              {canRetry(member) && (
                                <AppButton
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setRetryMember(member)}
                                >
                                  <RefreshIcon className="h-3.5 w-3.5" />
                                  Retry
                                </AppButton>
                              )}
                              <IconButton
                                label={`Edit ${member.name || "door member"}`}
                                onClick={() => setEditMember(member)}
                              >
                                <EditIcon className="h-4 w-4" />
                              </IconButton>
                              <IconButton
                                label={`Delete ${member.name || "door member"}`}
                                className="lab-door-icon-danger"
                                onClick={() => setDeleteMember(member)}
                              >
                                <TrashIcon className="h-4 w-4" />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>
      )}

      {addOpen && (
        <AddDoorMemberDialog
          onClose={() => setAddOpen(false)}
          onCreated={handleMemberCreated}
        />
      )}
      {editMember && (
        <EditDoorMemberDialog
          member={editMember}
          onClose={() => setEditMember(null)}
          onSaved={handleMemberSaved}
        />
      )}
      {deleteMember && (
        <DeleteDoorMemberDialog
          member={deleteMember}
          onClose={() => setDeleteMember(null)}
          onDeleted={handleMemberDeleted}
        />
      )}
      {retryMember && (
        <DoorRetryDialog
          member={retryMember}
          onClose={() => setRetryMember(null)}
          onUpdated={handleEnrolled}
        />
      )}
      {copyOpen && (
        <CopyToAttendanceDialog
          members={members}
          selectedIds={selectedIds}
          onClose={() => setCopyOpen(false)}
          onCopied={handleMembersCopied}
        />
      )}
    </>
  );
}
