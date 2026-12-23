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

// Test from a real Chromium browser whose origin is the FHIRfly viewer.
// This exercises browser CORS/preflight behavior that Node's fetch does not enforce.
const viewerUrl = `https://fhirfly.io/shl/viewer#${result.url}`;
async function verifyBrowserViewer(shlink, deepLink) {
  const decoded = SHL.decode(shlink);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const browserErrors = [];
  const safeDiagnosticText = (value) => String(value || "")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL redacted]")
    .replace(/shlink:\/[^\s"'<>]+/gi, "[SHL redacted]")
    .replace(/(?:[A-Za-z0-9_-]{80,})/g, "[long token redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  const captureBrowserErrors = (targetPage) => {
    targetPage.on("pageerror", (error) => {
      browserErrors.push(`pageerror: ${safeDiagnosticText(error.message)}`);
    });
    targetPage.on("console", (message) => {
      if (message.type() === "error") {
        browserErrors.push(`console: ${safeDiagnosticText(message.text())}`);
      }
    });
    targetPage.on("requestfailed", (request) => {
      let host = "unknown host";
      try { host = new URL(request.url()).hostname; } catch {}
      browserErrors.push(`request failed: ${host} (${safeDiagnosticText(request.failure()?.errorText)})`);
    });
  };
  captureBrowserErrors(page);

  try {
    // Give Chromium the same HTTPS origin as the hosted viewer before testing
    // its cross-origin manifest request. Evaluating fetch from about:blank would
    // send an opaque "null" origin and can fail CORS even when the viewer works.
    await page.goto("https://fhirfly.io/shl/viewer", {
      waitUntil: "domcontentloaded",
      timeout: 45000,
    });

    // A JSON POST from the viewer origin causes Chromium to perform any required
    // CORS preflight automatically. A CORS rejection is surfaced as fetch failure.
    const manifestCheck = await page.evaluate(async (manifestUrl) => {
      try {
        const response = await fetch(manifestUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json",
          },
          body: JSON.stringify({ recipient: "FHIR1988 demonstration recipient" }),
        });
        const contentType = response.headers.get("content-type") || "not provided";
        const text = await response.text();
        let manifest = null;
        try { manifest = JSON.parse(text); } catch {}
        return {
          ok: response.ok,
          status: response.status,
          contentType,
          fileCount: Array.isArray(manifest?.files) ? manifest.files.length : 0,
          hasFileLocation: Array.isArray(manifest?.files) && manifest.files.some((file) => typeof file.location === "string"),
          hasEmbeddedFile: Array.isArray(manifest?.files) && manifest.files.some((file) => typeof file.embedded === "string"),
          locations: Array.isArray(manifest?.files) ? manifest.files.filter((file) => typeof file.location === "string").map((file) => file.location) : [],
        };
      } catch (error) {
        return { ok: false, browserFetchError: error.name || "FetchError" };
      }
    }, decoded.url);

    if (!manifestCheck.ok || !manifestCheck.contentType?.toLowerCase().includes("json") || manifestCheck.fileCount < 1) {
      throw new Error(`Browser manifest check failed: ${JSON.stringify({ ...manifestCheck, locations: undefined })}. This may indicate a CORS/preflight or endpoint response problem.`);
    }

    if (manifestCheck.locations.length) {
      const contentChecks = await page.evaluate(async (locations) => Promise.all(locations.map(async (location) => {
        try {
          const response = await fetch(location, { method: "GET", headers: { "Accept": "application/jose" } });
          return {
            ok: response.ok,
            status: response.status,
            contentType: response.headers.get("content-type") || "not provided",
          };
        } catch (error) {
          return { ok: false, browserFetchError: error.name || "FetchError" };
        }
      })), manifestCheck.locations);
      const failedContent = contentChecks.find((check) => !check.ok || !check.contentType.toLowerCase().includes("jose"));
      if (failedContent) {
        throw new Error(`Browser encrypted-content check failed: ${JSON.stringify(failedContent)}. This may indicate a content-endpoint CORS or response-header problem.`);
      }
    }

    // Open the exact deep link in a fresh tab so the viewer receives the
    // shlink fragment on its initial page load. Reusing the already-open viewer
    // page can reduce this to a same-document fragment navigation, which may not
    // exercise the viewer's initial deep-link parsing path.
    const viewerPage = await browser.newPage();
    captureBrowserErrors(viewerPage);
    const viewerNetworkDiagnostics = [];
    viewerPage.on("response", async (response) => {
      const request = response.request();
      if (!["fetch", "xhr"].includes(request.resourceType())) return;
      const headers = response.headers();
      const contentType = headers["content-type"] || "not provided";
      const diagnostic = {
        method: request.method(),
        host: (() => { try { return new URL(response.url()).hostname; } catch { return "unknown host"; } })(),
        // Keep the route useful for debugging while omitting query strings and
        // redacting likely identifiers or tokens embedded in path segments.
        path: (() => {
          try {
            return new URL(response.url()).pathname
              .split("/")
              .map((segment) => (
                segment.length >= 16
                || /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment)
                || /^(shl|token|key)[_-]/i.test(segment)
                  ? "[segment redacted]"
                  : segment
              ))
              .join("/");
          } catch {
            return "(path unavailable)";
          }
        })(),
        status: response.status(),
        contentType,
      };
      try {
        const body = await response.text();
        if (body.trimStart().startsWith("<")) {
          diagnostic.bodyStartsWithHtml = true;
          diagnostic.bodyPreview = safeDiagnosticText(body.slice(0, 500));
        }
      } catch {
        diagnostic.bodyRead = "unavailable";
      }
      if (response.status() >= 400 || diagnostic.bodyStartsWithHtml) {
        viewerNetworkDiagnostics.push(diagnostic);
      }
    });
    await viewerPage.goto(deepLink, { waitUntil: "domcontentloaded", timeout: 45000 });
    const viewerBody = viewerPage.locator("body");
    let bodyText = "";
    const viewerDeadline = Date.now() + 30000;
    while (Date.now() < viewerDeadline) {
      bodyText = await viewerBody.innerText().catch(() => "");
      if (/Addie Tremblay/i.test(bodyText)
        || /failed to retrieve|failed to decrypt|unexpected token|could not decrypt|unable to decrypt/i.test(bodyText)) {
        break;
      }
      await page.waitForTimeout(1000);
    }

    const pageTitle = await viewerPage.title().catch(() => "(title unavailable)");
    const viewerFailure = /failed to retrieve|failed to decrypt|unexpected token|could not decrypt|unable to decrypt/i.test(bodyText);
    if (viewerFailure || !/Addie Tremblay/i.test(bodyText)) {
      const safeTitle = safeDiagnosticText(pageTitle) || "(empty)";
      const safeBody = safeDiagnosticText(bodyText).slice(0, 800) || "(no visible page text)";
      const safeErrors = browserErrors.slice(0, 12);
      console.error("FHIRfly viewer diagnostics (URLs, SHL links, and long tokens are redacted):");
      console.error(`Page title: ${safeTitle}`);
      console.error(`Visible page text: ${safeBody}`);
      console.error(`Browser errors (${browserErrors.length} total): ${JSON.stringify(safeErrors)}`);
      console.error(`Viewer fetch/XHR responses requiring inspection: ${JSON.stringify(viewerNetworkDiagnostics.slice(0, 12))}`);
      if (viewerFailure) {
        throw new Error("FHIRfly browser viewer displayed a retrieval/decryption error. See the sanitized page and browser diagnostics above.");
      }
      throw new Error("FHIRfly viewer did not display the expected patient name within 30 seconds. See the sanitized page and browser diagnostics above.");
    }

    if (browserErrors.length) {
      console.log(`Browser diagnostics (${browserErrors.length}): ${JSON.stringify(browserErrors.slice(0, 12))}`);
    }
    console.log(`Browser verification passed: manifest HTTP ${manifestCheck.status}, Content-Type ${manifestCheck.contentType}, ${manifestCheck.fileCount} file(s); patient name appeared in the FHIRfly viewer.`);
  } finally {
    await browser.close();
  }
}

await verifyBrowserViewer(result.url, viewerUrl);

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
