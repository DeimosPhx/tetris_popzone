# Architecture Notes

Phone Tetris has three moving pieces:

```text
Screen route       React view that renders the game and QR code
Controller route   React view optimized for phone touch input
Socket server      Room assignment and input relay
```

## Room Flow

1. The screen opens `/game`, which creates a fresh room and redirects to `/game/:roomId?mode=duo`.
2. The screen socket emits `screen:join`.
3. The screen renders a QR code pointing to `/controller/:roomId`.
4. A phone opens the controller URL and emits `controller:join`.
5. The server assigns Player 1 or Player 2.
6. Controller button presses emit `controller:input`.
7. The server relays input to every socket in the room.
8. The screen applies the input to the local Tetris game state.

## QR URL Resolution

The screen asks `/api/network` for connection details before rendering the QR code.

Priority order:

1. `PUBLIC_BASE_URL`, when configured.
2. The computer's LAN address when the screen was opened through `localhost`.
3. The current browser origin for hosted deployments.

This keeps local phone testing easy while still allowing real deployments to provide a stable public URL.

## Why The Screen Owns Game State

The backend is deliberately small. It does not simulate Tetris; it only connects devices and relays input. That makes the app simple to embed and keeps input latency low.

For a competitive online version, move game state authority to the server so screens cannot diverge. For local event screens, the current setup is lighter and easier to operate.

## Iframe Model

The iframe should load the room-creating game route directly:

```text
/game
```

The app does not require top-level browser APIs, so it can run inside a parent frame. A future mainframe integration can add `window.postMessage` commands for:

- creating or replacing a room;
- restarting the match;
- sending match results back to the parent shell.

## Socket Events

Screen to server:

```text
screen:join { roomId }
```

Controller to server:

```text
controller:join { roomId, name }
controller:input { roomId, playerId, action }
```

Server to clients:

```text
room:state { screens, controllers }
controller:assigned { playerId }
controller:full
controller:input { playerId, action }
```

## Controller Actions

```text
left
right
rotate
softDrop
hardDrop
restart
```
