import { readFileSync, writeFileSync } from "node:fs";
import { SHL } from "@fhirfly-io/shl";
import { chromium } from "playwright";

const apiKey = process.env.FHIRFLY_API_KEY;
if (!apiKey) {
  throw new Error("FHIRFLY_API_KEY is missing. Add it as a GitHub Actions repository secret.");
}

const bundle = JSON.parse(readFileSync("ips-addie.json", "utf8"));
if (bundle.resourceType !== "Bundle" || bundle.type !== "document") {
  throw new Error("ips-addie.json must be a FHIR document Bundle.");
}

const entries = Array.isArray(bundle.entry) ? bundle.entry : [];
const resources = entries.map((entry) => entry.resource).filter(Boolean);
const composition = resources.find((resource) => resource.resourceType === "Composition");
const patient = resources.find((resource) => resource.resourceType === "Patient");
const observations = resources.filter((resource) => resource.resourceType === "Observation");
const patientName = (patient?.name || [])
  .map((name) => [...(name.given || []), name.family || ""].filter(Boolean).join(" "))
  .join(" ")
  .trim();

if (!composition || !patient || patientName !== "Addie Tremblay"
  || patient.birthDate !== "1992-03-30" || patient.gender !== "female"
  || observations.length !== 12) {
  throw new Error("The IPS did not match the expected Addie Tremblay document (female, DOB 1992-03-30, 12 observations). No link was created.");
}

const storage = new SHL.FhirflyStorage({ apiKey });
const result = await SHL.create({
  bundle,
  storage,
  label: "Addie Tremblay - International Patient Summary",
  expiresAt: "permanent",
});

if (typeof result.url !== "string" || !result.url.startsWith("shlink:/")) {
  throw new Error("FHIRfly did not return a valid SMART Health Link.");
}

/**
 * Verify the newly created SHL end to end before publishing its URL.
 * A successful SHL.create() only proves that upload completed; it does not
 * prove that the public manifest and encrypted content can be retrieved.
 */
async function verifyHostedShl(shlink) {
  const decoded = SHL.decode(shlink);
  if (!decoded?.url || !decoded?.key) throw new Error("SHL verification failed: generated link could not be decoded.");
  if (decoded.flag.includes("U")) throw new Error("Expected a manifest-based SHL, but FHIRfly returned a direct link.");

  const response = await fetch(decoded.url, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ recipient: "FHIR1988 GitHub Pages viewer", embeddedLengthMax: 0 }),
  });
  const type = response.headers.get("content-type") || "not provided";
  if (!response.ok) throw new Error(`SHL manifest request returned HTTP ${response.status} (Content-Type: ${type}).`);
  if (!type.toLowerCase().includes("json")) throw new Error(`SHL manifest returned unexpected content type (${type}).`);

  const manifest = await response.json();
  const file = (manifest.files || []).find((item) => String(item.contentType || "").toLowerCase().startsWith("application/fhir+json"));
  if (!file) throw new Error("SHL manifest did not contain an application/fhir+json file.");

  let jwe = file.embedded;
  if (!jwe && file.location) {
    const content = await fetch(file.location, { method: "GET" });
    const contentType = content.headers.get("content-type") || "not provided";
    if (!content.ok) throw new Error(`Encrypted IPS download returned HTTP ${content.status} (Content-Type: ${contentType}).`);
    if (!contentType.toLowerCase().includes("jose")) throw new Error(`Encrypted IPS download returned unexpected content type (${contentType}).`);
    jwe = await content.text();
  }
  if (typeof jwe !== "string" || jwe.split(".").length !== 5 || jwe.split(".")[1] !== "") throw new Error("Manifest did not provide a valid compact JWE.");

  const document = SHL.decrypt(jwe, decoded.key);
  if (document?.resourceType !== "Bundle" || document?.type !== "document") throw new Error("Decrypted content was not a FHIR document Bundle.");
  console.log("SHL verification passed: manifest retrieved, encrypted IPS downloaded, decrypted, and FHIR document Bundle validated.");
  return document;
}

