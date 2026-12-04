import { useEffect, useState } from "react";
import { authApi } from "../../api/services";
import { useAuth } from "../../auth/context";
import { AppLink } from "../../components/app/Link";
import PasswordForm from "../../components/app/PasswordForm";
import {
  Alert,
  Badge,
  DefinitionList,
  PageHeader,
  Panel,
} from "../../components/app/Ui";
import { ActionButton } from "../../components/ui/action-button/ActionButton";
import {
  ArrowRightIcon,
  InfoIcon,
  LockIcon,
  LogoutIcon,
  MailIcon,
  ShieldIcon,
  UserIcon,
} from "../../components/app/AppIcons";
import { navigate } from "../../utils/router";
import { titleCase } from "../../utils/format";

function readGmailCallback() {
  const params = new URLSearchParams(window.location.search);
  return {
    connected: params.get("gmail") === "connected",
    error: params.get("gmail_error") || "",
  };
}

export default function SettingsPage() {
  const auth = useAuth();
  const [notice, setNotice] = useState(null);
  const [gmailCallback] = useState(readGmailCallback);
  const [gmailError, setGmailError] = useState(null);
  const displayName =
    auth.user?.admin?.name ||
    auth.user?.member?.name ||
    auth.user?.name ||
    auth.user?.email ||
    "—";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("gmail") && !params.has("gmail_error")) return;
    params.delete("gmail");
    params.delete("gmail_error");
    const search = params.toString();
    const cleanUrl = new URL(window.location.href);
    window.history.replaceState(
      {},
      "",
      `${cleanUrl.pathname}${search ? `?${search}` : ""}${cleanUrl.hash}`,
    );
  }, []);

  const connectGmail = async () => {
    setGmailError(null);
    try {
      const result = await authApi.startGmailOAuth();
      if (!result?.authorization_url) {
        throw new Error("The server did not return a Gmail authorization URL.");
      }
      return result;
    } catch (error) {
      setGmailError(error);
      throw error;
    }
  };

  const finishConnectGmail = (result) => {
    window.location.href = result.authorization_url;
  };

  const signOut = async () => auth.logout({ deferState: true });

  const finishSignOut = async (result) => {
    await result?.commit?.();
    navigate("/login", { replace: true });
  };

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Manage your password, review account details and control this session."
      />

      {notice && (
        <Alert tone="success" title="Saved" onDismiss={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      {auth.mustChangePassword && (
        <Alert tone="warning" title="Password change required">
          Your account is still using a temporary password. Update it below to keep full access.
        </Alert>
      )}

      <div className="lab-settings-grid">
        <Panel
          title="Account"
          subtitle="Your signed-in identity and access level."
          actions={
            <Badge tone={auth.isAdmin ? "accent" : "info"}>
              {auth.isAdmin ? "Administrator" : "Member"}
            </Badge>
          }
        >
          <DefinitionList
            items={[
              { label: "Name", value: displayName },
              { label: "Email", value: auth.user?.email || "—" },
              { label: "Role", value: titleCase(auth.user?.role) },
              { label: "Account ID", value: auth.user?.id || "—" },
            ]}
          />
          <div className="lab-inline-link-row">
            <AppLink to="/app/profile" className="lab-text-link">
              <UserIcon className="h-3.5 w-3.5" />
              View profile
              <ArrowRightIcon className="h-3.5 w-3.5" />
            </AppLink>
          </div>
        </Panel>

        {auth.isAdmin && (
          <Panel
            title="Gmail integration"
            subtitle="Authorize the lab Gmail account used for account and registration email."
          >
            {gmailCallback.connected && (
              <Alert tone="success" title="Gmail connected">
                The lab Gmail account is connected.
              </Alert>
            )}
            {gmailCallback.error && (
              <Alert tone="danger" title="Gmail connection failed">
                Gmail connection failed: {gmailCallback.error}
              </Alert>
            )}
            {gmailError && (
              <Alert tone="danger" title="Gmail connection failed">
                {gmailError.message}
              </Alert>
            )}
            <p className="lab-muted">
              Connect the shared lab Gmail account so administrative email can be sent from the
              console.
            </p>
            <ActionButton
              variant="filled"
              idleLabel="Connect Gmail"
              loadingLabel="Opening Google"
              successLabel="Connected"
              errorLabel="Try again"
              onAction={connectGmail}
              onSuccess={finishConnectGmail}
            >
              <MailIcon className="h-4 w-4" />
              Connect Gmail
            </ActionButton>
          </Panel>
        )}

        <Panel title="Security" subtitle="Choose a strong password unique to Edwins Lab.">
          <div className="lab-settings-security">
            <div className="lab-settings-security__status">
              <span className="lab-settings-security__icon">
                <LockIcon className="h-4 w-4" />
              </span>
              <div>
                <strong>Password</strong>
                <p>
                  {auth.mustChangePassword
                    ? "Temporary password in use — change it now."
                    : "Your password is up to date."}
                </p>
              </div>
              <Badge tone={auth.mustChangePassword ? "warning" : "success"}>
                {auth.mustChangePassword ? "Action needed" : "Current"}
              </Badge>
            </div>
            <PasswordForm onSuccess={() => setNotice("Your password was updated.")} />
          </div>
        </Panel>

        <Panel title="Session" subtitle="Control this device session.">
          <ul className="lab-session-list">
            <li>
              <ShieldIcon className="h-4 w-4" />
              <div>
                <strong>Storage</strong>
                <p>Encrypted device storage on Android; tab-only in the browser</p>
              </div>
              <Badge tone="success">Session</Badge>
            </li>
            <li>
              <UserIcon className="h-4 w-4" />
              <div>
                <strong>Signed in as</strong>
                <p>{auth.user?.email || "—"}</p>
              </div>
            </li>
            <li>
              <MailIcon className="h-4 w-4" />
              <div>
                <strong>Session end</strong>
                <p>Signing out clears the local token. The server session expires automatically.</p>
              </div>
            </li>
          </ul>
          <ActionButton
            variant="outline"
            idleLabel="Sign out of this session"
            loadingLabel="Signing out"
            successLabel="Signed out"
            errorLabel="Try again"
            onAction={signOut}
            onSuccess={finishSignOut}
          >
            <LogoutIcon className="h-4 w-4" />
            Sign out of this session
          </ActionButton>
        </Panel>

        <Panel title="Lab account policies" subtitle="Managed by the Edwins Lab administrator team.">
          <ul className="lab-guideline-list">
            <li><InfoIcon className="h-4 w-4" /> Profile fields are reviewed by lab administrators.</li>
            <li><ShieldIcon className="h-4 w-4" /> Account status changes are applied by the lab team.</li>
            <li><LockIcon className="h-4 w-4" /> Passwords are never displayed or logged by this interface.</li>
          </ul>
          <p className="lab-muted lab-small">
            For account corrections, contact an administrator from the lab team.
          </p>
        </Panel>
      </div>
    </>
  );
}
