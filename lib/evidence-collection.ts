import { NextResponse } from "next/server";

/**
 * Microsoft Graph evidence collection uses an application token and can read mail, calendar and files.
 * It stays off until privacy approval is recorded. The appraisal workflow does not depend on it.
 */
export function isEvidenceCollectionEnabled(): boolean {
  return process.env.EVIDENCE_COLLECTION_ENABLED?.trim() === "true";
}

export function evidenceCollectionDisabledResponse(): NextResponse {
  return NextResponse.json(
    { error: "Evidence collection is not enabled.", code: "EVIDENCE_COLLECTION_DISABLED" },
    { status: 404 }
  );
}
