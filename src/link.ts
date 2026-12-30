import { Peer, type DataConnection } from "peerjs";

const PREFIX = "universal-monitor-v1-";
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
export const CODE_LENGTH = 6;

/** How the picture is drawn on the display. Editable from either computer. */
export interface View {
  fit: "contain" | "cover" | "fill" | "actual";
  rotate: 0 | 90 | 180 | 270;
  flip: boolean;
  zoom: number;
  brightness: number;
  contrast: number;
  volume: number;
  stats: boolean;
}

export const DEFAULT_VIEW: View = {
  fit: "contain",
  rotate: 0,
  flip: false,
  zoom: 100,
  brightness: 100,
  contrast: 100,
  volume: 100,
  stats: false,
};

export type Message =
  | { type: "hello"; width: number; height: number; view: View }
  | { type: "view"; view: View }
  | { type: "stopped" }
  | { type: "ping" }
  | { type: "busy" }
  | { type: "bye" };

const clamp = (n: unknown, min: number, max: number, fallback: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;

/** Values arrive from another computer or from storage, so never trust their shape. */
export function cleanView(input: unknown): View {
  const v = (input && typeof input === "object" ? input : {}) as Partial<View>;
  const d = DEFAULT_VIEW;
  return {
    fit: ["contain", "cover", "fill", "actual"].includes(v.fit as string) ? v.fit! : d.fit,
    rotate: [0, 90, 180, 270].includes(v.rotate as number) ? v.rotate! : d.rotate,
    flip: v.flip === true,
    zoom: clamp(v.zoom, 50, 300, d.zoom),
    brightness: clamp(v.brightness, 30, 170, d.brightness),
    contrast: clamp(v.contrast, 50, 150, d.contrast),
    volume: clamp(v.volume, 0, 100, d.volume),
    stats: v.stats === true,
  };
}

export function newCode(): string {
  // Rejection sampling keeps every character equally likely.
  let code = "";
  while (code.length < CODE_LENGTH) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0];
    if (byte < 256 - (256 % ALPHABET.length)) code += ALPHABET[byte % ALPHABET.length];
  }
  return code;
}

export const cleanCode = (raw: string) =>
  [...raw.toUpperCase()].filter((c) => ALPHABET.includes(c)).join("").slice(0, CODE_LENGTH);

export const peerId = (code: string) => PREFIX + code;

const STUN: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

/** Relay logins from our server. Without them only direct connections are possible. */
async function rtcConfig(): Promise<RTCConfiguration> {
  try {
    const res = await fetch("/api/ice", { signal: AbortSignal.timeout(7000) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const { iceServers } = await res.json();
    if (!iceServers) throw new Error("no servers returned");
    return { iceServers: [iceServers].flat() };
  } catch (err) {
    console.warn("No relay available, trying direct connections only:", err);
    return { iceServers: STUN };
  }
}

export async function openPeer(id?: string): Promise<Peer> {
  const config = await rtcConfig();
  return new Promise((resolve, reject) => {
    const options = { debug: 1, config };
    const peer = id ? new Peer(id, options) : new Peer(options);
    const timer = setTimeout(() => fail(Object.assign(new Error("timeout"), { type: "timeout" })), 15000);
    const fail = (err: unknown) => {
      clearTimeout(timer);
      peer.destroy();
      reject(err);
    };
    peer.once("error", fail);
    peer.once("open", () => {
      clearTimeout(timer);
      peer.off("error", fail);
      // Relay logins expire, and a monitor may wait for days. New connections read this config.
      const refresh = setInterval(async () => {
        if (peer.destroyed) return clearInterval(refresh);
        peer.options.config = await rtcConfig();
      }, 60 * 60 * 1000);
      // The pairing server may drop idle sockets. Live video is unaffected; reconnect quietly.
      peer.on("disconnected", () => {
        const retry = () => {
          if (peer.destroyed || !peer.disconnected) return;
          peer.reconnect();
          setTimeout(retry, 5000);
        };
        setTimeout(retry, 1000);
      });
      resolve(peer);
    });
  });
}

/** Ping the other side and call `onLost` once if it goes quiet or the channel closes. */
export function watch(conn: DataConnection, onLost: () => void) {
  let last = Date.now();
  let done = false;
  const stop = () => {
    done = true;
    clearInterval(timer);
  };
  const lost = () => {
    if (done) return;
    stop();
    onLost();
  };
  const timer = setInterval(() => {
    if (Date.now() - last > 15000) return lost();
    if (conn.open) conn.send({ type: "ping" } satisfies Message);
  }, 2000);
  conn.on("data", () => (last = Date.now()));
  conn.on("close", lost);
  return stop;
}

export interface Stats {
  width: number;
  height: number;
  fps: number;
  mbps: number;
  rtt: number | null;
}

/** Poll WebRTC stats once a second for whichever video direction the connection carries. */
export function pollStats(pc: RTCPeerConnection, onStats: (s: Stats) => void) {
  let prevBytes = 0;
  let prevTime = 0;
  const timer = setInterval(async () => {
    if (pc.connectionState === "closed") return clearInterval(timer);
    const s: Stats = { width: 0, height: 0, fps: 0, mbps: 0, rtt: null };
    (await pc.getStats()).forEach((r) => {
      if ((r.type === "inbound-rtp" || r.type === "outbound-rtp") && r.kind === "video") {
        const bytes = r.bytesReceived ?? r.bytesSent ?? 0;
        s.width = r.frameWidth ?? 0;
        s.height = r.frameHeight ?? 0;
        s.fps = Math.round(r.framesPerSecond ?? 0);
        if (prevTime) s.mbps = Math.max(0, ((bytes - prevBytes) * 8) / (r.timestamp - prevTime) / 1000);
        prevBytes = bytes;
        prevTime = r.timestamp;
      }
      if (r.type === "candidate-pair" && r.nominated && r.currentRoundTripTime != null)
        s.rtt = Math.round(r.currentRoundTripTime * 1000);
    });
    onStats(s);
  }, 1000);
  return () => clearInterval(timer);
}

export const describe = (s: Stats) =>
  s.width
    ? `${s.width}×${s.height}, ${s.fps} fps, ${s.mbps.toFixed(1)} Mb/s${s.rtt === null ? "" : `, ${s.rtt} ms`}`
    : "Waiting for picture";
