import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const source = process.env.IPS_BUNDLE_JSON;
if (!source) throw new Error("IPS_BUNDLE_JSON is required.");
const bundle = JSON.parse(source);
if (bundle.resourceType !== "Bundle" || bundle.type !== "document" || !Array.isArray(bundle.entry)) {
  throw new Error("The IPS source must be a FHIR document Bundle with an entry array.");
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const replacements = new Map();
for (const entry of bundle.entry) {
  if (typeof entry.fullUrl !== "string" || !entry.fullUrl.startsWith("urn:uuid:")) continue;
  const oldUrl = entry.fullUrl;
  const oldUuid = oldUrl.slice("urn:uuid:".length);
  if (!uuidPattern.test(oldUuid)) {
    if (!replacements.has(oldUrl)) replacements.set(oldUrl, "urn:uuid:" + randomUUID());
    entry.fullUrl = replacements.get(oldUrl);
  }
}

function replaceReferences(value) {
  if (Array.isArray(value)) {
    for (const item of value) replaceReferences(item);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "string" && replacements.has(child)) value[key] = replacements.get(child);
      else replaceReferences(child);
    }
  }
}
replaceReferences(bundle);

// FHIR Coding has a "display" element, not a "text" element. The
// human-readable text belongs on the surrounding CodeableConcept.
const loincDisplays = new Map([
  ["30954-2", "Relevant diagnostic tests/laboratory data note"],
  ["8716-3", "Vital signs note"],
  ["2085-9", "Cholesterol in HDL [Mass/volume] in Serum or Plasma"],
  ["13457-7", "Cholesterol in LDL [Mass/volume] in Serum or Plasma by calculation"],
]);
function normalizeCodings(value) {
  if (Array.isArray(value)) {
    for (const item of value) normalizeCodings(item);
  } else if (value && typeof value === "object") {
    if (typeof value.system === "string" && typeof value.code === "string") {
      delete value.text;
      if (value.system === "http://loinc.org" && loincDisplays.has(value.code)) {
        value.display = loincDisplays.get(value.code);
      }
    }
    for (const child of Object.values(value)) normalizeCodings(child);
  }
}
normalizeCodings(bundle);

// IPS laboratory result observations require a performer. Use a synthetic
// Organization resource rather than incorrectly referencing the author Device.
const observations = bundle.entry
  .map(entry => entry.resource)
  .filter(resource => resource?.resourceType === "Observation");
let performerEntry = bundle.entry.find(entry => entry.resource?.resourceType === "Organization");
if (!performerEntry) {
  const fullUrl = "urn:uuid:" + randomUUID();
  performerEntry = {
    fullUrl,
    resource: {
      resourceType: "Organization",
      id: "addie-synthetic-laboratory",
      active: true,
      name: "Synthetic Demonstration Laboratory",
    },
  };
  bundle.entry.push(performerEntry);
}
for (const observation of observations) {
  if (!Array.isArray(observation.performer) || observation.performer.length === 0) {
    observation.performer = [{ reference: performerEntry.fullUrl, display: "Synthetic Demonstration Laboratory" }];
  }
}

const fullUrls = new Set();
for (const entry of bundle.entry) {
  if (typeof entry.fullUrl !== "string" || fullUrls.has(entry.fullUrl)) {
    throw new Error("The IPS contains a missing or duplicate Bundle.entry.fullUrl.");
  }
  fullUrls.add(entry.fullUrl);
  if (entry.fullUrl.startsWith("urn:uuid:") && !uuidPattern.test(entry.fullUrl.slice(9))) {
    throw new Error("The IPS still contains an invalid urn:uuid fullUrl.");
  }
}
const unresolved = [];
function checkReferences(value, path = "Bundle") {
  if (Array.isArray(value)) value.forEach((item, index) => checkReferences(item, path + "[" + index + "]"));
  else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === "reference" && typeof child === "string" && child.startsWith("urn:uuid:") && !fullUrls.has(child)) {
        unresolved.push(path + ".reference=" + child);
      } else checkReferences(child, path + "." + key);
    }
  }
}
checkReferences(bundle);
if (unresolved.length) throw new Error("The IPS contains unresolved internal references: " + unresolved.slice(0, 5).join("; "));

writeFileSync(".ips-bundle.normalized.json", JSON.stringify(bundle, null, 2) + "\n", { mode: 0o600 });
console.log("Prepared the IPS Bundle: corrected invalid urn:uuid identifiers and updated matching references. No patient data was added to the repository.");
