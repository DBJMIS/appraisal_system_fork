import axios, { type AxiosInstance } from "axios";

/**
 * Dynamics 365 Dataverse client: Azure AD client-credentials token, Web API client and single-record lookups.
 * The employee synchronisation itself is lib/employee-sync.ts.
 *
 * Env: DYNAMICS_TENANT_ID, DYNAMICS_CLIENT_ID, DYNAMICS_CLIENT_SECRET, DYNAMICS_DATAVERSE_URL
 */

const TOKEN_URL = (tenantId: string) =>
  `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

/**
 * Dataverse systemusers entity (from Web API).
 * Key fields: systemuserid, internalemailaddress, fullname, title, parentsystemuserid.
 * domainname often matches email; isdisabled = true means user is disabled.
 */
export interface DataverseEmployeeRecord {
  systemuserid?: string;
  azureactivedirectoryobjectid?: string | null;
  fullname?: string | null;
  firstname?: string | null;
  lastname?: string | null;
  internalemailaddress?: string | null;
  domainname?: string | null;
  title?: string | null;
  parentsystemuserid?: string | null;
  isdisabled?: boolean | number;
  [key: string]: string | boolean | number | null | undefined;
}

/** Get Azure AD access token using client credentials. */
export async function getDataverseAccessToken(): Promise<string> {
  const tenantId = process.env.DYNAMICS_TENANT_ID;
  const clientId = process.env.DYNAMICS_CLIENT_ID;
  const clientSecret = process.env.DYNAMICS_CLIENT_SECRET;
  const resource = process.env.DYNAMICS_DATAVERSE_URL?.trim().replace(/\/$/, "");

  if (!tenantId || !clientId || !clientSecret || !resource) {
    throw new Error(
      "Missing Dynamics env: DYNAMICS_TENANT_ID, DYNAMICS_CLIENT_ID, DYNAMICS_CLIENT_SECRET, DYNAMICS_DATAVERSE_URL"
    );
  }

  const scope = `${resource}/.default`;
  const params = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    scope,
  });

  const { data } = await axios.post<{ access_token: string }>(
    TOKEN_URL(tenantId),
    params.toString(),
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    }
  );

  if (!data?.access_token) {
    throw new Error("No access_token in Azure AD response");
  }
  return data.access_token;
}

/** Create an Axios client for the Dataverse Web API with a valid token. */
export async function createDataverseApiClient(): Promise<AxiosInstance> {
  const token = await getDataverseAccessToken();
  const baseURL = process.env.DYNAMICS_DATAVERSE_URL?.trim().replace(/\/$/, "");
  if (!baseURL) throw new Error("DYNAMICS_DATAVERSE_URL is required");

  return axios.create({
    baseURL: `${baseURL}/api/data/v9.2`,
    headers: {
      "OData-MaxVersion": "4.0",
      "OData-Version": "4.0",
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"',
    },
  });
}

const EMPLOYEE_ENTITY = process.env.DYNAMICS_EMPLOYEE_ENTITY ?? "systemusers";

/** Build $select for employees: standard systemuser fields (per Dataverse schema) + optional custom fields from env. */
function employeeSelect(): string {
  const standard =
    "systemuserid,azureactivedirectoryobjectid,fullname,firstname,lastname,internalemailaddress,domainname,title,parentsystemuserid,isdisabled";
  const optional = [
    process.env.DYNAMICS_FIELD_GRADE,
    process.env.DYNAMICS_FIELD_DIVISION_ID,
    process.env.DYNAMICS_FIELD_DIVISION_NAME,
    process.env.DYNAMICS_FIELD_DEPARTMENT_ID,
    process.env.DYNAMICS_FIELD_DEPARTMENT_NAME,
    process.env.DYNAMICS_FIELD_EMPLOYEE_TYPE,
  ].filter((f): f is string => !!f && !f.startsWith("crXXX_"));
  return optional.length ? `${standard},${optional.join(",")}` : standard;
}

/** Fetch a single employee from Dataverse by email (internalemailaddress). */
export async function fetchOneEmployeeByEmail(email: string): Promise<DataverseEmployeeRecord | null> {
  if (!email?.trim()) return null;
  const client = await createDataverseApiClient();
  const select = employeeSelect();
  const escaped = email.trim().replace(/'/g, "''");
  const filter = `internalemailaddress eq '${escaped}'`;
  const url = `/${EMPLOYEE_ENTITY}?$filter=${encodeURIComponent(filter)}&$select=${encodeURIComponent(select)}&$top=1`;
  const { data } = await client.get<{ value?: DataverseEmployeeRecord[] }>(url);
  const value = data.value ?? [];
  return value[0] ?? null;
}

/** Fetch system user by email from systemusers (internalemailaddress). Always uses systemusers entity for reporting resolution. */
export async function fetchOneSystemUserByEmail(email: string): Promise<DataverseEmployeeRecord | null> {
  if (!email?.trim()) return null;
  const client = await createDataverseApiClient();
  const select = "systemuserid,fullname,internalemailaddress";
  const raw = email.trim();
  const escaped = raw.replace(/'/g, "''");
  const lowerEscaped = raw.toLowerCase().replace(/'/g, "''");
  const filters = [`internalemailaddress eq '${escaped}'`, `tolower(internalemailaddress) eq '${lowerEscaped}'`];
  for (const filter of filters) {
    try {
      const url = `/systemusers?$filter=${encodeURIComponent(filter)}&$select=${encodeURIComponent(select)}&$top=1`;
      const { data } = await client.get<{ value?: DataverseEmployeeRecord[] }>(url);
      const value = data.value ?? [];
      const record = value[0];
      if (record) return record;
    } catch (err) {
      if (process.env.NODE_ENV === "development") {
        console.warn("[dynamics-sync] fetchOneSystemUserByEmail filter failed:", filter.slice(0, 50) + "...", err);
      }
    }
  }
  return null;
}

/** Fetch a single employee from Dataverse by Azure AD object ID. */
export async function fetchOneEmployeeByAadObjectId(aadObjectId: string): Promise<DataverseEmployeeRecord | null> {
  if (!aadObjectId?.trim()) return null;
  const client = await createDataverseApiClient();
  const select = employeeSelect();
  const escaped = aadObjectId.trim().replace(/'/g, "''");
  const filter = `azureactivedirectoryobjectid eq '${escaped}'`;
  const url = `/${EMPLOYEE_ENTITY}?$filter=${encodeURIComponent(filter)}&$select=${encodeURIComponent(select)}&$top=1`;
  const { data } = await client.get<{ value?: DataverseEmployeeRecord[] }>(url);
  const value = data.value ?? [];
  return value[0] ?? null;
}
