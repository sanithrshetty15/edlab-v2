import { useId, useRef, useState } from "react";
import { doorAccessApi } from "../../../api/services";
import {
  Alert,
  AppButton,
  Badge,
  Field,
  Select,
  TextInput,
} from "../../../components/app/Ui";
import { Modal } from "../../../components/app/Modal";
import { ActionButton } from "../../../components/ui/action-button/ActionButton";
import { CheckIcon } from "../../../components/app/AppIcons";
import FingerprintEnrollmentPanelDoor from "./FingerprintEnrollmentPanelDoor";

const YEAR_OPTIONS = ["", "1", "2", "3", "4"];

function extractMember(result) {
  if (!result || typeof result !== "object") return null;
  if (result.member && typeof result.member === "object") return result.member;
  if (result.data?.member && typeof result.data.member === "object") return result.data.member;
  if (result.id) return result;
  return null;
}

function mapCreateError(error) {
  const message = String(error?.message || "");
  const details = Array.isArray(error?.details) ? error.details : [];
  const all = [message, ...details].join(" | ");
  const fieldErrors = {};
  if (/name is required/i.test(all)) fieldErrors.name = "Name is required.";
  if (/usn is required/i.test(all)) fieldErrors.usn = "USN is required.";
  if (/valid usn/i.test(all)) fieldErrors.usn = "Enter a valid USN.";
  if (/usn .*already|already registered|duplicate/i.test(all)) {
    fieldErrors.usn = "This USN is already registered for door access.";
  }
  if (/valid email/i.test(all)) fieldErrors.email = "Enter a valid email address.";
  if (/email .*already|already exists/i.test(all)) {
    fieldErrors.email = "A door member with this email already exists.";
  }
  if (/year/i.test(all) && /between|invalid/i.test(all)) {
    fieldErrors.year = "Year must be between 1 and 4.";
  }
  if (/existing fingerprint slot|slot .*between|slot .*linked/i.test(all)) {
    fieldErrors.existing_slot = /linked/i.test(all)
      ? "This fingerprint slot is already linked to another door member."
      : "Existing fingerprint slot must be between 1 and 40.";
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors, banner: null };
  return { fieldErrors: null, banner: error };
}

