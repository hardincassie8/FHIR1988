import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { SHL } from "@fhirfly-io/shl";

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
const workerName = process.env.CLOUDFLARE_WORKER_NAME || "fhir1988-shl-proxy";
const workerBaseUrl = process.env.CLOUDFLARE_WORKER_URL || "https://fhir1988-shl-proxy.cmbrown8869.workers.dev";
if (!accountId || !apiToken) throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required.");
if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("CLOUDFLARE_ACCOUNT_ID must be a 32-character account ID.");
if (!/^https:\/\/(?:[a-z0-9-]+\.)+workers\.dev$/.test(workerBaseUrl)) throw new Error("CLOUDFLARE_WORKER_URL must be an HTTPS workers.dev URL without a trailing slash.");

const bundleFile = process.env.IPS_BUNDLE_FILE;
const bundleJson = bundleFile ? readFileSync(bundleFile, "utf8") : process.env.IPS_BUNDLE_JSON;
if (!bundleJson) throw new Error("Set IPS_BUNDLE_FILE or IPS_BUNDLE_JSON to the FHIR document Bundle.");
const bundle = JSON.parse(bundleJson);
if (bundle.resourceType !== "Bundle" || bundle.type !== "document") throw new Error("ips-addie.json must be a FHIR document Bundle.");

const resources = (Array.isArray(bundle.entry) ? bundle.entry : []).map(entry => entry.resource).filter(Boolean);
const composition = resources.find(resource => resource.resourceType === "Composition");
const patient = resources.find(resource => resource.resourceType === "Patient");
const observations = resources.filter(resource => resource.resourceType === "Observation");
const patientName = (patient?.name || []).map(name => [...(name.given || []), name.family || ""].filter(Boolean).join(" ")).join(" ").trim();
if (!composition || !patient || patientName !== "Addie Tremblay" || patient.birthDate !== "1992-03-30" || patient.gender !== "female" || observations.length !== 12) {
  throw new Error("The IPS did not match the expected Addie Tremblay document (female, DOB 1992-03-30, 12 observations). No link was created.");
}

async function deployLatestWorkerVersion() {
  const headers = { Authorization: `Bearer ${apiToken}` };
  const versionsResponse = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/versions?per_page=1`, { headers });
  const versionsResult = await versionsResponse.json().catch(() => ({}));
  const latestVersionId = versionsResult.result?.items?.[0]?.id;
  if (!versionsResponse.ok || versionsResult.success !== true || !latestVersionId) {
    throw new Error(`Could not find the latest Worker version to deploy (HTTP ${versionsResponse.status}).`);
  }

  const deploymentResponse = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/deployments`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ strategy: "percentage", versions: [{ percentage: 100, version_id: latestVersionId }] }),
  });
  const deploymentResult = await deploymentResponse.json().catch(() => ({}));
  if (!deploymentResponse.ok || deploymentResult.success !== true) {
    const message = Array.isArray(deploymentResult.errors) ? deploymentResult.errors.map(error => error.message).join("; ") : "Cloudflare rejected the deployment.";
    throw new Error(`Could not deploy Worker version ${latestVersionId} (HTTP ${deploymentResponse.status}): ${message}`);
  }
}
async function setWorkerSecret(name, value) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/secrets`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name, text: value, type: "secret_text" }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.success !== true) {
    const message = Array.isArray(result.errors) ? result.errors.map(error => error.message).join("; ") : "Cloudflare rejected the secret update.";
    throw new Error(`Could not set Worker secret ${name} (HTTP ${response.status}): ${message}`);
  }
  await deployLatestWorkerVersion();
}
async function deleteWorkerSecret(name) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}/secrets/${name}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${apiToken}` },
  });
  if (response.status === 404) return;
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.success !== true) throw new Error(`Could not remove temporary Worker secret ${name} (HTTP ${response.status}).`);
  await deployLatestWorkerVersion();
}
const uploadToken = randomBytes(32).toString("base64url");
await setWorkerSecret("SHL_UPLOAD_TOKEN", uploadToken);

