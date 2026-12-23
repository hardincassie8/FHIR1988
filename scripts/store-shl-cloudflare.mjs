import { readFileSync, rmSync } from "node:fs";

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
const workerName = process.env.CLOUDFLARE_WORKER_NAME || "fhir1988-shl-proxy";
if (!accountId || !apiToken) {
  throw new Error("Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN as GitHub Actions repository secrets.");
}
if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("CLOUDFLARE_ACCOUNT_ID must be a 32-character account ID.");
if (!/^[a-z0-9_][a-z0-9-_]*$/.test(workerName)) throw new Error("Invalid Cloudflare Worker name.");
const viewerUrl = readFileSync(".shl-viewer-url", "utf8").trim();
if (!viewerUrl.startsWith("https://hardincassie8.github.io/FHIR1988/shl-viewer.html#shlink:/")) {
  throw new Error("The generated viewer link did not match the expected GitHub Pages viewer.");
}
const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/secrets`, {
  method: "PUT",
  headers: { "Authorization": `Bearer ${apiToken}`, "Content-Type": "application/json" },
  body: JSON.stringify({ name: "SHL_VIEWER_URL", text: viewerUrl, type: "secret_text" })
});
const result = await response.json().catch(() => ({}));
if (!response.ok || result.success !== true) {
  const message = Array.isArray(result.errors) ? result.errors.map(e => e.message).join("; ") : "Cloudflare rejected the secret update.";
  throw new Error(`Could not store SHL_VIEWER_URL in Cloudflare (HTTP ${response.status}): ${message}`);
}
rmSync(".shl-viewer-url", { force: true });
console.log("Cloudflare Worker secret SHL_VIEWER_URL was updated successfully. The link value was not logged.");