export default function AddDoorMemberDialog({ onClose, onCreated }) {
  const baseId = useId();
  const [step, setStep] = useState(1);
  const [values, setValues] = useState({
    name: "",
    usn: "",
    year: "",
    email: "",
    existing_slot: "",
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [member, setMember] = useState(null);
  const [success, setSuccess] = useState(null);
  const [stopOpen, setStopOpen] = useState(false);
  const [stopping, setStopping] = useState(false);

  const savingRef = useRef(false);

  const update = (key) => (event) => {
    const nextValue = key === "usn" ? event.target.value.toUpperCase() : event.target.value;
    setValues((current) => ({ ...current, [key]: nextValue }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const validate = () => {
    const nextErrors = {};
    if (!values.name.trim()) nextErrors.name = "Name is required.";
    if (!values.usn.trim()) {
      nextErrors.usn = "USN is required.";
    } else if (!/^[A-Z0-9-]{3,20}$/.test(values.usn.trim())) {
      nextErrors.usn = "Use 3-20 letters, digits, or hyphens.";
    }
    if (values.year && !/^[1-4]$/.test(values.year)) {
      nextErrors.year = "Year must be between 1 and 4.";
    }
    if (values.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) {
      nextErrors.email = "Enter a valid email address.";
    }
    if (values.existing_slot.trim()) {
      const slot = Number(values.existing_slot.trim());
      if (!/^\d+$/.test(values.existing_slot.trim()) || slot < 1 || slot > 40) {
        nextErrors.existing_slot = "Existing fingerprint slot must be between 1 and 40.";
      }
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (event) => {
    event.preventDefault();
  };

  const saveMember = async () => {
    if (savingRef.current) throw new Error("Saving is already running.");
    if (!validate()) throw new Error("Check the highlighted door member details.");

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    const existingSlot = values.existing_slot.trim()
      ? Number(values.existing_slot.trim())
      : null;
    try {
      const result = await doorAccessApi.createMember({
        name: values.name.trim(),
        usn: values.usn.trim(),
        year: values.year ? Number(values.year) : null,
        email: values.email.trim() || null,
        ...(existingSlot ? { existing_fingerprint_slot: existingSlot } : {}),
      });
      const created = extractMember(result);
      if (!created?.id) {
        throw new Error("The server did not return the new door member.");
      }
      return { created, existingSlot };
    } catch (error) {
      const mapped = mapCreateError(error);
      if (mapped.fieldErrors) {
        setErrors(mapped.fieldErrors);
      } else {
        setFormError(error);
      }
      savingRef.current = false;
      setSaving(false);
      throw error;
    }
  };

  const finishSaveMember = ({ created, existingSlot }) => {
    savingRef.current = false;
    setSaving(false);
    setMember(created);
    if (String(created.status || "").toLowerCase() === "enrolled") {
      setSuccess({ fingerprint_slot: created.slot ?? existingSlot });
    }
    setStep(2);
    onCreated?.(created);
  };

  const handleEnrollmentSuccess = (result) => {
    const updated = result?.member || { ...member, status: "enrolled" };
    setMember(updated);
    setSuccess(result?.enrollment || null);
    onCreated?.(updated);
  };

  const requestClose = () => {
    if (savingRef.current) return;
    if (step === 2 && !success) {
      setStopOpen(true);
      return;
    }
    onClose?.();
  };

  const stopAction = async () => {
    if (stopping) return undefined;
    setStopping(true);
    try {
      if (member?.id) await doorAccessApi.cancelEnrollment(member.id);
    } catch {
      // The member is kept even when the reader cannot cancel the session.
    }
    return member;
  };

  const finishStop = () => {
    setStopping(false);
    setStopOpen(false);
    onCreated?.({ ...member, status: "pending_enrollment" });
    onClose?.();
  };

  const footer =
    step === 1 ? (
      <>
        <AppButton variant="ghost" onClick={onClose} disabled={saving}>
          Cancel
        </AppButton>
        <ActionButton
          type="submit"
          form={`${baseId}-form`}
          variant="filled"
          idleLabel="Save and continue"
          loadingLabel="Saving member"
          successLabel="Member saved"
          errorLabel="Try again"
          onAction={saveMember}
          onSuccess={finishSaveMember}
        />
      </>
    ) : success ? (
      <AppButton variant="primary" onClick={onClose}>
        Done
      </AppButton>
    ) : (
      <AppButton variant="outline" onClick={requestClose}>
        Close and keep member
      </AppButton>
    );

  return (
    <>
      <Modal
        open
        onClose={requestClose}
        dismissible={!saving}
        title={step === 1 ? "Add door member" : "Add fingerprint"}
        description={
          step === 1
            ? "Save the member first. The fingerprint is enrolled on the door reader in the next step."
            : "The member is saved. Complete two scans on the door reader to finish enrollment."
        }
        size="lg"
        footer={footer}
      >
        {step === 1 && (
          <form id={`${baseId}-form`} className="lab-door-form" onSubmit={handleSubmit}>
            {formError && (
              <Alert tone="danger" title="Could not save the door member">
                {formError.message}
              </Alert>
            )}
            <div className="lab-door-form__grid">
              <Field label="Full name" htmlFor={`${baseId}-name`} required error={errors.name}>
                <TextInput
                  id={`${baseId}-name`}
                  value={values.name}
                  onChange={update("name")}
                  placeholder="e.g. Ananya Rao"
                  autoComplete="name"
                  autoFocus
                  className={errors.name ? "lab-input--invalid" : ""}
                  aria-invalid={errors.name ? "true" : undefined}
                />
              </Field>
              <Field label="USN" htmlFor={`${baseId}-usn`} required error={errors.usn}>
                <TextInput
                  id={`${baseId}-usn`}
                  value={values.usn}
                  onChange={update("usn")}
                  placeholder="e.g. 1RV22CS001"
                  autoComplete="off"
                  spellCheck={false}
                  className={errors.usn ? "lab-input--invalid" : ""}
                  aria-invalid={errors.usn ? "true" : undefined}
                />
              </Field>
              <Field
                label="Year"
                htmlFor={`${baseId}-year`}
                hint="Optional"
                error={errors.year}
              >
                <Select id={`${baseId}-year`} value={values.year} onChange={update("year")}>
                  {YEAR_OPTIONS.map((option) => (
                    <option key={option || "none"} value={option}>
                      {option ? `Year ${option}` : "Not set"}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Email"
                htmlFor={`${baseId}-email`}
                hint="Optional. Used to identify the member."
                error={errors.email}
              >
                <TextInput
                  id={`${baseId}-email`}
                  type="email"
                  value={values.email}
                  onChange={update("email")}
                  placeholder="name@example.com"
                  autoComplete="email"
                  className={errors.email ? "lab-input--invalid" : ""}
                  aria-invalid={errors.email ? "true" : undefined}
                />
              </Field>
              <Field
                label="Existing fingerprint slot"
                htmlFor={`${baseId}-existing-slot`}
                hint="Optional. 1-40. Link a fingerprint already saved on the reader."
                error={errors.existing_slot}
              >
                <TextInput
                  id={`${baseId}-existing-slot`}
                  type="number"
                  min="1"
                  max="40"
                  step="1"
                  inputMode="numeric"
                  value={values.existing_slot}
                  onChange={update("existing_slot")}
                  placeholder="e.g. 7"
                  className={errors.existing_slot ? "lab-input--invalid" : ""}
                  aria-invalid={errors.existing_slot ? "true" : undefined}
                />
              </Field>
            </div>
            <p className="lab-door-form__note">
              Leave the existing slot empty to enroll a new fingerprint from slot 41. Fill it only
              when the fingerprint is already saved on the reader; the member is then marked
              enrolled immediately.
            </p>
          </form>
        )}

        {step === 2 && !success && member && (
          <FingerprintEnrollmentPanelDoor
            member={member}
            onSuccess={handleEnrollmentSuccess}
          />
        )}

        {step === 2 && success && (
          <div className="lab-add-member__success">
            <div className="lab-add-member__success-mark" aria-hidden="true">
              <CheckIcon className="h-10 w-10" />
            </div>
            <div className="lab-add-member__success-copy" role="status" aria-live="polite">
              <h3>{member?.name} is enrolled for door access</h3>
              <p>
                {member?.enrollment
                  ? "The fingerprint was saved on the door reader and the member can now unlock the door."
                  : "The member is linked to the existing fingerprint on the door reader and can now unlock the door."}
              </p>
            </div>
            <div className="lab-door-success__summary">
              <div>
                <span>Fingerprint slot</span>
                <strong>{success.fingerprint_slot ?? member?.enrollment?.fingerprint_slot ?? "—"}</strong>
              </div>
              <Badge tone="success" dot>Enrolled</Badge>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={stopOpen}
        onClose={() => !stopping && setStopOpen(false)}
        dismissible={!stopping}
        title="Stop fingerprint enrollment?"
        description="The door member is already saved. You can enroll the fingerprint later from the members list."
        size="sm"
        footer={
          <>
            <AppButton variant="ghost" onClick={() => setStopOpen(false)} disabled={stopping}>
              Keep scanning
            </AppButton>
            <ActionButton
              variant="danger"
              idleLabel="Close and keep member"
              loadingLabel="Closing"
              successLabel="Member kept"
              errorLabel="Try again"
              onAction={stopAction}
              onSuccess={finishStop}
            />
          </>
        }
      >
        <p className="lab-door-form__note">
          Closing now cancels the current scan session. The member status changes to Waiting for
          fingerprint.
        </p>
      </Modal>
    </>
  );
}
