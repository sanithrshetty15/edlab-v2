import { useState } from "react";
import { doorAccessApi } from "../../../api/services";
import { Alert, AppButton, Checkbox } from "../../../components/app/Ui";
import { Modal } from "../../../components/app/Modal";

function needsForce(error) {
  const message = String(error?.message || "");
  const details = Array.isArray(error?.details) ? error.details : [];
  const all = [message, ...details].join(" | ");
  return (
    error?.status === 409 ||
    /fingerprint|template|reader|device|unreachable|offline|delete/i.test(all)
  );
}

export default function DeleteDoorMemberDialog({ member, onClose, onDeleted }) {
  const [error, setError] = useState(null);
  const [confirmForce, setConfirmForce] = useState(false);
  const [needsForceOption, setNeedsForceOption] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await doorAccessApi.deleteMember(member.id, confirmForce ? { query: { force: true } } : undefined);
      onDeleted?.(member);
      onClose?.();
    } catch (deleteError) {
      if (!confirmForce && needsForce(deleteError)) {
        setNeedsForceOption(true);
        setError(deleteError);
      } else {
        setError(deleteError);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      open
      onClose={deleting ? () => {} : onClose}
      dismissible={!deleting}
      title="Delete door member?"
      description={`${member.name} will lose door access immediately.`}
      size="sm"
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose} disabled={deleting}>
            Cancel
          </AppButton>
          <AppButton
            variant="danger"
            onClick={handleDelete}
            loading={deleting}
            disabled={needsForceOption && !confirmForce}
          >
            Delete member
          </AppButton>
        </>
      }
    >
      <div className="lab-door-delete">
        <p>
          The member is removed from the door access list. Existing access log entries stay in the
          history. The fingerprint template is removed from the door reader when it is online.
        </p>
        {error && (
          <Alert
            tone={needsForceOption ? "warning" : "danger"}
            title={needsForceOption ? "The door reader did not confirm removal" : "Could not delete the member"}
          >
            {error.message}
          </Alert>
        )}
        {needsForceOption && (
          <Checkbox
            label="Remove the member even if the door reader cannot be reached"
            checked={confirmForce}
            onChange={(event) => setConfirmForce(event.target.checked)}
            disabled={deleting}
          />
        )}
        {needsForceOption && (
          <p className="lab-door-form__note">
            The member record is deleted now. The fingerprint template may stay on the reader and
            must be cleared there later.
          </p>
        )}
      </div>
    </Modal>
  );
}
