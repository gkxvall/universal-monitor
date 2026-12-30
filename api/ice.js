// Hands the browser short-lived relay (TURN) logins, so computers on different networks
// can connect. The long-lived Cloudflare key stays here on the server.
const TTL_SECONDS = 12 * 60 * 60;

export async function GET(request) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

  // Keeps other websites from using this relay. It does not stop a determined script.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return reply({ error: "forbidden" }, 403);

  const { TURN_KEY_ID, TURN_KEY_API_TOKEN } = process.env;
  if (!TURN_KEY_ID || !TURN_KEY_API_TOKEN) return reply({ error: "relay not configured" }, 503);

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${TURN_KEY_ID}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: TTL_SECONDS }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!res.ok) throw new Error(`Cloudflare answered ${res.status}`);
    const { iceServers } = await res.json();
    return reply({ iceServers });
  } catch (err) {
    console.error("relay credentials:", err);
    return reply({ error: "relay unavailable" }, 502);
  }
}
