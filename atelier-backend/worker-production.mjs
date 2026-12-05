// Productiebasis 0.2 – gesloten atelier; uitsluitend vast fictief proefobject.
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

// Gereserveerde proeflocatie. Geen echte inzendingen of externe bestanden.
const PROEF_KEY = "proef/worker-v02.json";
const PROEF_DATA = JSON.stringify({
  id: "PROEF-001",
  round: 1,
  synthetic: true,
  story: "Fictieve test: een klein huisje met warme lichtjes in het bos."
});

async function proef(method, bucket) {
  try {
    if (method === "POST") {
      const object = await bucket.put(PROEF_KEY, PROEF_DATA, {
        onlyIf: new Headers({ "If-None-Match": "*" }),
        httpMetadata: { contentType: "application/json" }
      });
      if (!object) return json({ error: "Proefobject bestaat al; lees of wis het eerst" }, 409);
      return json({ stored: true, id: "PROEF-001", synthetic: true }, 201);
    }
    if (method === "GET" || method === "DELETE") {
      const object = await bucket.get(PROEF_KEY);
      if (!object) return json({ error: "Geen proefobject gevonden" }, 404);
      if (object.size !== new TextEncoder().encode(PROEF_DATA).length ||
          await object.text() !== PROEF_DATA) {
        return json({ error: "Onverwachte inhoud; geen gegevens getoond of gewist" }, 409);
      }
      if (method === "GET") return json({ found: true, submission: JSON.parse(PROEF_DATA) });
      await bucket.delete(PROEF_KEY);
      const remaining = await bucket.head(PROEF_KEY);
      if (remaining) return json({ error: "Verwijdering niet bevestigd" }, 503);
      return json({ deleted: true, remaining: 0 });
    }
    return json({ error: "Methode niet toegestaan" }, 405);
  } catch {
    return json({ error: "Opslagbewerking niet beschikbaar" }, 503);
  }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    const method = request.method;

    if (method === "GET" && (path === "/" || path === "/status")) {
      return json({ atelier: "75 jaar verwondering", version: "0.2", acceptingSubmissions: false });
    }

    if (path === "/admin" || path.startsWith("/admin/")) {
      if (!(await authorized(request, env.ADMIN_TOKEN))) {
        return json({ error: "Niet toegestaan" }, 401);
      }
      if (path === "/admin/proef") {
        return proef(method, env.ATELIER_BUCKET);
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
