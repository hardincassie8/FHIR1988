import { readFileSync, writeFileSync } from "node:fs";
import { SHL } from "@fhirfly-io/shl";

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
      body: JSON.stringify({}),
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

// FHIRfly documents this HTTPS deep-link format for opening the SHL in its browser viewer.
const viewerUrl = `https://fhirfly.io/shl/viewer#${result.url}`;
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
