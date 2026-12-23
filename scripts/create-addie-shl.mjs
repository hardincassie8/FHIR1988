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
  if (!decoded?.url || !decoded?.key) {
    throw new Error("SHL verification failed: the generated link could not be decoded.");
  }

  let manifestResponse;
  try {
    manifestResponse = await fetch(decoded.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ recipient: "FHIR1988 demonstration recipient" }),
    });
  } catch (error) {
    throw new Error(`SHL verification failed: manifest request could not connect (${error.message}).`);
  }

  const contentType = manifestResponse.headers.get("content-type") || "not provided";
  if (!manifestResponse.ok) {
    throw new Error(`SHL verification failed: manifest returned HTTP ${manifestResponse.status} (Content-Type: ${contentType}).`);
  }
  if (!contentType.toLowerCase().includes("json")) {
    throw new Error(`SHL verification failed: manifest returned a non-JSON response (HTTP ${manifestResponse.status}; Content-Type: ${contentType}).`);
  }

  let manifest;
  try {
    manifest = await manifestResponse.json();
  } catch {
    throw new Error(`SHL verification failed: manifest response was not valid JSON (HTTP ${manifestResponse.status}; Content-Type: ${contentType}).`);
  }

  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error("SHL verification failed: manifest did not contain any files.");
  }

  let verifiedBundle = false;
  for (const entry of manifest.files) {
    let jwe;
    try {
      jwe = await SHL.getEntryContent(entry);
    } catch (error) {
      throw new Error(`SHL verification failed: encrypted content could not be retrieved (${error.message}).`);
    }
    if (typeof jwe !== "string" || !jwe.length) {
      throw new Error("SHL verification failed: content endpoint did not return an encrypted JWE string.");
    }

    let decrypted;
    try {
      decrypted = SHL.decryptContent(jwe, decoded.key);
    } catch (error) {
      throw new Error(`SHL verification failed: encrypted content could not be decrypted (${error.message}).`);
    }
    if (!decrypted || decrypted.data == null) {
      throw new Error("SHL verification failed: decryption returned no content.");
    }

    const raw = decrypted.data;
    let document;
    try {
      if (typeof raw === "string") {
        document = JSON.parse(raw);
      } else if (raw instanceof ArrayBuffer || ArrayBuffer.isView(raw)) {
        document = JSON.parse(Buffer.from(raw).toString("utf8"));
      } else {
        document = raw;
      }
    } catch {
      throw new Error("SHL verification failed: decrypted content was not valid JSON.");
    }

    if (document?.resourceType === "Bundle" && document?.type === "document") {
      verifiedBundle = true;
    }
  }

  if (!verifiedBundle) {
    throw new Error("SHL verification failed: retrieved content did not include a FHIR document Bundle.");
  }
  console.log("SHL verification passed: manifest retrieved, encrypted content downloaded, decrypted, and FHIR document Bundle validated.");
}

await verifyHostedShl(result.url);

// The public QR code opens this repository's own viewer, not FHIRfly's hosted viewer.
const viewerUrl = `https://hardincassie8.github.io/FHIR1988/shl-viewer.html#${result.url}`;
async function verifyBrowserViewer(deepLink) {
  const browser = await chromium.launch({ headless: true });
  const viewerPage = await browser.newPage();
  const browserErrors = [];
  const viewerNetworkDiagnostics = [];
  const safeDiagnosticText = (value) => String(value || "")
    .replace(/https?:\\/\\/[^\\s"'<>]+/gi, "[URL redacted]")
    .replace(/shlink:\\/[^\\s"'<>]+/gi, "[SHL redacted]")
    .replace(/(?:[A-Za-z0-9_-]{80,})/g, "[long token redacted]")
    .replace(/\\s+/g, " ")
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
    console.log("Browser verification passed: GitHub Pages viewer retrieved and decrypted the SHL and displayed Addie Tremblay.");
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
  viewer: "FHIRfly browser-based SMART Health Link viewer",
};

writeFileSync("shl-addie-link.json", JSON.stringify(output, null, 2) + "\n", { mode: 0o644 });
console.log("Created an encrypted SMART Health Link using the existing IPS Bundle.");
console.log("Viewer URL saved to shl-addie-link.json. The URL contains the decryption key and is intended to be public for this demonstration.");