const publicBundle = await verifyHostedShl(result.url);
writeFileSync("ips-addie-public.json", JSON.stringify(publicBundle, null, 2) + "\n", { mode: 0o644 });
const viewerUrl = "https://hardincassie8.github.io/FHIR1988/shl-viewer.html";
async function verifyBrowserViewer(deepLink) {
  const browser = await chromium.launch({ headless: true });
  const viewerPage = await browser.newPage();
  const browserErrors = [];
  const viewerNetworkDiagnostics = [];
  const safeDiagnosticText = (value) => String(value || "")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL redacted]")
    .replace(/shlink:\/[^\s"'<>]+/gi, "[SHL redacted]")
    .replace(/(?:[A-Za-z0-9_-]{80,})/g, "[long token redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

  viewerPage.on("pageerror", (error) => browserErrors.push(`pageerror: ${safeDiagnosticText(error.message)}`));
  viewerPage.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(`console: ${safeDiagnosticText(message.text())}`);
  });
  viewerPage.on("requestfailed", (request) => {
    let host = "unknown host";
    try { host = new URL(request.url()).hostname; } catch {}
    browserErrors.push(`request failed: ${host} (${safeDiagnosticText(request.failure()?.errorText)})`);
  });
  viewerPage.on("response", async (response) => {
    const request = response.request();
    if (!["fetch", "xhr"].includes(request.resourceType())) return;
    const contentType = response.headers()["content-type"] || "not provided";
    const diagnostic = {
      method: request.method(),
      host: (() => { try { return new URL(response.url()).hostname; } catch { return "unknown host"; } })(),
      path: (() => {
        try {
          return new URL(response.url()).pathname.split("/").map((segment) => (
            segment.length >= 16 || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment)
              ? "[segment redacted]" : segment
          )).join("/");
        } catch { return "(path unavailable)"; }
      })(),
      status: response.status(),
      contentType,
    };
    if (response.status() >= 400 || !contentType.toLowerCase().includes("json") && request.method() === "POST") {
      viewerNetworkDiagnostics.push(diagnostic);
    }
  });

  try {
    await viewerPage.goto(deepLink, { waitUntil: "domcontentloaded", timeout: 60000 });
    const body = viewerPage.locator("body");
    let bodyText = "";
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      bodyText = await body.innerText().catch(() => "");
      if (/Addie Tremblay/i.test(bodyText) || /could not|failed|error|not valid|expired/i.test(bodyText)) break;
      await viewerPage.waitForTimeout(1000);
    }

    if (!/Addie Tremblay/i.test(bodyText)) {
      console.error("GitHub Pages viewer diagnostics (SHL URLs and keys are redacted):");
      console.error(`Page title: ${safeDiagnosticText(await viewerPage.title())}`);
      console.error(`Visible page text: ${safeDiagnosticText(bodyText).slice(0, 800) || "(empty)"}`);
      console.error(`Browser errors: ${JSON.stringify(browserErrors.slice(0, 12))}`);
      console.error(`Viewer network responses: ${JSON.stringify(viewerNetworkDiagnostics.slice(0, 12))}`);
      throw new Error("GitHub Pages viewer did not display Addie Tremblay. See the sanitized browser diagnostics above.");
    }
    console.log("Browser verification passed: GitHub Pages viewer loaded the published FHIR IPS and displayed Addie Tremblay.");
  } finally {
    await browser.close();
  }
}
await verifyBrowserViewer(viewerUrl);

const output = {
  viewerUrl,
  label: "Addie Tremblay - International Patient Summary",
  createdAt: new Date().toISOString(),
  expires: "No expiration",
  viewer: "GitHub Pages browser-based SMART Health Link viewer",
};

writeFileSync("shl-addie-link.json", JSON.stringify(output, null, 2) + "\n", { mode: 0o644 });
console.log("Created and verified the encrypted SMART Health Link.");
console.log("The public IPS file was generated for the GitHub Pages viewer.");
console.log("Viewer URL saved to shl-addie-link.json.");
