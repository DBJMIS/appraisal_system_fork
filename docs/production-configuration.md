# Production configuration: sessions, access changes and Adobe Sign

This page lists the settings the production deployment needs for the authentication and e-signature controls. It names variables only; values belong in the Vercel project settings, never in the repository.

## Session lifetime

Sessions use NextAuth's JWT strategy. `SESSION_MAX_AGE_HOURS` sets the token lifetime, and the token is renewed whenever the browser refreshes its session. In practice the setting therefore behaves as an inactivity limit.

- The code default is 720 hours (30 days), NextAuth's own default, kept until HR and IT approve a policy (business decision BC-15).
- **Recommended for production: `SESSION_MAX_AGE_HOURS=12`.** A user who is away for more than a working day signs in again. Because sign-in uses Microsoft Entra ID, this is normally a single click while the Entra session is still active.
- A shorter value also shortens the time a removed role can still affect page navigation (see below).

## What happens when an employee is inactive

Account access and historical appraisal retention are separate. Making an employee inactive ends ordinary employee and supervisor access on the next request. It does not delete that employee's appraisals.

Every request that resolves an employee id reads `employees.is_active`. A missing row, an inactive row, or a failed read does not fall back to the session token. An active technical administrator in `app_users` who has no employee record keeps the admin role. An administrator whose linked employee is inactive keeps the admin role only.

If HRMIS is temporarily unavailable, a session keeps the employee id it already has. Access still depends on the local employee row. If employee sync is stale, a person who has left can remain active locally until the next successful sync. That is a synchronisation dependency, not a reason to delete appraisal history.

## What happens when an HR or admin user is deactivated

There are three layers, and they take effect at different times:

1. **API access and server-rendered data: immediate.** Every request resolves the user through `getCurrentUser`, which only accepts active `app_users` rows. A deactivated HR or admin user loses those roles on the next request, whatever their session token says. Employee access then depends on an active local employee row.
2. **Session token: on the next refresh.** When the session is refreshed, roles are reloaded from active `app_users` rows only. Deactivated users get no roles. For UAT username and password accounts, the linked employee identity is also removed, so the account loses all access. The browser refreshes the session on page load and when the window regains focus.
3. **Page navigation: until that refresh.** The middleware uses the roles in the session cookie to decide whether `/admin` pages can be opened. Until the cookie is refreshed, a deactivated user may still open an admin page shell, but every data request behind it is refused (layer 1). The session lifetime above caps this window.

## User administration audit

Creating a user, changing roles and activating or deactivating an account each write a row to `audit_log`. The change and its audit row are written by one database function (`admin_create_app_user` or `admin_update_app_user`, migration 0081) in a single transaction: either both are saved or neither is, so no user-administration change can exist without its audit record. The same function enforces "at least one active admin must remain" under a lock, so two simultaneous changes cannot both remove a last admin. Until 0081 is applied, user administration returns 503 and changes nothing.

## Required environment variables

| Variable | Purpose | If missing |
| --- | --- | --- |
| `NEXTAUTH_SECRET` | Signs session tokens | Middleware refuses all protected requests (503) |
| `NEXTAUTH_URL` | Public base URL for sign-in callbacks | Sign-in fails |
| `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_TENANT_ID` | Entra ID sign-in | Sign-in fails |
| `SESSION_MAX_AGE_HOURS` | Session lifetime (recommended 12) | 30-day default |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Server database access (the only database access path; the browser never calls Supabase) | Every database operation fails closed: the request fails and the server log names the missing variable (never a value); no user can be resolved; webhooks return 503. The anon key is never used as a fallback |
| `ADOBE_SIGN_INTEGRATION_KEY` | Adobe Sign REST access | No Adobe call is made; sign-off fails safely and webhooks return 503 |
| `ADOBE_SIGN_API_BASE` | REST v6 base URL for the account's shard | Defaults to the `na2` shard |
| `ADOBE_SIGN_WEBHOOK_CLIENT_IDS` | Client (application) ids allowed to deliver webhooks, comma-separated | Both webhook URLs refuse every request (503) |
| `ADOBE_SIGN_WEBHOOK_URL_TOKEN` | Shared secret required in the webhook URL. Required in production | Production webhooks return 503. Outside production the token is enforced only when set |
| `EVIDENCE_COLLECTION_ENABLED` | Microsoft Graph evidence collection. Off unless exactly `true` | Collection routes return 404 and the appraisal workflow continues without them |

