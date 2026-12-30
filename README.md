# Universal Monitor

Use another computer as your laptop's second screen, from the browser.

1. On the computer that will be the screen, open the site and choose **This is the monitor**. It shows a code.
2. On the laptop, choose **This is my laptop** and enter the code.
3. Choose Mirror, Extend or One window, and start sharing.

## Extended mode

A web page can only stream a screen that already exists; it cannot add one to the operating system.

- **macOS**: the site generates a Terminal command that builds and runs [`public/universal-display.m`](public/universal-display.m), which adds a virtual screen with the size, orientation, position and main screen you chose. It uses a private macOS API, so a macOS update could break it.
- **Windows**: install [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver), then arrange the screen in Display settings.
- **Anything else**: use an HDMI dummy adapter.

## How it works

Vite + TypeScript, plus one Vercel function. Video travels over WebRTC and is encrypted between the two browsers. [PeerJS](https://peerjs.com)'s free public server handles pairing.

### Different networks

When a direct connection is blocked, the encrypted video goes through a [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/) relay. `api/ice.js` creates short-lived logins for it and needs two Vercel environment variables: `TURN_KEY_ID` and `TURN_KEY_API_TOKEN`. Without them, only direct connections work.

One browser tab drives one display. The monitor cannot send its mouse or keyboard back to the laptop.

## Develop

```sh
npm install
npm run dev
npm run build
```
