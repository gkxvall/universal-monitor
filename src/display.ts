import type { DataConnection, MediaConnection, Peer } from "peerjs";
import { viewControls } from "./controls";
import { cleanView, describe, newCode, openPeer, peerId, pollStats, watch, type Message, type View } from "./link";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const CODE_KEY = "um-code";
const VIEW_KEY = "um-view";

let started = false;

export async function startDisplay() {
  if (started) return;
  started = true;

  const root = $("display");
  const video = $<HTMLVideoElement>("video");
  const status = $("display-status");
  const codeEl = $("code");
  const statsEl = $("stats");
  const soundBtn = $("unmute");
  $("site").textContent = location.host;

  let view: View = cleanView(JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null"));
  let conn: DataConnection | null = null;
  let call: MediaConnection | null = null;
  let stopWatch = () => {};
  let stopStats = () => {};

  const setState = (s: "waiting" | "paired" | "live") => {
    root.dataset.state = s;
    if (s === "waiting") status.textContent = "Ready. Waiting for the other computer.";
    if (s === "paired") status.textContent = "Connected. Now choose what to share on the other computer.";
  };

  const draw = () => {
    const turned = view.rotate % 180 !== 0;
    const { clientWidth: w, clientHeight: h } = root;
    const actual = view.fit === "actual";
    video.style.width = `${actual ? video.videoWidth / devicePixelRatio : turned ? h : w}px`;
    video.style.height = `${actual ? video.videoHeight / devicePixelRatio : turned ? w : h}px`;
    video.style.objectFit = actual ? "fill" : view.fit;
    video.style.transform = `translate(-50%, -50%) rotate(${view.rotate}deg) scale(${((view.flip ? -1 : 1) * view.zoom) / 100}, ${view.zoom / 100})`;
    video.style.filter =
      view.brightness === 100 && view.contrast === 100
        ? "none"
        : `brightness(${view.brightness}%) contrast(${view.contrast}%)`;
    video.volume = view.volume / 100;
    statsEl.hidden = !view.stats;
  };
  const applyView = (v: View) => {
    view = v;
    localStorage.setItem(VIEW_KEY, JSON.stringify(v));
    draw();
  };
  const setControls = viewControls($("display-controls"), (v) => {
    applyView(v);
    if (conn?.open) conn.send({ type: "view", view: v } satisfies Message);
  });
  setControls(view);
  draw();
  new ResizeObserver(draw).observe(root);
  video.addEventListener("resize", draw);

  const endCall = () => {
    stopStats();
    const old = call;
    call = null;
    old?.close();
    video.srcObject = null;
    soundBtn.hidden = true;
  };
  const unpair = () => {
    stopWatch();
    endCall();
    const old = conn;
    conn = null;
    old?.close();
    setState("waiting");
  };

  const onConnection = (next: DataConnection) => {
    const sameLaptop = !!conn && !!next.metadata?.client && next.metadata.client === conn.metadata?.client;
    if (conn && !sameLaptop) {
      next.on("open", () => {
        next.send({ type: "busy" } satisfies Message);
        setTimeout(() => next.close(), 1000);
      });
      return;
    }
    if (conn) unpair();
    conn = next;
    const gone = () => conn === next && unpair();
    stopWatch = watch(next, gone);
    next.on("open", () => {
      next.send({
        type: "hello",
        width: Math.round(screen.width * devicePixelRatio),
        height: Math.round(screen.height * devicePixelRatio),
        view,
      } satisfies Message);
      setState("paired");
    });
    next.on("data", (raw) => {
      if (conn !== next) return;
      const msg = raw as Message;
      if (msg.type === "view") {
        applyView(cleanView(msg.view));
        setControls(view);
      } else if (msg.type === "stopped") {
        endCall();
        setState("paired");
      } else if (msg.type === "bye") {
        unpair();
      }
    });
  };

  const onCall = (next: MediaConnection) => {
    if (!conn || next.peer !== conn.peer) return next.close(); // only the paired laptop may send video
    endCall();
    call = next;
    next.on("stream", async (stream) => {
      if (call !== next || video.srcObject === stream) return;
      video.srcObject = stream;
      setState("live");
      for (const r of next.peerConnection.getReceivers()) {
        // Ask for the smallest buffer: a monitor needs low delay more than perfect smoothness.
        if ("jitterBufferTarget" in r) (r as { jitterBufferTarget: number | null }).jitterBufferTarget = 0;
      }
      stopStats();
      stopStats = pollStats(next.peerConnection, (s) => (statsEl.textContent = describe(s)));
      video.muted = false;
      try {
        await video.play();
      } catch {
        if (call !== next) return;
        video.muted = true;
        soundBtn.hidden = stream.getAudioTracks().length === 0;
        await video.play().catch(() => {});
      }
    });
    next.on("close", () => {
      if (call !== next) return;
      endCall();
      setState(conn ? "paired" : "waiting");
    });
    next.answer();
  };

  soundBtn.addEventListener("click", () => {
    video.muted = false;
    soundBtn.hidden = true;
  });

  // Full screen
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".fullscreen")) {
    if (!document.fullscreenEnabled) btn.hidden = true;
    btn.addEventListener("click", () =>
      document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen({ navigationUI: "hide" }),
    );
  }
  document.addEventListener("fullscreenchange", () => {
    for (const btn of document.querySelectorAll(".fullscreen"))
      btn.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
  video.addEventListener("dblclick", () => root.requestFullscreen?.().catch(() => {}));

  $("disconnect").addEventListener("click", () => {
    if (conn?.open) conn.send({ type: "bye" } satisfies Message);
    setTimeout(unpair, 100);
  });

  // The menu shows on movement and hides again, like a monitor's own menu.
  const panel = $<HTMLDetailsElement>("display-panel");
  let idle = 0;
  const wake = () => {
    root.classList.remove("idle");
    clearTimeout(idle);
    idle = window.setTimeout(() => !panel.open && root.classList.add("idle"), 2500);
  };
  for (const e of ["pointermove", "pointerdown", "keydown", "focusin"]) root.addEventListener(e, wake);
  panel.addEventListener("toggle", wake);
  wake();

  // Keep the screen from sleeping
  const keepAwake = () => {
    if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => {});
  };
  document.addEventListener("visibilitychange", keepAwake);
  keepAwake();

  addEventListener("pagehide", () => conn?.open && conn.send({ type: "bye" } satisfies Message));

  // Go online. Reuse this tab's code after a reload so the laptop can come straight back.
  status.textContent = "Getting a code…";
  let peer: Peer | null = null;
  let code = sessionStorage.getItem(CODE_KEY) ?? newCode();
  for (let attempt = 0; !peer; attempt++) {
    try {
      peer = await openPeer(peerId(code));
    } catch (err) {
      const taken = (err as { type?: string }).type === "unavailable-id";
      if (taken && attempt >= 2) code = newCode();
      if (!taken) status.textContent = "Can't reach the pairing service. Check your internet connection. Trying again…";
      await new Promise((r) => setTimeout(r, taken ? 1000 : 4000));
    }
  }
  sessionStorage.setItem(CODE_KEY, code);
  codeEl.textContent = code;
  codeEl.setAttribute("aria-label", `Code: ${[...code].join(" ")}`);
  peer.on("connection", onConnection);
  peer.on("call", onCall);
  peer.on("error", (e) => console.warn("pairing service:", e.type));
  setState("waiting");
}