### Policy switches

Each switch puts an HR decision into effect and is off unless set to exactly `true`. Turn one on only after the decision is recorded in the [HR decision register](hr-decisions.md). Server-side switches take effect after the deployment restarts. `NEXT_PUBLIC_` switches are built into the browser bundle, so they need a rebuild.

| Variable | Decision | What it enables |
| --- | --- | --- |
| `WORKPLAN_SUBMIT_APPROVAL_ENABLED` | B6-1 | The person submitting a workplan may tick an explicit agreement, recorded as their approval of that revision |
| `HR_RETURN_FOR_CORRECTION_ENABLED` | B6-3 | HR may return a signed appraisal in HR Review to the supervisor (Assessment or Signature corrections only). Needs migration 0084 |
| `APPRAISAL_CANCELLATION_ENABLED` | W2 | HR may cancel an appraisal up to Manager Review, with a reason |
| `NEXT_PUBLIC_MANAGER_DELEGATION_ENABLED` | W1 | Supervisors may delegate data entry; a delegate never approves, signs or finalises |

`ENABLE_UAT_CREDENTIALS` and `NEXT_PUBLIC_ENABLE_UAT_CREDENTIALS` must stay unset in production. The UAT login is also disabled automatically when `VERCEL_ENV=production`.

## Adobe Sign webhook

### How Adobe Sign authenticates webhooks

Adobe Sign does not sign webhook payloads (there is no HMAC signature). Its documented controls are:

- **Client id verification.** Every request carries an `X-AdobeSign-ClientId` header containing the id of the API application that registered the webhook. The endpoint must echo it back, and must refuse ids it does not recognise. The application compares the header with `ADOBE_SIGN_WEBHOOK_CLIENT_IDS` and refuses anything else. A client id identifies an application but is not a secret.
- **Webhook mutual TLS.** This is configured in Adobe Sign under Security Settings, then Webhook mTLS Certificate Management. It is available on Acrobat Sign Solutions and Government accounts. The application cannot verify a client certificate itself: Vercel terminates TLS in front of it. Using mTLS would need an mTLS-capable proxy or gateway in front of the webhook URL.

The application adds two controls of its own:

- **URL token.** The Adobe client id is not a secret. In production, `ADOBE_SIGN_WEBHOOK_URL_TOKEN` must be set and the registered URL must include `?token=<value>`. If the token is missing, the webhook returns 503 and changes nothing.
- **Server-side confirmation.** Nothing in a webhook payload is trusted. Each accepted notification only names an agreement. The application then reads that agreement's status, participants and audit events from the Adobe API using its own integration key before changing anything. A forged notification can at most cause a re-read of the agreement's real state.

### Registration

- **Webhook URL:** `https://<production host>/api/webhooks/adobe-sign`, with `?token=<ADOBE_SIGN_WEBHOOK_URL_TOKEN>` appended when the token is configured. `/api/webhooks/adobe-sign-v2` remains available for an existing registration and runs the identical checks, but new registrations should use the first URL.
- **Events:** `AGREEMENT_ACTION_COMPLETED`, `AGREEMENT_WORKFLOW_COMPLETED`, `AGREEMENT_REJECTED`, `AGREEMENT_EXPIRED` and `AGREEMENT_RECALLED`. Other events are acknowledged and ignored.
- **Client id:** the application id that owns the registration must be listed in `ADOBE_SIGN_WEBHOOK_CLIENT_IDS` before the webhook is registered or re-activated. Otherwise Adobe's verification request is refused and the registration fails. A webhook created in the Adobe Sign web interface rather than through the API may carry a different id from the integration key's application. If a refusal occurs, the server log records the refused id ("refused unrecognised client id"). Confirm with the Adobe administrator that the id belongs to DBJ's account before allowing it.
- **Staging reconciliation:** include agreements that are still out for signature and agreements that are already signed. Do not cancel existing agreements and do not regenerate historical signed documents. Read each agreement's state from Adobe before deciding that a local record is wrong. This closeout does not change a live webhook registration.
- **Retries:** Adobe retries undelivered notifications for up to 72 hours. A temporary failure (Adobe API unreachable, database unavailable, configuration missing) returns an error, so the notification is retried rather than lost. Users can also press "Sync with Adobe Sign" on the Sign-offs tab, which applies the same rules.
