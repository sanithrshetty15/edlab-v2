import { useEffect, useRef, useState } from "react";
import { attendanceTerminalsApi, membersManagementApi } from "../../../api/services";
import {
  Alert,
  AppButton,
  Avatar,
  Badge,
  Field,
  SegmentedControl,
  Select,
  TextInput,
} from "../../../components/app/Ui";
import { Modal } from "../../../components/app/Modal";
import { ActionButton } from "../../../components/ui/action-button/ActionButton";
import FingerprintEnrollmentPanel from "./FingerprintEnrollmentPanel";
import MemberRegistrationProgress from "./MemberRegistrationProgress";

const REGISTRATION_ACADEMIC_YEARS = [1, 2, 3, 4];

const IDENTIFIER_TYPE_OPTIONS = [
  { value: "usn", label: "USN" },
  { value: "roll_number", label: "Roll Number" },
];

const INITIAL_VALUES = {
  name: "",
  academic_year: "1",
  identifier_type: "",
  identifier: "",
  branch: "",
  section: "",
  email: "",
  phone: "",
};

function mapCreateMemberError(error, isUSN) {
  const message = String(error?.message || "");
  const details = Array.isArray(error?.details) ? error.details : [];
  const all = [message, ...details].join(" | ");
  const fieldErrors = {};

  if (/branch is required/i.test(all)) fieldErrors.branch = "Branch is required.";
  if (/section is required/i.test(all)) fieldErrors.section = "Section is required.";
  if (/academic year/i.test(all)) fieldErrors.academic_year = "Academic year must be between 1 and 4.";
  if (/valid gmail address/i.test(all)) {
    fieldErrors.email = "Enter a valid Gmail address ending in @gmail.com.";
  }
  if (/an account with this email already exists/i.test(all)) {
    fieldErrors.email = "An account with this email already exists.";
  }
  if (/this usn is already registered/i.test(all)) {
    fieldErrors.identifier = "This USN is already registered.";
  }
  if (/this roll number is already registered/i.test(all)) {
    fieldErrors.identifier = "This roll number is already registered.";
  }
  if (/login id is already registered/i.test(all)) {
    fieldErrors.identifier = isUSN
      ? "This USN is already registered."
      : "This roll number is already registered.";
  }
  if (/phone number already exists/i.test(all)) {
    fieldErrors.phone = "An account with this phone number already exists.";
  }
  if (/valid phone number/i.test(all)) {
    fieldErrors.phone = "Use an international format such as +919876543210.";
  }
  if (/usn must be/i.test(all)) fieldErrors.identifier = "USN must be 6-15 letters and digits.";
  if (/roll number contains/i.test(all)) {
    fieldErrors.identifier = "Roll Number contains invalid characters.";
  }

  if (Object.keys(fieldErrors).length) {
    return { fieldErrors, banner: null };
  }
  return { fieldErrors: null, banner: error };
}

function findPendingMember(identifier, identifierType) {
  const needle = identifier.trim().toLowerCase();
  if (!needle) return Promise.resolve(null);
  return membersManagementApi
    .list({ search: identifier.trim(), status: "pending_enrollment", per_page: 10 })
    .then((result) => {
      const members = result?.members ?? [];
      return (
        members.find((member) => {
          const value = identifierType === "usn" ? member.usn : member.roll_number;
          return String(value || "").trim().toLowerCase() === needle;
        }) || null
      );
    });
}

