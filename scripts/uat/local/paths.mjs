import { join } from "node:path";
import { ROOT } from "../guard.mjs";

export const LOCAL_ROOT = join(process.env.LOCALAPPDATA ?? "", "dbj-local");
export const PG_CTL = join(LOCAL_ROOT, "package", "native", "bin", "pg_ctl.exe");
export const PG_DATA = join(LOCAL_ROOT, "data");
export const POSTGREST = join(LOCAL_ROOT, "postgrest", "artifacts", "postgrest-windows-x64", "postgrest.exe");
export const PG_PACKAGE = join(LOCAL_ROOT, "package.json");
export const RUNTIME_DIR = join(ROOT, ".tmp", "uat");
export const PG_PORT = 54329;
export const POSTGREST_PORT = 54330;
export const API_PORT = 54321;
export const MOCK_PORT = 54340;
export const DB_NAME = "dbj_uat";