class CloudflareR2Storage {
  constructor() { this.baseUrl = workerBaseUrl + "/shl"; }
  async store(key, content) {
    if (!/^[A-Za-z0-9_-]{1,128}\/(?:content\.jwe|manifest\.json|metadata\.json)$/.test(key)) throw new Error("The SHL SDK requested an unexpected storage key.");
    const response = await fetch(workerBaseUrl + "/admin/store?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { Authorization: "Bearer " + uploadToken, "Content-Type": "application/octet-stream" },
      body: content,
    });
    if (!response.ok) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new Error(`Cloudflare R2 upload failed for ${key.split("/").pop()} (HTTP ${response.status}): ${detail || "No response body."}`);
    }
  }
  async delete(prefix) {
    if (!/^[A-Za-z0-9_-]{1,128}\/$/.test(prefix)) throw new Error("The SHL SDK requested an unexpected delete prefix.");
    const response = await fetch(workerBaseUrl + "/admin/delete?prefix=" + encodeURIComponent(prefix), {
      method: "DELETE",
      headers: { Authorization: "Bearer " + uploadToken },
    });
    if (!response.ok) throw new Error(`Cloudflare R2 cleanup failed (HTTP ${response.status}).`);
  }
}

try {
  const storage = new CloudflareR2Storage();
  const result = await SHL.create({
    bundle,
    storage,
    label: "Addie Tremblay - International Patient Summary",
    expiresAt: "permanent",
  });
  if (typeof result.url !== "string" || !result.url.startsWith("shlink:/")) throw new Error("The SHL SDK did not return a valid SMART Health Link.");

  const decoded = SHL.decode(result.url);
  if (!decoded?.url || !decoded?.key || !decoded.url.startsWith(workerBaseUrl + "/shl/")) throw new Error("The generated SMART Health Link did not point to the Cloudflare R2 service.");
  const manifestResponse = await fetch(decoded.url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ recipient: "FHIR1988 GitHub Pages viewer", embeddedLengthMax: 0 }),
  });
  if (!manifestResponse.ok) throw new Error(`R2-backed SHL manifest verification failed (HTTP ${manifestResponse.status}).`);
  const manifest = await manifestResponse.json();
  const file = (manifest.files || []).find(item => String(item.contentType || "").toLowerCase().startsWith("application/fhir+json"));
  if (!file?.location || !file.location.startsWith(workerBaseUrl + "/shl/")) throw new Error("The R2-backed manifest did not point to the Cloudflare content endpoint.");
  const contentResponse = await fetch(file.location);
  if (!contentResponse.ok) throw new Error(`R2 encrypted-content verification failed (HTTP ${contentResponse.status}).`);
  const jwe = await contentResponse.text();
  if (jwe.split(".").length !== 5 || jwe.split(".")[1] !== "") throw new Error("The R2 object was not a valid compact JWE.");
  const document = SHL.decrypt(jwe, decoded.key);
  if (document?.resourceType !== "Bundle" || document?.type !== "document") throw new Error("Decrypted content was not a FHIR document Bundle.");
  console.log("R2-backed SHL verification passed: manifest retrieved, encrypted JWE downloaded, decrypted, and FHIR document Bundle validated.");

  const viewerUrl = `https://hardincassie8.github.io/FHIR1988/shl-viewer.html#${result.url}`;
  await setWorkerSecret("SHL_VIEWER_URL", viewerUrl);
  writeFileSync(".shl-viewer-url", "stored-as-worker-secret\n", { mode: 0o600 });
  console.log("Created the R2-backed SMART Health Link and stored its viewer URL as a Cloudflare Worker secret.");
} finally {
  await deleteWorkerSecret("SHL_UPLOAD_TOKEN");
  rmSync(".shl-viewer-url", { force: true });
}
