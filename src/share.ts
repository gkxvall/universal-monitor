import type { DataConnection, MediaConnection, Peer } from "peerjs";
import { viewControls } from "./controls";
import { cleanCode, cleanView, CODE_LENGTH, describe, openPeer, peerId, pollStats, watch, type Message } from "./link";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const picked = (name: string) =>
  (document.querySelector(`input[name="${name}"]:checked`) as HTMLInputElement | null)?.value ?? "";

const isMac = /Macintosh/.test(navigator.userAgent);
const isWindows = /Windows/.test(navigator.userAgent);
const client = crypto.randomUUID();

let started = false;

export function startShare(prefill: string) {
  const codeInput = $<HTMLInputElement>("code-input");
  if (prefill) codeInput.value = cleanCode(prefill);
  if (started) return;
  started = true;

  const root = $("share");
  const joinError = $("join-error");
  const shareError = $("share-error");
  const connectBtn = $<HTMLButtonElement>("connect");
  const preview = $<HTMLVideoElement>("preview");
  const liveStats = $("live-stats");

  let peer: Peer | null = null;
  let conn: DataConnection | null = null;
  let call: MediaConnection | null = null;
  let stream: MediaStream | null = null;
  let stopWatch = () => {};
  let stopStats = () => {};
  let remote = { width: 1920, height: 1080 };

  const setState = (s: "join" | "setup" | "live") => (root.dataset.state = s);

  if (!navigator.mediaDevices?.getDisplayMedia) {
    joinError.textContent =
      "This browser can't share its screen. Open this page in Chrome, Edge, Firefox or Safari on a computer.";
    connectBtn.disabled = true;
  }

  const setControls = viewControls($("share-controls"), (view) => {
    if (conn?.open) conn.send({ type: "view", view } satisfies Message);
  });

  // ---- Pairing ----

  const stopSharing = (tell = true) => {
    stopStats();
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    preview.srcObject = null;
    const old = call;
    call = null;
    old?.close();
    if (tell && conn?.open) conn.send({ type: "stopped" } satisfies Message);
    if (conn) setState("setup");
  };

  const leave = (message = "") => {
    stopWatch();
    stopSharing(false);
    const oldConn = conn;
    const oldPeer = peer;
    conn = null;
    peer = null;
    if (oldConn?.open) oldConn.send({ type: "bye" } satisfies Message);
    setTimeout(() => oldPeer?.destroy(), 200); // let "bye" go out first
    setState("join");
    joinError.textContent = message;
    connectBtn.disabled = false;
    connectBtn.textContent = "Connect";
  };

  const connect = async () => {
    const code = cleanCode(codeInput.value);
    codeInput.value = code;
    joinError.textContent = "";
    if (code.length !== CODE_LENGTH) {
      joinError.textContent = `Enter all ${CODE_LENGTH} characters of the code on the other computer.`;
      codeInput.focus();
      return;
    }
    connectBtn.disabled = true;
    connectBtn.textContent = "Connecting…";
    try {
      peer = await openPeer();
    } catch {
      return leave("Can't reach the pairing service. Check your internet connection and try again.");
    }
    const mine = peer;
    const next = mine.connect(peerId(code), { reliable: true, serialization: "json", metadata: { client } });
    const timeout = setTimeout(() => {
      if (peer === mine && !conn)
        leave("Couldn't reach the monitor. Put both computers on the same Wi-Fi or network, turn off any VPN, and avoid guest Wi-Fi, which often keeps devices apart.");
    }, 20000);
    mine.on("error", (err) => {
      if (peer !== mine || conn) return;
      clearTimeout(timeout);
      leave(
        err.type === "peer-unavailable"
          ? "No display is using that code. Check that its page is still open and the code matches."
          : "Couldn't connect. Check both internet connections and try again.",
      );
    });
    next.on("data", (raw) => {
      if (peer !== mine) return;
      const msg = raw as Message;
      if (msg.type === "hello") {
        clearTimeout(timeout);
        conn = next;
        stopWatch = watch(next, () => conn === next && leave("The display disconnected."));
        remote = { width: Number(msg.width) || 1920, height: Number(msg.height) || 1080 };
        setControls(cleanView(msg.view));
        $("remote-size").textContent = `${remote.width}×${remote.height}`;
        $<HTMLOptionElement>("size-match").textContent = `Match the display (${remote.width}×${remote.height})`;
        updateCommand();
        setState("setup");
      } else if (msg.type === "view") {
        setControls(cleanView(msg.view));
      } else if (msg.type === "busy") {
        clearTimeout(timeout);
        leave("Another computer is already using that display. Disconnect it there first.");
      } else if (msg.type === "bye") {
        leave("The display disconnected.");
      }
    });
  };

  $("join-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!connectBtn.disabled) void connect();
  });
  $("leave").addEventListener("click", () => leave());
  addEventListener("pagehide", () => conn?.open && conn.send({ type: "bye" } satisfies Message));

  // ---- Streaming ----

  const val = (id: string) => $<HTMLSelectElement>(id).value;

  /** Push the quality settings to the running stream without interrupting it. */
  const applyQuality = async () => {
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    const fps = Number(val("fps"));
    track.contentHint = val("priority") === "motion" ? "motion" : "detail";
    await track.applyConstraints({ frameRate: { ideal: fps, max: fps } }).catch(() => {});
    const sender = call?.peerConnection?.getSenders().find((s) => s.track === track);
    if (!sender) return;
    const params = sender.getParameters();
    if (!params.encodings?.length) return; // not negotiated yet; runs again once connected
    const { width = 0, height = 0 } = track.getSettings();
    const cap = Number(val("resolution"));
    const shortSide = Math.min(width, height);
    params.encodings[0].maxBitrate = Number(val("bitrate")) * 1_000_000;
    params.encodings[0].maxFramerate = fps;
    params.encodings[0].scaleResolutionDownBy = cap && shortSide > cap ? shortSide / cap : 1;
    params.degradationPreference = val("priority") === "motion" ? "maintain-framerate" : "maintain-resolution";
    await sender.setParameters(params).catch((e) => console.warn("quality:", e));
  };
  for (const id of ["resolution", "fps", "bitrate", "priority"])
    $(id).addEventListener("change", () => void applyQuality());

  const share = async () => {
    shareError.textContent = "";
    const mode = picked("mode");
    const fps = Number(val("fps"));
    const options = {
      video: {
        frameRate: { ideal: fps, max: fps },
        displaySurface: mode === "window" ? "window" : "monitor",
        cursor: $<HTMLInputElement>("cursor").checked ? "always" : "never",
      },
      audio: $<HTMLInputElement>("audio").checked
        ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        : false,
      systemAudio: "include",
      surfaceSwitching: "include",
      monitorTypeSurfaces: "include",
    } as DisplayMediaStreamOptions;

    let next: MediaStream;
    try {
      next = await navigator.mediaDevices.getDisplayMedia(options);
    } catch (err) {
      const e = err as DOMException;
      if (e.name === "NotAllowedError")
        shareError.textContent = isMac
          ? "Nothing was shared. If you didn't cancel, allow your browser in System Settings > Privacy & Security > Screen & System Audio Recording, then restart it."
          : "Nothing was shared. Choose a screen or window and allow sharing to continue.";
      else shareError.textContent = `Your browser couldn't capture the screen (${e.name}). Try again.`;
      return;
    }
    if (!conn || !peer) return next.getTracks().forEach((t) => t.stop());

    const oldStream = stream;
    const oldCall = call;
    stream = next;
    call = null;
    oldCall?.close();
    oldStream?.getTracks().forEach((t) => t.stop());

    const track = next.getVideoTracks()[0];
    track.contentHint = val("priority") === "motion" ? "motion" : "detail";
    track.addEventListener("ended", () => stream === next && stopSharing());

    const mine = peer.call(conn.peer, next);
    call = mine;
    const pc = mine.peerConnection;
    pc.addEventListener("connectionstatechange", () => pc.connectionState === "connected" && void applyQuality());
    mine.on("close", () => call === mine && stopSharing());

    preview.srcObject = next;
    void preview.play().catch(() => {});
    stopStats();
    let lastSize = "";
    stopStats = pollStats(pc, (s) => {
      liveStats.textContent = describe(s);
      const { width, height } = track.getSettings();
      const size = `${width}x${height}`;
      if (size !== lastSize) {
        lastSize = size; // the shared window was resized, so the resolution cap needs recomputing
        void applyQuality();
      }
    });
    setState("live");
    scrollTo(0, 0);
  };

  $("start").addEventListener("click", () => void share());
  $("switch").addEventListener("click", () => void share());
  $("stop").addEventListener("click", () => stopSharing());

  // ---- Extended screen setup ----

  const updateCommand = () => {
    const size = val("vsize") === "match" ? `${remote.width}x${remote.height}` : val("vsize");
    const [a, b] = size.split("x").map(Number);
    const portrait = picked("orientation") === "portrait";
    const w = portrait ? Math.min(a, b) : Math.max(a, b);
    const h = portrait ? Math.max(a, b) : Math.min(a, b);
    const main = picked("main") === "display";
    const position = picked("position");
    $("command").textContent =
      `mkdir -p ~/.universal-monitor && cd ~/.universal-monitor && ` +
      `curl -fsSL ${location.origin}/universal-display.m -o universal-display.m && ` +
      `clang -fobjc-arc -framework Foundation -framework CoreGraphics universal-display.m -o universal-display && ` +
      `./universal-display --size ${w}x${h} --position ${position}${main ? " --main" : ""}`;
    const map = $("arrange");
    map.dataset.orientation = portrait ? "portrait" : "landscape";
    map.dataset.main = main ? "display" : "laptop";
  };
  $("extend-setup").addEventListener("change", updateCommand);
  updateCommand();

  $("copy").addEventListener("click", async () => {
    const btn = $("copy");
    try {
      await navigator.clipboard.writeText($("command").textContent ?? "");
      btn.textContent = "Copied";
    } catch {
      getSelection()?.selectAllChildren($("command"));
      btn.textContent = "Press Cmd+C to copy";
    }
    setTimeout(() => (btn.textContent = "Copy command"), 2000);
  });

  $("extend-mac").hidden = !isMac;
  $("extend-windows").hidden = !isWindows;
  $("extend-other").hidden = isMac || isWindows;

  const scr = screen as Screen & { isExtended?: boolean } & EventTarget;
  const showExtended = () => {
    const el = $("extended-status");
    el.hidden = scr.isExtended === undefined;
    el.dataset.ok = String(!!scr.isExtended);
    el.textContent = scr.isExtended
      ? "This computer has a second screen. Start sharing and pick that screen, not your main one."
      : "No second screen found on this computer yet. Finish the setup above first.";
  };
  scr.addEventListener?.("change", showExtended);
  addEventListener("focus", showExtended);
  showExtended();

  const showMode = () => (root.dataset.mode = picked("mode"));
  for (const r of document.querySelectorAll('input[name="mode"]')) r.addEventListener("change", showMode);
  showMode();

  codeInput.addEventListener("input", () => (joinError.textContent = ""));
}
