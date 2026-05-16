# Phone Tetris

A browser-based Tetris prototype designed for a shared screen plus phone controllers. The screen view can run inside an iframe, shows a QR code, and accepts one or two phone controllers over WebSockets.

## Features

- Two-player rooms.
- QR-based controller pairing.
- Phone-friendly controller page.
- Keyboard fallback on the screen view.
- Real-time input relay with Socket.IO.
- Responsive screen layout for iframe embedding.
- Garbage-line attacks in two-player mode when a player clears multiple lines.

## Tech Stack

- React + TypeScript for the UI.
- Vite for local development and client builds.
- Express + Socket.IO for room pairing and controller input relay.
- QRCode for generating the phone join code in the screen app.

The Tetris logic currently lives in `src/main.tsx` so the prototype is easy to inspect. If the game grows, the next sensible step is moving the engine into `src/game/`.

## Getting Started

Install dependencies:

```bash
npm install
```

Run the development app:

```bash
npm run dev
```

Open the screen app:

```text
http://localhost:5173
```

Start the game, then scan the QR code from each phone on the same network.

The QR code automatically avoids `localhost` when possible. If the screen is opened at `http://localhost:5173`, the app asks the server for the computer's LAN address and generates a controller URL like:

```text
http://192.168.1.25:5173/controller/ABC123
```

Your phone still needs to be on the same network as the computer.

## Production Run

Build and serve the app from the Node server:

```bash
npm run build
npm start
```

By default the production server listens on:

```text
http://localhost:3001
```

You can change the port:

```bash
PORT=8080 npm start
```

On Windows PowerShell:

```powershell
$env:PORT=8080; npm start
```

## Public Controller URL

For deployments behind Apache, set the public URL in a server-local config file:

```bash
cp config/app.config.example.json config/app.config.json
nano config/app.config.json
```

Example:

```json
{
  "publicBaseUrl": "https://tetris.your-domain.com"
}
```

`config/app.config.json` is ignored by git so each server can keep its own URL.

QR code URL priority is:

1. `config/app.config.json` with `publicBaseUrl`;
2. `.env` with `PUBLIC_BASE_URL=...`;
3. process environment variable `PUBLIC_BASE_URL`;
4. automatic local fallback.

When no public URL is configured, the app uses:

- the computer's LAN address if the screen was opened from `localhost`;
- the current browser origin for normal hosted URLs.

## Routes

- `/` - start screen.
- `/game` - creates a fresh two-player room and redirects to it.
- `/game/:roomId?mode=duo` - shared screen two-player game.
- `/controller/:roomId` - phone controller page.

## Controls

Phone controls:

- Left arrow: move left.
- Right arrow: move right.
- Down arrow: soft drop.
- Rotate icon: rotate.
- Lightning icon: hard drop.
- Restart button: restart that player's board.

Keyboard fallback on the screen:

- Player 1: arrow keys + space for hard drop.
- Player 2: W/A/S/D + Shift for hard drop.
- R: restart Player 1.

## Iframe Embedding

The game screen is designed to fit inside an iframe. Embed the game route directly:

```html
<iframe
  src="https://your-host.example/game"
  title="Phone Tetris"
  allow="fullscreen"
></iframe>
```

Recommended iframe styles:

```css
iframe {
  width: 100%;
  height: 100%;
  border: 0;
}
```

If the parent "mainframe" needs to create rooms or configure mode later, the clean next step is adding a small `postMessage` bridge for commands like `create-room` and `restart`.

## Architecture

```text
Shared screen
  /game/:roomId
  joins the room as a screen
  renders the game and QR code

Phone controller
  /controller/:roomId
  joins the room as Player 1 or Player 2
  sends input events

Node server
  tracks rooms
  assigns controllers
  relays controller input to the screen
```

The screen view owns the game loop. The server only handles pairing and input relay, which keeps latency low and the backend simple.

More detail:

- [Architecture notes](docs/architecture.md)
- [Development notes](docs/development.md)

## Next Improvements

- Move game logic from `src/main.tsx` into dedicated game modules.
- Add controller names and a ready screen before the match starts.
- Add sound and visual effects with a user-triggered mute toggle.
- Add persistent match settings such as gravity speed, garbage behavior, and win condition.
- Add a `postMessage` API for the embedding mainframe.
