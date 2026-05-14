# Development Notes

## Local Development

Use:

```bash
npm run dev
```

This starts:

- Vite on `http://localhost:5173`;
- the Socket.IO server on `http://localhost:3001`.

The Vite dev server proxies `/socket.io` and `/api` to the backend, so the browser app can call the socket server from the same origin.

## Phone Testing

For a real phone, open the screen app normally:

```text
http://localhost:5173
```

If the screen is opened with `localhost`, the app asks the backend for the computer's LAN address and uses that in the QR code.

You can force a fixed URL when needed:

```powershell
$env:PUBLIC_BASE_URL="http://YOUR_LAN_IP:5173"; npm.cmd run dev
```

On a deployed server, use the public host:

```bash
PUBLIC_BASE_URL=https://tetris.your-domain.com npm start
```

## Production Testing

Use:

```bash
npm run build
npm start
```

The Node server serves the built app and hosts Socket.IO on the same port.

## Current Prototype Boundaries

- Game state is local to the screen route.
- The server does not persist rooms.
- Controllers are assigned automatically in join order.
- The game is always two-player, and garbage sends `cleared lines - 1` rows to the opponent.
- If a controller disconnects, its slot becomes available again.

## Suggested Next Refactor

Move the Tetris engine out of `src/main.tsx` into:

```text
src/game/constants.ts
src/game/engine.ts
src/game/types.ts
src/game/useTetrisMatch.ts
```

That will make it easier to add tests around piece movement, line clearing, garbage, and game-over behavior.