function SuccessScreen({ member, enrollment }) {
  return (
    <div className="lab-add-member__success">
      <div className="lab-add-member__success-mark" aria-hidden="true">
        <span className="lab-add-member__success-ripple" />
        <svg viewBox="0 0 52 52" focusable="false">
          <circle className="lab-add-member__success-circle" cx="26" cy="26" r="23" />
          <path className="lab-add-member__success-check" d="M15 27.5 22.5 35 37 18.5" />
        </svg>
      </div>
      <div className="lab-add-member__success-copy" role="status" aria-live="polite">
        <h3>{member.name} is now active</h3>
        <p>The member record is saved and the fingerprint was enrolled successfully.</p>
      </div>
      <div className="lab-add-member__summary">
        <div className="lab-add-member__summary-head">
          <Avatar name={member.name} />
          <div>
            <strong>{member.name}</strong>
            <span>{member.login_id || member.email || "Login ID pending"}</span>
          </div>
          <Badge tone="success" dot>Active</Badge>
        </div>
        <dl className="lab-add-member__summary-grid">
          <div>
            <dt>Academic year</dt>
            <dd>{member.academic_year ? `Year ${member.academic_year}` : "—"}</dd>
          </div>
          <div>
            <dt>Branch</dt>
            <dd>{member.branch || "—"}</dd>
          </div>
          <div>
            <dt>Section</dt>
            <dd>{member.section || "—"}</dd>
          </div>
          <div>
            <dt>Fingerprint slot</dt>
            <dd>{enrollment?.fingerprint_slot ?? "—"}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

export default function AddMemberDialog({
  resumeMember = null,
  onClose,
  onCreated,
  onFinalized,
  onViewMember,
}) {
  const [step, setStep] = useState(resumeMember ? 2 : 1);
  const [member, setMember] = useState(resumeMember);
  const [success, setSuccess] = useState(null);
  const [values, setValues] = useState(INITIAL_VALUES);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [branchOptions, setBranchOptions] = useState(["CSE"]);
  const [sectionOptions, setSectionOptions] = useState(["A", "B", "C"]);
  const [pendingMatch, setPendingMatch] = useState(null);
  const [stopOpen, setStopOpen] = useState(false);
  const [stopMode, setStopMode] = useState(null);
  const [stopError, setStopError] = useState(null);

  const savingRef = useRef(false);
  const stopModeRef = useRef(null);
  const sessionRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    membersManagementApi
      .list({ per_page: 100 })
      .then((result) => {
        if (cancelled) return;
        const list = result?.members ?? [];
        const branches = [...new Set(list.map((item) => (item.branch || "").trim()).filter(Boolean))];
        const sections = [...new Set(list.map((item) => (item.section || "").trim()).filter(Boolean))];
        if (branches.length) setBranchOptions(branches.sort());
        if (sections.length) setSectionOptions(sections.sort());
      })
      .catch(() => {
        // Keep the default options when the list cannot be loaded.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const identifierLabel =
    values.identifier_type === "usn"
      ? "USN"
      : values.identifier_type === "roll_number"
        ? "Roll Number"
        : "Identifier";
  const loginIdSource =
    values.identifier_type === "usn"
      ? "USN"
      : values.identifier_type === "roll_number"
        ? "Roll Number"
        : "selected identifier";

  const update = (key) => (event) => {
    setValues((current) => ({ ...current, [key]: event.target.value }));
  };

  const updateIdentifierType = (identifierType) => {
    setValues((current) => {
      if (current.identifier_type === identifierType) return current;
      return { ...current, identifier_type: identifierType, identifier: "" };
    });
    setErrors((current) => ({
      ...current,
      identifierType: undefined,
      identifier: undefined,
    }));
    setPendingMatch(null);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
  };

  const createMember = async () => {
    if (savingRef.current) throw new Error("Member creation is already running.");

    const identifier = values.identifier.trim();
    const nextErrors = {};
    if (!values.name.trim()) nextErrors.name = "Name is required.";
    if (!values.identifier_type) {
      nextErrors.identifierType = "Select USN or Roll Number.";
    }
    if (!identifier) {
      nextErrors.identifier = `${identifierLabel} is required.`;
    } else if (values.identifier_type === "usn" && !/^[A-Z0-9]{6,15}$/i.test(identifier)) {
      nextErrors.identifier = "USN must be 6-15 letters and digits.";
    } else if (values.identifier_type === "roll_number" && !/^[\w-]+$/.test(identifier)) {
      nextErrors.identifier = "Roll Number contains invalid characters.";
    }
    if (!values.branch.trim()) nextErrors.branch = "Branch is required.";
    if (!values.section.trim()) nextErrors.section = "Section is required.";
    if (values.email.trim() && !/^[^\s@]+@gmail\.com$/i.test(values.email.trim())) {
      nextErrors.email = "Enter a valid Gmail address ending in @gmail.com.";
    }
    if (values.phone.trim() && !/^\+?[1-9]\d{7,14}$/.test(values.phone.trim())) {
      nextErrors.phone = "Use an international format such as +919876543210.";
    }

    setErrors(nextErrors);
    setFormError(null);
    setPendingMatch(null);
    if (Object.keys(nextErrors).length) {
      throw new Error("Check the highlighted member details.");
    }

    const isUSN = values.identifier_type === "usn";
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await membersManagementApi.create({
        name: values.name.trim(),
        academic_year: Number(values.academic_year),
        identifier_type: values.identifier_type,
        usn: isUSN ? identifier.toUpperCase() : "",
        roll_number: isUSN ? "" : identifier,
        branch: values.branch.trim(),
        section: values.section.trim(),
        email: values.email.trim().toLowerCase(),
        phone: values.phone.trim(),
      });
      if (!result?.member) {
        throw new Error("The member record was created but the response was incomplete.");
      }
      return result;
    } catch (error) {
      const mapped = mapCreateMemberError(error, isUSN);
      if (mapped.fieldErrors) {
        setErrors((current) => ({ ...current, ...mapped.fieldErrors }));
      }
      if (mapped.banner) {
        setFormError(mapped.banner);
      }
      if (mapped.fieldErrors?.identifier) {
        findPendingMember(identifier, values.identifier_type)
          .then((match) => {
            if (match) setPendingMatch(match);
          })
          .catch(() => {});
      }
      savingRef.current = false;
      setSaving(false);
      throw error;
    }
  };

  const finishCreateMember = (result) => {
    savingRef.current = false;
    setSaving(false);
    setMember(result.member);
    setStep(2);
    onCreated?.(result);
  };

  const resumePendingMember = (match) => {
    setMember(match);
    setStep(2);
    setPendingMatch(null);
    setFormError(null);
    setErrors({});
    onCreated?.({ member: match, resumed: true });
  };

  const handleSessionChange = (info) => {
    sessionRef.current = info;
  };

  const cancelActiveSession = async () => {
    const info = sessionRef.current;
    const activeSession = info?.session;
    if (!activeSession?.is_active || !info?.terminalId) return;
    try {
      await attendanceTerminalsApi.cancelEnrollment(info.terminalId, activeSession.session_uid);
    } catch (error) {
      if (error?.status === 404 || error?.status === 409) return;
      throw error;
    }
  };

  const stopKeepAction = async () => {
    if (stopModeRef.current) return undefined;
    stopModeRef.current = "keep";
    setStopMode("keep");
    setStopError(null);
    try {
      await cancelActiveSession();
      return member;
    } catch (error) {
      setStopError(error);
      setStopMode(null);
      stopModeRef.current = null;
      throw error;
    }
  };

  const finishStopKeep = () => {
    stopModeRef.current = null;
    onClose?.({
      notice: `${member?.name || "The member"} is saved and awaiting fingerprint enrollment.`,
    });
  };

  const stopDiscardAction = async () => {
    if (stopModeRef.current) return undefined;
    stopModeRef.current = "discard";
    setStopMode("discard");
    setStopError(null);
    try {
      await cancelActiveSession();
      try {
        await membersManagementApi.cancelFingerprintEnrollment(member.id);
      } catch (error) {
        if (error?.status !== 404) throw error;
      }
      return member;
    } catch (error) {
      setStopError(error);
      setStopMode(null);
      stopModeRef.current = null;
      throw error;
    }
  };

  const finishStopDiscard = () => {
    stopModeRef.current = null;
    onClose?.({
      notice: "Registration discarded. The pending member was removed.",
    });
  };

  const handleSuccess = (result) => {
    const completedMember = result?.member || member;
    setMember(completedMember);
    setSuccess({ member: completedMember, enrollment: result?.enrollment || null });
    onFinalized?.(result);
  };

  const handleAddAnother = () => {
    setSuccess(null);
    setMember(null);
    setStep(1);
    setValues(INITIAL_VALUES);
    setErrors({});
    setFormError(null);
    setPendingMatch(null);
    setStopOpen(false);
    setStopMode(null);
    setStopError(null);
    stopModeRef.current = null;
    sessionRef.current = null;
  };

  const handleViewMember = () => {
    const target = success?.member || member;
    if (target) onViewMember?.(target);
  };

  const showingStop = step === 2 && !success && stopOpen;

  const handleRequestClose = () => {
    if (showingStop) {
      if (!stopModeRef.current) {
        setStopOpen(false);
        setStopError(null);
      }
      return;
    }
    if (step === 2 && !success) {
      setStopOpen(true);
      setStopError(null);
      return;
    }
    onClose?.();
  };

  const title = showingStop
    ? "Stop registration?"
    : success
      ? "Member registered"
      : step === 2
        ? "Add member · Fingerprint"
        : "Add member";

  const description = showingStop
    ? `${member?.name || "This member"} is saved but has not completed fingerprint enrollment.`
    : success
      ? "The member record is active and ready to use."
      : step === 2
        ? "Ask the member to place the same finger on the sensor twice."
        : "Create the member record, then enroll a fingerprint.";

  const footer = showingStop ? (
    <>
      <AppButton
        variant="ghost"
        onClick={() => {
          setStopOpen(false);
          setStopError(null);
        }}
        disabled={Boolean(stopMode)}
      >
        Keep registering
      </AppButton>
      <ActionButton
        variant="outline"
        idleLabel="Keep as awaiting fingerprint"
        loadingLabel="Saving member"
        successLabel="Saved"
        errorLabel="Try again"
        onAction={stopKeepAction}
        onSuccess={finishStopKeep}
        disabled={stopMode === "discard"}
      />
      <ActionButton
        variant="danger"
        idleLabel="Discard member"
        loadingLabel="Discarding member"
        successLabel="Discarded"
        errorLabel="Try again"
        onAction={stopDiscardAction}
        onSuccess={finishStopDiscard}
        disabled={stopMode === "keep"}
      />
    </>
  ) : success ? (
    <>
      <AppButton variant="ghost" onClick={handleAddAnother}>
        Add another member
      </AppButton>
      <AppButton variant="outline" onClick={handleViewMember}>
        View member
      </AppButton>
      <AppButton variant="primary" onClick={() => onClose?.()}>
        Done
      </AppButton>
    </>
  ) : step === 2 ? (
    <AppButton variant="ghost" onClick={handleRequestClose}>
      Stop registration
    </AppButton>
  ) : (
    <>
      <AppButton variant="ghost" onClick={() => onClose?.()} disabled={saving}>
        Cancel
      </AppButton>
      <ActionButton
        form="add-member-form"
        type="submit"
        variant="filled"
        idleLabel="Continue to fingerprint"
        loadingLabel="Creating member"
        successLabel="Member created"
        errorLabel="Try again"
        onAction={createMember}
        onSuccess={finishCreateMember}
      />
    </>
  );

  return (
    <Modal
      open
      onClose={handleRequestClose}
      title={title}
      description={description}
      size="lg"
      className="lab-add-member-modal"
      dismissible={!stopMode}
      footer={footer}
    >
      <div className="lab-add-member">
        <MemberRegistrationProgress current={success ? 3 : step} />

        {showingStop ? (
          <div className="lab-add-member__stop">
            <p>
              The member cannot sign in until fingerprint enrollment is complete. Choose what
              should happen to the pending member record.
            </p>
            <ul className="lab-add-member__stop-list">
              <li>
                <strong>Keep as awaiting fingerprint</strong>
                <span>
                  The member stays in the members list. Enrollment can be resumed from the list
                  or from the member record.
                </span>
              </li>
              <li>
                <strong>Discard member</strong>
                <span>The pending member record is removed permanently.</span>
              </li>
            </ul>
            {stopError && (
              <Alert tone="danger" title="Could not stop registration">
                {stopError.message}
              </Alert>
            )}
          </div>
        ) : success ? (
          <SuccessScreen member={success.member} enrollment={success.enrollment} />
        ) : step === 2 && member ? (
          <div className="lab-add-member__scan">
            <div className="lab-add-member__member">
              <Avatar name={member.name} size="sm" />
              <div>
                <strong>{member.name}</strong>
                <span>
                  {member.login_id || "Login ID pending"}
                  {member.academic_year ? ` · Year ${member.academic_year}` : ""}
                  {member.branch ? ` · ${member.branch}` : ""}
                  {member.section ? ` · Section ${member.section}` : ""}
                </span>
              </div>
              <Badge tone="warning">Awaiting fingerprint</Badge>
            </div>
            <FingerprintEnrollmentPanel
              member={member}
              onSessionChange={handleSessionChange}
              onSuccess={handleSuccess}
            />
          </div>
        ) : (
          <form id="add-member-form" className="lab-form-stack" onSubmit={handleSubmit} noValidate>
            {formError && (
              <Alert tone="danger" title="Member could not be created">
                {formError.message}
              </Alert>
            )}

            {pendingMatch && (
              <Alert
                tone="warning"
                title="This member is already awaiting fingerprint enrollment"
                action={
                  <AppButton
                    variant="outline"
                    size="sm"
                    onClick={() => resumePendingMember(pendingMatch)}
                  >
                    Resume enrollment
                  </AppButton>
                }
              >
                {pendingMatch.name} was created earlier with this{" "}
                {values.identifier_type === "usn" ? "USN" : "roll number"}. Continue with
                fingerprint enrollment instead of creating a duplicate.
              </Alert>
            )}

            <Alert tone="info" title="What happens next">
              A login ID is created from the {loginIdSource}. The account stays inactive until
              fingerprint enrollment is complete, and the member can set a password using
              Forgot password after activation.
            </Alert>

            <div className="lab-form-grid">
              <Field label="Full name" htmlFor="add-member-name" error={errors.name} required>
                <TextInput
                  id="add-member-name"
                  value={values.name}
                  onChange={update("name")}
                  autoComplete="name"
                  disabled={saving}
                />
              </Field>
              <Field
                label="Academic year"
                htmlFor="add-member-year"
                error={errors.academic_year}
                required
              >
                <Select
                  id="add-member-year"
                  value={values.academic_year}
                  onChange={update("academic_year")}
                  disabled={saving}
                >
                  {REGISTRATION_ACADEMIC_YEARS.map((year) => (
                    <option key={year} value={year}>
                      Year {year}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Identifier type"
                error={errors.identifierType}
                hint="Choose whether this member signs in with a USN or a Roll Number."
                required
                className="lab-span-2"
              >
                <SegmentedControl
                  options={IDENTIFIER_TYPE_OPTIONS}
                  value={values.identifier_type}
                  onChange={updateIdentifierType}
                  label="Member identifier type"
                  disabled={saving}
                />
              </Field>
              <Field
                label={identifierLabel}
                htmlFor="add-member-identifier"
                error={errors.identifier}
                hint={
                  values.identifier_type === "usn"
                    ? "Enter the member's university seat number."
                    : values.identifier_type === "roll_number"
                      ? "Enter the member's college roll number."
                      : "Select an identifier type above to enter the value."
                }
                required
              >
                <TextInput
                  id="add-member-identifier"
                  value={values.identifier}
                  onChange={update("identifier")}
                  placeholder={
                    values.identifier_type === "usn"
                      ? "4AL25CS000"
                      : values.identifier_type === "roll_number"
                        ? "Roll number"
                        : "Select an identifier type first"
                  }
                  autoCapitalize={values.identifier_type === "usn" ? "characters" : "none"}
                  spellCheck="false"
                  disabled={saving || !values.identifier_type}
                />
              </Field>
              <Field
                label="Branch"
                htmlFor="add-member-branch"
                error={errors.branch}
                required
              >
                <TextInput
                  id="add-member-branch"
                  list="add-member-branch-options"
                  value={values.branch}
                  onChange={update("branch")}
                  placeholder="CSE"
                  autoComplete="off"
                  disabled={saving}
                />
                <datalist id="add-member-branch-options">
                  {branchOptions.map((option) => (
                    <option key={option} value={option} />
                  ))}
                </datalist>
              </Field>
              <Field
                label="Section"
                htmlFor="add-member-section"
                error={errors.section}
                required
              >
                <TextInput
                  id="add-member-section"
                  list="add-member-section-options"
                  value={values.section}
                  onChange={update("section")}
                  placeholder="A"
                  autoComplete="off"
                  disabled={saving}
                />
                <datalist id="add-member-section-options">
                  {sectionOptions.map((option) => (
                    <option key={option} value={option} />
                  ))}
                </datalist>
              </Field>
              <Field
                label="Gmail address"
                htmlFor="add-member-email"
                error={errors.email}
                hint="Optional. Confirmation and account recovery emails are sent here."
              >
                <TextInput
                  id="add-member-email"
                  type="email"
                  value={values.email}
                  onChange={update("email")}
                  autoComplete="email"
                  placeholder="member@gmail.com"
                  disabled={saving}
                />
              </Field>
              <Field
                label="Phone"
                htmlFor="add-member-phone"
                error={errors.phone}
                hint="Optional. Use an international format."
              >
                <TextInput
                  id="add-member-phone"
                  type="tel"
                  value={values.phone}
                  onChange={update("phone")}
                  autoComplete="tel"
                  placeholder="+919876543210"
                  disabled={saving}
                />
              </Field>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
