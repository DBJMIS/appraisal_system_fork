/**
 * Stop the isolated Docker-free UAT stack. Does not touch production.
 *
 *   npm run uat:stop
 */
import { stopApiProcesses, stopPostgres } from "./local/stack.mjs";

stopApiProcesses();
if (process.argv.includes("--postgres")) stopPostgres();
console.log("Isolated UAT application processes were stopped.");
if (!process.argv.includes("--postgres")) {
  console.log("Portable Postgres remains running on 127.0.0.1:54329. To stop it as well: npm run uat:stop -- --postgres");
}
