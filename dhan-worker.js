/**
 * Dhan read-only proxy for Position Manager.
 * No credentials or access tokens are stored by this Worker.
 * Browser access is restricted to the Position Manager GitHub Pages origin.
 */
const ALLOWED_ORIGINS = new Set(["https://aayush-sarvaiya.github.io"]);
const READ_ONLY_PATHS = new Set(["/fundlimit", "/positions", "/holdings"]);

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      ...corsHeaders(origin)
    }
  });
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.has(origin)) {
      return new Response("Forbidden origin", { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);

    const url = new URL(request.url);
    let input;
    try { input = await request.json(); }
    catch { return json({ error: "Invalid JSON request" }, 400, origin); }

    try {
      if (url.pathname === "/auth") {
        const clientId = String(input.clientId || "").trim();
        const pin = String(input.pin || "").trim();
        const totp = String(input.totp || "").trim();
        if (!clientId || !/^\\d{4,8}$/.test(pin) || !/^\\d{6}$/.test(totp)) {
          return json({ error: "Client ID, numeric PIN and six-digit TOTP are required." }, 400, origin);
        }
        const dhanUrl = new URL("https://auth.dhan.co/app/generateAccessToken");
        dhanUrl.searchParams.set("dhanClientId", clientId);
        dhanUrl.searchParams.set("pin", pin);
        dhanUrl.searchParams.set("totp", totp);
        const upstream = await fetch(dhanUrl.toString(), {
          method: "POST", headers: { "Accept": "application/json" }, redirect: "error"
        });
        const txt = await upstream.text();
        let body;
        try { body = txt ? JSON.parse(txt) : {}; }
        catch { body = { message: txt.slice(0, 500) }; }
        return json(body, upstream.status, origin);
      }

      if (url.pathname === "/api") {
        const path = String(input.path || "");
        const clientId = String(input.clientId || "").trim();
        const accessToken = String(input.accessToken || "").trim();
        if (!READ_ONLY_PATHS.has(path)) return json({ error: "This endpoint is not permitted." }, 403, origin);
        if (!clientId || !accessToken) return json({ error: "Client ID and access token are required." }, 400, origin);
        const upstream = await fetch("https://api.dhan.co/v2" + path, {
          method: "GET",
          headers: { "Accept": "application/json", "access-token": accessToken, "client-id": clientId },
          redirect: "error"
        });
        const txt = await upstream.text();
        let body;
        try { body = txt ? JSON.parse(txt) : {}; }
        catch { body = { raw: txt.slice(0, 1000) }; }
        return json(body, upstream.status, origin);
      }
      return json({ error: "Unknown route" }, 404, origin);
    } catch {
      // Never log request bodies, PINs, TOTP values or access tokens.
      return json({ error: "The proxy could not reach Dhan. Try again shortly." }, 502, origin);
    }
  }
};
