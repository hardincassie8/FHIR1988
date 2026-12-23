/**
 * CORS relay for the FHIR1988 SMART Health Link browser viewer.
 * Deploy as a Cloudflare Worker. It never receives the SHL decryption key.
 */
const ALLOWED_ORIGIN = "https://hardincassie8.github.io";
const UPSTREAM_HOST = "api.fhirfly.io";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    if (origin !== ALLOWED_ORIGIN) {
      return new Response("Origin not allowed.", { status: 403 });
    }
    const headers = corsHeaders(origin);
    const requestUrl = new URL(request.url);
    if (requestUrl.pathname !== "/proxy") {
      return new Response("Not found.", { status: 404, headers });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Method not allowed.", { status: 405, headers });
    }

    const targetValue = requestUrl.searchParams.get("target");
    if (!targetValue) return new Response("Missing upstream target.", { status: 400, headers });

    let target;
    try {
      target = new URL(targetValue);
    } catch {
      return new Response("Invalid upstream target.", { status: 400, headers });
    }
    if (target.protocol !== "https:" || target.hostname !== UPSTREAM_HOST
      || target.port || target.username || target.password || target.hash) {
      return new Response("Upstream target is not permitted.", { status: 403, headers });
    }

    const upstreamHeaders = new Headers();
    const accept = request.headers.get("Accept");
    if (accept) upstreamHeaders.set("Accept", accept);
    if (request.method === "POST") upstreamHeaders.set("Content-Type", "application/json");

    let upstream;
    try {
      upstream = await fetch(target.toString(), {
        method: request.method,
        headers: upstreamHeaders,
        body: request.method === "POST" ? await request.text() : undefined,
        redirect: "manual",
      });
    } catch {
      return new Response("Unable to contact the FHIRfly service.", { status: 502, headers });
    }

    // Do not follow redirects to arbitrary hosts; return upstream status safely.
    if (upstream.status >= 300 && upstream.status < 400) {
      return new Response("FHIRfly returned a redirect that this relay will not follow.", { status: 502, headers });
    }
    const responseHeaders = new Headers(headers);
    responseHeaders.set("Content-Type", upstream.headers.get("Content-Type") || "application/octet-stream");
    responseHeaders.set("Cache-Control", "no-store");
    responseHeaders.set("X-Content-Type-Options", "nosniff");
    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  },
};
