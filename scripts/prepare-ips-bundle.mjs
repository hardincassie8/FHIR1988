import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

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
