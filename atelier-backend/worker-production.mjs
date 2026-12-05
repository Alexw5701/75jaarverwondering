// Productiebasis 0.1 – gesloten atelier; geen uploads of verwijderingen.
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer"
    }
  });
}

async function authorized(request, token) {
  if (typeof token !== "string" || token.length < 32) return false;
  const header = request.headers.get("Authorization");
  if (!header || !header.startsWith("Bearer ") || header.length > 1024) return false;
  const encoder = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(header.slice(7))));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(token)));
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const method = request.method;

    if (method === "GET" && (path === "/" || path === "/status")) {
      return json({ atelier: "75 jaar verwondering", version: "0.1", acceptingSubmissions: false });
    }

    if (path === "/admin" || path.startsWith("/admin/")) {
      if (!(await authorized(request, env.ADMIN_TOKEN))) {
        return json({ error: "Niet toegestaan" }, 401);
      }
      if (method === "GET" && path === "/admin/status") {
        try {
          const page = await env.ATELIER_BUCKET.list({ limit: 1 });
          return json({ storageConnected: true, storageEmpty: page.objects.length === 0 && !page.truncated, acceptingSubmissions: false });
        } catch {
          return json({ error: "Opslag niet beschikbaar" }, 503);
        }
      }
      return json({ error: "Niet gevonden" }, 404);
    }

    if (path === "/submit") {
      return json({ error: "Het atelier is nog gesloten" }, 503);
    }
    return json({ error: "Niet gevonden" }, 404);
  }
};
