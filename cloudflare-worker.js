/**
 * CORS relay and protected SHL-link endpoint for the FHIR1988 demonstration.
 * Store SHL_VIEWER_URL as a Cloudflare Worker secret. Never put it in GitHub.
 */
const ALLOWED_ORIGIN = "https://hardincassie8.github.io";
const UPSTREAM_HOST = "api.fhirfly.io";
const EXPECTED_NAME = "Addie Tremblay";
const EXPECTED_BIRTH_DATE = "1992-03-30";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function validFhirBase(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && u.hostname === "launch.smarthealthit.org"
      && !u.port && !u.username && !u.password && !u.search && !u.hash
      && /^\/v\/r4\/sim\/[A-Za-z0-9_-]+\/fhir\/?$/.test(u.pathname);
  } catch { return false; }
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin !== ALLOWED_ORIGIN) return new Response("Origin not allowed.", { status: 403 });
    const headers = corsHeaders(origin);
    const url = new URL(request.url);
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
          redirect: "error"
        });
      } catch { return json({ error: "The authorized FHIR patient could not be verified." }, 502, headers); }
      if (!patientResponse.ok) return json({ error: "The SMART session cannot read this patient." }, 403, headers);
      let patient;
      try { patient = await patientResponse.json(); } catch { return json({ error: "FHIR patient response was invalid." }, 502, headers); }
      // A FHIR Patient may contain multiple name entries (for example, official
      // and usual names). Match the official/primary name rather than joining
      // every name together, which can incorrectly reject the right patient.
      const normalizeName = value => String(value || "").toLowerCase().replace(/\\s+/g, " ").trim();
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

    if (url.pathname !== "/proxy") return new Response("Not found.", { status: 404, headers });
    if (request.method !== "GET" && request.method !== "POST") return new Response("Method not allowed.", { status: 405, headers });
    const targetValue = url.searchParams.get("target");
    if (!targetValue) return new Response("Missing upstream target.", { status: 400, headers });
    let target;
    try { target = new URL(targetValue); } catch { return new Response("Invalid upstream target.", { status: 400, headers }); }
    if (target.protocol !== "https:" || target.hostname !== UPSTREAM_HOST || target.port || target.username || target.password || target.hash) {
      return new Response("Upstream target is not permitted.", { status: 403, headers });
    }
    const upstreamHeaders = new Headers();
    const accept = request.headers.get("Accept");
    if (accept) upstreamHeaders.set("Accept", accept);
    if (request.method === "POST") upstreamHeaders.set("Content-Type", "application/json");
    let upstream;
    try {
      upstream = await fetch(target.toString(), { method: request.method, headers: upstreamHeaders,
        body: request.method === "POST" ? await request.text() : undefined, redirect: "manual" });
    } catch { return new Response("Unable to contact the FHIRfly service.", { status: 502, headers }); }
    if (upstream.status >= 300 && upstream.status < 400) return new Response("FHIRfly returned a redirect that this relay will not follow.", { status: 502, headers });
    const responseHeaders = new Headers(headers);
    responseHeaders.set("Content-Type", upstream.headers.get("Content-Type") || "application/octet-stream");
    responseHeaders.set("Cache-Control", "no-store");
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  }
};