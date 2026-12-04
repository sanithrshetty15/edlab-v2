import { useId, useRef, useState } from "react";
import { doorAccessApi } from "../../../api/services";
import {
  Alert,
  AppButton,
  Checkbox,
  Field,
  Select,
  TextInput,
} from "../../../components/app/Ui";
import { Modal } from "../../../components/app/Modal";
import { ActionButton } from "../../../components/ui/action-button/ActionButton";

const YEAR_OPTIONS = ["", "1", "2", "3", "4"];

function extractMember(result) {
  if (!result || typeof result !== "object") return null;
  if (result.member && typeof result.member === "object") return result.member;
  if (result.data?.member && typeof result.data.member === "object") return result.data.member;
  if (result.id) return result;
  return null;
}

function mapUpdateError(error) {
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
    fieldErrors.email = "Another door member already uses this email.";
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

function initialExistingSlot(member) {
  const slot = Number(member?.slot);
  const status = String(member?.status || "").toLowerCase();
  if (status === "enrolled" && Number.isInteger(slot) && slot >= 1 && slot <= 40) {
    return String(slot);
  }
  return "";
}

export default function EditDoorMemberDialog({ member, onClose, onSaved }) {
  const baseId = useId();
  const [values, setValues] = useState({
    name: member.name || "",
    usn: member.usn || "",
    year: member.year ? String(member.year) : "",
    email: member.email || "",
    is_active: member.is_active !== false,
    existing_slot: initialExistingSlot(member),
  });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const update = (key) => (event) => {
    const raw = event.target.value;
    const nextValue = key === "usn" ? raw.toUpperCase() : raw;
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

  const saveChanges = async () => {
    if (savingRef.current) throw new Error("Saving is already running.");
    if (!validate()) throw new Error("Check the highlighted door member details.");

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    const existingSlot = values.existing_slot.trim()
      ? Number(values.existing_slot.trim())
      : null;
    try {
      const payload = {
        name: values.name.trim(),
        usn: values.usn.trim(),
        year: values.year ? Number(values.year) : null,
        email: values.email.trim() || null,
        is_active: values.is_active,
        ...(existingSlot ? { existing_fingerprint_slot: existingSlot } : {}),
      };
      const result = await doorAccessApi.updateMember(member.id, payload);
      return extractMember(result) || { ...member, ...payload };
    } catch (error) {
      const mapped = mapUpdateError(error);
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

  const finishSaveChanges = (updated) => {
    savingRef.current = false;
    setSaving(false);
    onSaved?.(updated);
    onClose?.();
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      dismissible={!saving}
      title="Edit door member"
      description="Update the member details or pause door access. The enrolled fingerprint is kept."
      size="lg"
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </AppButton>
          <ActionButton
            type="submit"
            form={`${baseId}-form`}
            variant="filled"
            idleLabel="Save changes"
            loadingLabel="Saving changes"
            successLabel="Saved"
            errorLabel="Try again"
            onAction={saveChanges}
            onSuccess={finishSaveChanges}
          />
        </>
      }
    >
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
              autoComplete="name"
              autoFocus
            />
          </Field>
          <Field label="USN" htmlFor={`${baseId}-usn`} required error={errors.usn}>
            <TextInput
              id={`${baseId}-usn`}
              value={values.usn}
              onChange={update("usn")}
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <Field label="Year" htmlFor={`${baseId}-year`} hint="Optional" error={errors.year}>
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
            hint="Optional"
            error={errors.email}
          >
            <TextInput
              id={`${baseId}-email`}
              type="email"
              value={values.email}
              onChange={update("email")}
              autoComplete="email"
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
              placeholder="Not linked"
              className={errors.existing_slot ? "lab-input--invalid" : ""}
              aria-invalid={errors.existing_slot ? "true" : undefined}
            />
          </Field>
        </div>
        <Checkbox
          label="Door access is active"
          checked={values.is_active}
          onChange={(event) =>
            setValues((current) => ({ ...current, is_active: event.target.checked }))
          }
        />
        <p className="lab-door-form__note">
          Inactive members cannot unlock the door. Their fingerprint remains enrolled and access can
          be turned back on at any time. Fill the existing slot only to link a fingerprint that is
          already saved on the reader; leave it empty to keep the current enrollment.
        </p>
      </form>
    </Modal>
  );
}
