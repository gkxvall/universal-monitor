# Universal Monitor

Use another computer as your laptop's second screen, from the browser.

**[Open Universal Monitor](https://universal-monitor.vercel.app)**

## Quick start

You need two computers on the same network, both with internet access and a current version of Chrome, Edge, Firefox or Safari.

1. On the computer that will be the screen, open the site and choose **This is the monitor**. It shows a code.
2. On the laptop, choose **This is my laptop** and enter the code.
3. Choose Mirror, Extend or One window, and start sharing.

## Settings

| Group | Options |
| --- | --- |
| Extended screen (macOS) | Position, main screen, portrait or landscape, size |
| Picture | Fit, rotation, flip, zoom, brightness, contrast, volume |
| Stream | Sharp text or smooth motion, resolution, frame rate, data limit, pointer, sound |

Picture settings can be changed from either computer.

## Extended mode

A web page can only stream a screen that already exists; it cannot add one to the operating system.

- **macOS**: the site generates a Terminal command that builds and runs [`public/universal-display.m`](public/universal-display.m), which adds a virtual screen with the size, orientation, position and main screen you chose. It uses a private macOS API, so a macOS update could break it.
- **Windows**: install [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver), then arrange the screen in Display settings.
- **Anything else**: use an HDMI dummy adapter.

## Troubleshooting

- **The computers can't connect**: put both on the same network and turn off any VPN. Guest Wi-Fi often keeps devices apart.
- **Nothing is shared on macOS**: allow the browser in System Settings > Privacy & Security > Screen & System Audio Recording, then restart it.
- **The picture lags**: use a cable or 5 GHz Wi-Fi, or lower the resolution or data limit.
- **The helper won't build on macOS**: run `xcode-select --install`, then run the command again.

## How it works

Static site (Vite + TypeScript), no backend. Video travels directly between the two browsers over WebRTC and is encrypted. [PeerJS](https://peerjs.com)'s free public server handles pairing, so both computers need internet access to connect.

Both computers should be on the same network. There is no relay (TURN) server, so most connections between different networks will fail. To support them, add a TURN server to `config` in `src/link.ts`.

One browser tab drives one display. The monitor cannot send its mouse or keyboard back to the laptop.

## Develop

```sh
npm install
npm run dev
npm run build
```
