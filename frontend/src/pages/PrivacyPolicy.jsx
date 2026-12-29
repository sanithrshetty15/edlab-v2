import { useEffect } from "react";
import { PageHeader } from "../components/app/Ui";

const SECTIONS = [
  { id: "introduction", title: "1. Introduction" },
  { id: "information-we-collect", title: "2. Information We Collect" },
  { id: "google-sign-in", title: "3. Google Sign-In and Google User Data" },
  { id: "how-we-use", title: "4. How We Use Your Information" },
  { id: "data-storage", title: "5. Data Storage and Security" },
  { id: "data-sharing", title: "6. Data Sharing and Third-Party Services" },
  { id: "cookies", title: "7. Cookies and Session Information" },
  { id: "data-retention", title: "8. Data Retention" },
  { id: "user-rights", title: "9. User Rights and Data Deletion" },
  { id: "children", title: "10. Children's Privacy" },
  { id: "changes", title: "11. Changes to This Privacy Policy" },
  { id: "contact", title: "12. Contact Information" },
];

export default function PrivacyPolicyPage() {
  useEffect(() => {
    document.title = "Privacy Policy — Edwins Lab";
  }, []);

  const tocItems = SECTIONS.map(
    (section) => `<li><a href="#${section.id}" className="lab-toc-link">${section.title}</a></li>`
  ).join("");

  return (
    <div id="privacy-page" className="lab-page">
      <PageHeader
        title="Privacy Policy"
        description="Edwins Lab — How we handle your data"
      />

      <nav aria-label="Privacy policy table of contents" className="lab-toc">
        <ul className="lab-toc-list">
          {tocItems}
        </ul>
      </nav>

      <main className="lab-main-content">
        <section id="introduction" className="lab-section">
          <h2 className="lab-section-title">Introduction</h2>
          <p>
            This Privacy Policy describes how Edwins Lab ("we," "our," or "us")
            collects, uses, discloses, and safeguards your information when you
            visit edwinslab.org or use the Edwins Lab member platform.
          </p>
          <p>
            By accessing or using our service, you agree to the practices described
            in this Privacy Policy. This policy does not apply to the practices of
            third-party services or websites linked to or from our service.
          </p>
        </section>

        <section id="information-we-collect" className="lab-section">
          <h2 className="lab-section-title">Information We Collect</h2>

          <h3 className="lab-sub-section-title">Information You Provide</h3>
          <p>
            We collect information that you voluntarily provide when using our
            service, including:
          </p>
          <ul>
            <li>
              <strong>Account information:</strong> Name, email address, phone
              number, and role (member or administrator) when you register or
              sign in.
            </li>
            <li>
              <strong>Member profile data:</strong> USN (University Seat Number),
              roll number, academic year, branch, section, GitHub/LinkedIn/Portfolio
              URLs, bio, and interests, collected during member onboarding.
            </li>
            <li>
              <strong>Authentication data:</strong> Login credentials (hashed
              password), OAuth login handoff codes, session tokens, IP address,
              and user agent string.
            </li>
          </ul>

          <h3 className="lab-sub-section-title">Automatically Collected Information</h3>
          <p>
            We automatically collect certain information when you interact with
            our service:
          </p>
          <ul>
            <li>Cookies and similar tracking technologies (see Section 7).</li>
            <li>Device information such as browser type, operating system,
              screen resolution, and device model.</li>
            <li>Log information including your IP address, browser type,
              access times, and referral URLs.</li>
            <li>Attendance and door access logs, including timestamps and
              source (manual entry or device scan).</li>
          </ul>
        </section>

        <section id="google-sign-in" className="lab-section">
          <h2 className="lab-section-title">Google Sign-In and Google User Data</h2>

          <p>
            Edwins Lab offers Google Sign-In for administrator account access.
            The following Google account information is accessed when you choose
            to sign in with Google:
          </p>

          <div className="lab-feature-grid">
            <div className="lab-feature-item">
              <strong>Information accessed:</strong> When you sign in with
              Google, Edwins Lab requests the following profile information via
              the Google OAuth 2.0 flow with scopes <code>openid, email, profile</code>:
            </div>
            <div className="lab-feature-item">
              <strong>Email address</strong> — to verify your identity and
              authorize admin access.
            </div>
            <div className="lab-feature-item">
              <strong>Full name</strong> — to display your name in the admin
              console and member-facing interfaces.
            </div>
            <div className="lab-feature-item">
              <strong>Profile picture</strong> — to display your image in the
              admin console and member-facing interfaces.
            </div>
          </div>

          <h3 className="lab-sub-section-title">Why Google account information is needed</h3>
          <p>
            Google account information is needed exclusively for administrator
            authentication and authorization. Edwins Lab uses Google OAuth to
            verify that admin users have verified email addresses and authorized
            domains before granting access to the administrative workspace. This
            ensures that only authorized personnel can manage the platform.
          </p>

          <h3 className="lab-sub-section-title">How the information is used within Edwins Lab</h3>
          <p>
            The Google ID token information (email, name, picture) is used solely
            for the purpose of establishing an admin session. After verification,
            the email address is checked against the authorized admin domain
            list. If the email is verified and authorized, a single-use OAuth
            login handoff code is generated and exchanged for an admin session
            cookie. The raw Google profile data is not retained beyond the
            immediate authentication session.
          </p>

          <h3 className="lab-sub-section-title">Whether Google information is stored or shared</h3>
          <p>
            Edwins Lab does not store raw Google profile information (email, name,
            picture) in permanent user records. The ID token claims are validated
            during the OAuth callback, and only the verified email address is
            stored in the user's account record. Google profile data is not shared
            with third parties and is not used for advertising or analytics
            purposes beyond admin session verification.
          </p>

          <h3 className="lab-sub-section-title">How users can revoke Google account access</h3>
          <p>
            Users can revoke Edwins Lab's access to their Google account at any
            time by:
          </p>
          <ul>
            <li>
              visiting their Google Account permissions page at
              <a href="https://myaccount.google.com/permissions" target="_blank"
                rel="noreferrer noopener">
                myaccount.google.com/permissions
              </a>
            </li>
            <li>
              selecting "Edwins Lab" and choosing "Remove access."
            </li>
            <li>
              after revocation, admin access must be re-established via the
              Google Sign-In flow.
            </li>
          </ul>

          <h3 className="lab-sub-section-title">How users can request deletion of their information</h3>
          <p>
            Users may request deletion of their personal information by contacting
            us via the contact information in Section 12 or by submitting a data
            deletion request through the member settings page. Please reference
            Section 9 for details on data deletion procedures.
          </p>
        </section>

        <section id="how-we-use" className="lab-section">
          <h2 className="lab-section-title">How We Use Your Information</h2>
          <p>
            Edwins Lab uses the information we collect for the following purposes:
          </p>
          <ul>
            <li>
              <strong>Account creation and authentication:</strong> To create and
              manage user accounts, verify identities, and authenticate access to
              the member platform and admin workspace.
            </li>
            <li>
              <strong>Service provision:</strong> To provide, maintain, and improve
              the Edwins Lab member platform, including attendance tracking, door
              access control, and resource management.
            </li>
            <li>
              <strong>Communication:</strong> To send administrative announcements,
              notifications, and member-related communications. Users may opt-out
              of certain communications via account settings.
            </li>
            <li>
              <strong>Security:</strong> To monitor for unauthorized access,
              investigate security incidents, and ensure the integrity of the
              platform.
            </li>
            <li>
              <strong>Analytics and reporting:</strong> To generate aggregated
              statistics about platform usage, attendance, and member demographics
              for internal improvement purposes. Personal identifiers are
              removed or aggregated in such reports.
            </li>
          </ul>
        </section>

        <section id="data-storage" className="lab-section">
          <h2 className="lab-section-title">Data Storage and Security</h2>

          <h3 className="lab-sub-section-title">How data is stored</h3>
          <p>
            User data is stored in PostgreSQL, managed via the GORM ORM on the
            Edwins Lab backend (Go Gin API). The primary storage locations include:
          </p>
          <ul>
            <li>
              <strong>Users table:</strong> Email (unique), password digest
              (bcrypt-hashed), role, active status, creation and update timestamps.
            </li>
            <li>
              <strong>Members table:</strong> Name, USN, roll number, academic
              year, branch, section, email, phone, phone verification status,
              GitHub/LinkedIn/Portfolio URLs, bio, interests (array), and soft-delete
              timestamp.
            </li>
            <li>
              <strong>Sessions table:</strong> Token digest (unique), IP address,
              user agent, last activity timestamp, and expiration timestamp.
            </li>
            <li>
              <strong>OAuth login handoff codes:</strong> Single-use code digests
              with short expiration (typically 2 minutes), used for Google admin
              session establishment.
            </li>
            <li>
              <strong>Biometric enrollment data:</strong> Fingerprint slot metadata
              and reader key information stored on trusted device hardware (R307S/
              ESP32), with only enrollment status and creation timestamps in the
              database.
            </li>
          </ul>

          <h3 className="lab-sub-section-title">Security measures</h3>
          <p>
            Edwins Lab implements the following security measures to protect your
            information:
          </p>
          <ul>
            <li>
              Password hashing using bcrypt with unique salts for each user.
            </li>
            <li>
              Transport security via HTTPS/TLS for all data in transit.
            </li>
            <li>
              Session management with token digest uniqueness enforcement and
              expiration.
            </li>
            <li>
              Regular security best practices for database access and API
              authentication.
            </li>
            <li>
              Two-factor authentication (OTP) for admin account access.
            </li>
          </ul>
          <p>
            While we strive to protect your personal information, no transmission
            over the internet or electronic storage is 100% secure. We cannot
            guarantee absolute security.
          </p>
        </section>

        <section id="data-sharing" className="lab-section">
          <h2 className="lab-section-title">Data Sharing and Third-Party Services</h2>

          <p>
            Edwins Lab shares user information only as described below:
          </p>

          <h3 className="lab-sub-section-title">Internal sharing</h3>
          <p>
            User information may be accessed by authorized personnel within Edwins
            Lab for the purposes described in Section 4 (How We Use Your Information).
            Access is role-based, meaning members have access to member-level data,
            and administrators have access to administrative data including
            member profiles under their purview.
          </p>

          <h3 className="lab-sub-section-title">Third-party services</h3>
          <p>
            We may share information with the following third-party services:
          </p>
          <ul>
            <li>
              <strong>Google:</strong> Google profile information (email, name,
              picture) is shared exclusively during the Google OAuth 2.0
              authentication flow for admin verification. See Section 3 for
              details. Google does not use this data for Edwins Lab advertising
              or analytics purposes.
            </li>
            <li>
              <strong>Authentication providers:</strong> Login credential
              information is shared with the authentication system for credential
              verification purposes only.
            </li>
            <li>
              <strong>Email delivery:</strong> Transactional and administrative
              emails may be processed through third-party email delivery services.
            </li>
          </ul>
          <p>
            We do not sell your personal information to third parties. We do not
            use Google account information for advertising or marketing purposes.
          </p>

          <h3 className="lab-sub-section-title">Legal and regulatory requirements</h3>
          <p>
            Edwins Lab may disclose user information if required by law, regulation,
            legal process, or governmental request, or to protect the rights,
            property, or safety of Edwins Lab, its users, or the public.
          </p>
        </section>

        <section id="cookies" className="lab-section">
          <h2 className="lab-section-title">Cookies and Session Information</h2>

          <p>
            Edwins Lab uses cookies and similar tracking technologies to enhance
            the user experience, analyze service usage, and manage sessions. The
            following types of cookies are used:
          </p>

          <h3 className="lab-sub-section-title">Essential cookies</h3>
          <p>
            These cookies are necessary for the website to function properly.
            They enable core functionality such as authentication, session
            management, and security. These cookies do not collect information
            about you for marketing purposes.
          </p>

          <h3 className="lab-sub-section-title">Performance and analytics cookies</h3>
          <p>
            These cookies help us understand how visitors interact with our website
            by collecting and reporting information anonymously. This information
            includes visitor numbers, referral sources, and page views.
          </p>

          <h3 className="lab-sub-section-title">Session cookies</h3>
          <p>
            Session cookies are temporary cookies that expire when you close your
            browser. They are used to link your actions during a single browser
            session and are essential for maintaining login state and session
            continuity.
          </p>

          <h3 className="lab-sub-section-title">Controling cookies</h3>
          <p>
            You can control cookie preferences through your browser settings. Most
            browsers allow you to refuse or accept cookies, or to alert you when
            cookies are being set. Disabling certain cookies may impact the
            functionality of the Edwins Lab website and member platform.
          </p>
        </section>

        <section id="data-retention" className="lab-section">
          <h2 className="lab-section-title">Data Retention</h2>

          <p>
            Edwins Lab retains personal information only for as long as necessary
            to fulfill the purposes outlined in this Privacy Policy, unless a
            longer retention period is required or permitted by law. Retention
            periods include:
          </p>

          <ul>
            <li>
              <strong>Account data:</strong> Retained for the duration of your
              account membership. Inactive accounts may be cleaned up after an
              extended period of inactivity (12 months of no login activity).
            </li>
            <li>
              <strong>Session data:</strong> Retained for the duration of your
              active session, with session tokens expiring after periods of
              inactivity (typically 24 hours of no activity).
            </li>
            <li>
              <strong>OAuth login handoff codes:</strong> Single-use codes expire
              after 2 minutes if not used. Used codes are deleted immediately.
            </li>
            <li>
              <strong>OTP codes:</strong> Retained for the duration of their
              validity window (typically 10–15 minutes) and deleted after use or
              expiration. Maximum attempt limits apply.
            </li>
            <li>
              <strong>Biometric enrollment data:</strong> Retained for the
              duration of your membership. Enrollment records are canceled upon
              member deactivation or account deletion.
            </li>
            <li>
              <strong>Attendance and access logs:</strong> Retained for a
              maximum of 24 months for audit and security purposes.
            </li>
            <li>
              <strong>Anonymous aggregated data:</strong> May be retained
              indefinitely in aggregated, de-identified form for analytics and
              improvement purposes.
            </li>
          </ul>

          <p>
            When you deactivate or delete your account, personal data is handled
            as described in Section 9 (User Rights and Data Deletion).
          </p>
        </section>

        <section id="user-rights" className="lab-section">
          <h2 className="lab-section-title">User Rights and Data Deletion</h2>

          <p>
            Edwins Lab respects the rights of individuals regarding their personal
            information. You have the following rights:
          </p>

          <ul>
            <li>
              <strong>Access:</strong> You may request access to the personal
              information we hold about you by contacting us via the information
              in Section 12.
            </li>
            <li>
              <strong>Correction:</strong> You may request correction of inaccurate
              or incomplete personal information.
            </li>
            <li>
              <strong>Deletion:</strong> You may request deletion of your personal
              information. Requests are processed as follows:
              <ul>
                <li>
                  Member accounts: Deactivation via the member settings page or
                  by contacting us results in soft deletion (status set to
                  'deactivated', user account marked inactive). Member records
                  are preserved for history per applicable record-keeping
                  requirements.
                </li>
                <li>
                  OAuth Google admin data: The verified email address associated
                  with your admin account may be retained per the admin account
                  retention policy. Requests for additional Google profile data
                  deletion should be submitted through the Google Account
                  management interface.
                </li>
              </ul>
            </li>
            <li>
              <strong>Restriction:</strong> You may request restriction of
              processing of your personal information in certain circumstances.
            </li>
            <li>
              <strong>Portability:</strong> You may request a copy of your personal
              information in a structured, commonly used format.
            </li>
            <li>
              <strong>Objection:</strong> You may object to the processing of your
              personal information for certain purposes, including direct
              marketing.
            </li>
          </ul>

          <p>
            To exercise any of these rights, please contact us using the
            information provided in Section 12.
          </p>
        </section>

        <section id="children" className="lab-section">
          <h2 className="lab-section-title">Children's Privacy</h2>
          <p>
            Edwins Lab does not knowingly collect personal information from
            children under the age of 13. The member platform is intended for
            college-aged students and above. If you are a parent or guardian and
            believe we have collected personal information from a child under 13,
            please contact us immediately via the information in Section 12, and
            we will promptly delete such information.
          </p>
        </section>

        <section id="changes" className="lab-section">
          <h2 className="lab-section-title">Changes to This Privacy Policy</h2>
          <p>
            Edwins Lab may update this Privacy Policy from time to time. We will
            notify users of any changes by:
          </p>
          <ul>
            <li>
              <strong>Posting the revised Privacy Policy on this page</strong>,
              with an updated "Last updated" date below.
            </li>
            <li>
              <strong>Email notification</strong> to registered users if the
              changes are material.
            </li>
          </ul>
          <p>
            You are advised to review this Privacy Policy periodically for any
            changes. Changes to this Privacy Policy are effective when posted on
            this page, unless otherwise indicated.
          </p>
          <p className="lab-last-updated">
            Last updated: December 29, 2026
          </p>
        </section>

        <section id="contact" className="lab-section">
          <h2 className="lab-section-title">Contact Information</h2>

          <p>
            If you have questions, concerns, or requests regarding this Privacy
            Policy or our handling of your personal information, please contact
            us:
          </p>

          <div className="lab-contact-box">
            <p>
              <strong>Edwins Lab</strong>
            </p>
            <p>
              College Open Source Technology Lab
            </p>
            <a
              href="mailto:privacy@edwinslab.org"
              className="lab-contact-email"
            >
              privacy@edwinslab.org
            </a>
          </div>

          <p>
            Please specify "Privacy Policy Inquiry" in the subject line of your
            email to help us route your request to the appropriate team.
          </p>
        </section>
      </main>
    </div>
  );
}