/**
 * Restricted SMART Health Link service backed by the Cloudflare R2 bucket.
 * Required bindings/secrets:
 *   R2 bucket binding: SHL_BUCKET
 *   Worker secrets: SHL_VIEWER_URL and (temporarily during creation) SHL_UPLOAD_TOKEN
 */
const ALLOWED_ORIGIN = "https://hardincassie8.github.io";
const EXPECTED_NAME = "Addie Tremblay";
const EXPECTED_BIRTH_DATE = "1992-03-30";
const R2_PREFIX = "shl/";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function validFhirBase(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "launch.smarthealthit.org"
      && !u.port && !u.username && !u.password && !u.search && !u.hash
      && /^\/v\/r4\/sim\/[A-Za-z0-9_-]+\/fhir\/?$/.test(u.pathname);
  } catch { return false; }
}
function validShlKey(key) {
  return typeof key === "string"
    && /^[A-Za-z0-9_-]{1,128}\/(?:content\.jwe|manifest\.json|metadata\.json)$/.test(key);
}
function uploadAuthorizationFailure(request, env) {
  if (!env.SHL_UPLOAD_TOKEN) return "Worker is missing the SHL_UPLOAD_TOKEN secret binding.";
  const value = request.headers.get("Authorization") || "";
  const supplied = value.startsWith("Bearer ") ? value.slice(7) : "";
  if (!supplied) return "Worker did not receive the upload Authorization header.";
  return supplied === env.SHL_UPLOAD_TOKEN ? null : "Upload token did not match the Worker secret.";
}
function r2Headers(object, fallbackType) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  object.writeHttpMetadata(headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", fallbackType);
  return headers;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // GitHub Actions can upload encrypted objects without a browser Origin.
    // This route is protected by a short-lived secret and accepts only known SHL files.
    if (url.pathname === "/admin/store") {
      if (request.method !== "POST") return new Response("Method not allowed.", { status: 405 });
      const authFailure = uploadAuthorizationFailure(request, env);
      if (authFailure) return new Response(authFailure, { status: 401 });
      const key = url.searchParams.get("key") || "";
      if (!validShlKey(key)) return new Response("Invalid SHL object key.", { status: 400 });
      if (!env.SHL_BUCKET) return new Response("R2 bucket binding SHL_BUCKET is missing.", { status: 503 });
      await env.SHL_BUCKET.put(R2_PREFIX + key, request.body, {
        httpMetadata: { contentType: key.endsWith("content.jwe") ? "application/jose" : "application/json" },
      });
      return json({ stored: true }, 200);
    }

    if (url.pathname === "/admin/delete") {
      if (request.method !== "DELETE") return new Response("Method not allowed.", { status: 405 });
      const authFailure = uploadAuthorizationFailure(request, env);
      if (authFailure) return new Response(authFailure, { status: 401 });
      const prefix = url.searchParams.get("prefix") || "";
      if (!/^[A-Za-z0-9_-]{1,128}\/$/.test(prefix)) return new Response("Invalid SHL prefix.", { status: 400 });
      if (!env.SHL_BUCKET) return new Response("R2 bucket binding SHL_BUCKET is missing.", { status: 503 });
      let cursor;
      do {
        const page = await env.SHL_BUCKET.list({ prefix: R2_PREFIX + prefix, cursor });
        if (page.objects.length) await env.SHL_BUCKET.delete(page.objects.map(object => object.key));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return json({ deleted: true }, 200);
    }

    const origin = request.headers.get("Origin") || "";
    const publicShlRequest = url.pathname.startsWith("/shl/");
    if (origin !== ALLOWED_ORIGIN && !(origin === "" && publicShlRequest)) return new Response("Origin not allowed.", { status: 403 });
    const headers = origin ? corsHeaders(origin) : {};
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

    if (url.pathname === "/link") {
      if (request.method !== "POST") return new Response("Method not allowed.", { status: 405, headers });
      if (!env.SHL_VIEWER_URL) return json({ error: "Sharing link is not configured." }, 503, headers);
      const authorization = request.headers.get("Authorization") || "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      if (!token || token.length > 8192) return json({ error: "SMART authorization is required." }, 401, headers);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400, headers); }
      if (!body || typeof body.fhirBase !== "string" || !validFhirBase(body.fhirBase)
        || typeof body.patientId !== "string" || !/^[A-Za-z0-9.-]{1,128}$/.test(body.patientId)) {
        return json({ error: "FHIR patient request is not permitted." }, 400, headers);
      }
      let patientResponse;
      try {
        patientResponse = await fetch(body.fhirBase.replace(/\/$/, "") + "/Patient/" + encodeURIComponent(body.patientId), {
          headers: { "Authorization": "Bearer " + token, "Accept": "application/fhir+json" },
          redirect: "error",
        });
      } catch { return json({ error: "The authorized FHIR patient could not be verified." }, 502, headers); }
      if (!patientResponse.ok) return json({ error: "The SMART session cannot read this patient." }, 403, headers);
      let patient;
      try { patient = await patientResponse.json(); } catch { return json({ error: "FHIR patient response was invalid." }, 502, headers); }
      const normalizeName = value => String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
      const names = Array.isArray(patient.name) ? patient.name : [];
      const hasExpectedName = names.some(n => {
        const structured = [...(n.given || []), n.family || ""].filter(Boolean).join(" ");
        return normalizeName(n.text) === normalizeName(EXPECTED_NAME)
          || normalizeName(structured) === normalizeName(EXPECTED_NAME);
      });
      if (patient.resourceType !== "Patient" || !hasExpectedName
        || patient.birthDate !== EXPECTED_BIRTH_DATE || patient.gender !== "female") {
        return json({ error: "The signed-in patient is not the authorized demonstration patient." }, 403, headers);
      }
      return json({ viewerUrl: env.SHL_VIEWER_URL }, 200, headers);
    }

    if (!url.pathname.startsWith("/shl/")) return new Response("Not found.", { status: 404, headers });
    if (!env.SHL_BUCKET) return json({ error: "R2 bucket binding SHL_BUCKET is missing." }, 503, headers);
    const parts = url.pathname.slice("/shl/".length).split("/");
    const shlId = parts[0] || "";
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(shlId) || parts.length > 2) {
      return new Response("Invalid SHL address.", { status: 400, headers });
    }

    if (request.method === "POST" && parts.length === 1) {
      const object = await env.SHL_BUCKET.get(R2_PREFIX + shlId + "/manifest.json");
      if (!object) return json({ error: "SMART Health Link not found." }, 404, headers);
      let manifest;
      try { manifest = await object.json(); } catch { return json({ error: "Stored SHL manifest is invalid." }, 500, headers); }
      if (!Array.isArray(manifest.files)) return json({ error: "Stored SHL manifest has no files list." }, 500, headers);
      // Ensure manifest content URLs resolve to this Worker and never to an old FHIRfly host.
      manifest.files = manifest.files.map(file => {
        if (String(file.contentType || "").toLowerCase().startsWith("application/fhir+json")) {
          return { ...file, location: url.origin + "/shl/" + encodeURIComponent(shlId) + "/content", embedded: undefined };
        }
        return file;
      });
      return json(manifest, 200, headers);
    }

    if (request.method === "GET" && parts.length === 2 && parts[1] === "content") {
      const object = await env.SHL_BUCKET.get(R2_PREFIX + shlId + "/content.jwe");
      if (!object) return new Response("Encrypted SHL content not found.", { status: 404, headers });
      const contentHeaders = new Headers(headers);
      for (const [name, value] of r2Headers(object, "application/jose")) {
        contentHeaders.set(name, value);
      }
      return new Response(object.body, {
        status: 200,
        headers: contentHeaders,
      });
    }

    return new Response("Method not allowed.", { status: 405, headers });
  },
};
