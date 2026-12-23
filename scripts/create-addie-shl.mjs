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
