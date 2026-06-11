import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { io, Socket } from "socket.io-client";
import QRCode from "qrcode";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Gamepad2,
  Home,
  QrCode,
  RefreshCw,
  RotateCw,
  Zap
} from "lucide-react";
import "./styles.css";

type Mode = "duo";
type Action = "left" | "right" | "rotate" | "softDrop" | "hardDrop" | "restart";
type Cell = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
type Matrix = number[][];
type PlayerId = 1 | 2;

const WIDTH = 10;
const HEIGHT = 20;
const EMPTY_BOARD: Cell[][] = Array.from({ length: HEIGHT }, () => Array<Cell>(WIDTH).fill(0));

const PIECES: Record<Cell, Matrix> = {
  0: [],
  1: [[1, 1, 1, 1]],
  2: [
    [2, 0, 0],
    [2, 2, 2]
  ],
  3: [
    [0, 0, 3],
    [3, 3, 3]
  ],
  4: [
    [4, 4],
    [4, 4]
  ],
  5: [
    [0, 5, 5],
    [5, 5, 0]
  ],
  6: [
    [0, 6, 0],
    [6, 6, 6]
  ],
  7: [
    [7, 7, 0],
    [0, 7, 7]
  ]
};

const COLORS = ["empty", "cyan", "blue", "orange", "yellow", "green", "purple", "red"];
const PLAYER_NAMES: Record<PlayerId, string> = { 1: "Player 1", 2: "Player 2" };

interface Piece {
  type: Cell;
  matrix: Matrix;
  x: number;
  y: number;
}

interface PlayerState {
  id: PlayerId;
  board: Cell[][];
  active: Piece;
  next: Cell;
  bag: Cell[];
  score: number;
  lines: number;
  level: number;
  gameOver: boolean;
}

interface RoomState {
  screens: number;
  controllers: Array<{ playerId: PlayerId; name: string }>;
}

interface NetworkInfo {
  configuredBaseUrl?: string;
  lanBaseUrl?: string;
}

function cloneBoard(board: Cell[][]) {
  return board.map((row) => [...row]) as Cell[][];
}

function shuffleBag(): Cell[] {
  const bag: Cell[] = [1, 2, 3, 4, 5, 6, 7];
  for (let i = bag.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

function drawFromBag(bag: Cell[]) {
  const nextBag = bag.length ? [...bag] : shuffleBag();
  const type = nextBag.shift() as Cell;
  return { type, bag: nextBag };
}

function spawnPiece(type: Cell): Piece {
  const matrix = PIECES[type].map((row) => [...row]);
  return {
    type,
    matrix,
    x: Math.floor((WIDTH - matrix[0].length) / 2),
    y: -1
  };
}

function createPlayer(id: PlayerId): PlayerState {
  let bag = shuffleBag();
  const first = drawFromBag(bag);
  bag = first.bag;
  const second = drawFromBag(bag);
  return {
    id,
    board: cloneBoard(EMPTY_BOARD),
    active: spawnPiece(first.type),
    next: second.type,
    bag: second.bag,
    score: 0,
    lines: 0,
    level: 1,
    gameOver: false
  };
}

function collides(board: Cell[][], piece: Piece, offsetX = 0, offsetY = 0, matrix = piece.matrix) {
  for (let y = 0; y < matrix.length; y += 1) {
    for (let x = 0; x < matrix[y].length; x += 1) {
      if (!matrix[y][x]) continue;
      const targetX = piece.x + x + offsetX;
      const targetY = piece.y + y + offsetY;
      if (targetX < 0 || targetX >= WIDTH || targetY >= HEIGHT) return true;
      if (targetY >= 0 && board[targetY][targetX]) return true;
    }
  }
  return false;
}

function rotate(matrix: Matrix) {
  return matrix[0].map((_, index) => matrix.map((row) => row[index]).reverse());
}

function mergePiece(board: Cell[][], piece: Piece) {
  const next = cloneBoard(board);
  piece.matrix.forEach((row, y) => {
    row.forEach((value, x) => {
      if (!value) return;
      const boardY = piece.y + y;
      const boardX = piece.x + x;
      if (boardY >= 0 && boardY < HEIGHT && boardX >= 0 && boardX < WIDTH) {
        next[boardY][boardX] = value as Cell;
      }
    });
  });
  return next;
}

function clearLines(board: Cell[][]) {
  const kept = board.filter((row) => row.some((cell) => !cell));
  const cleared = HEIGHT - kept.length;
  while (kept.length < HEIGHT) {
    kept.unshift(Array<Cell>(WIDTH).fill(0));
  }
  return { board: kept as Cell[][], cleared };
}

function addGarbage(board: Cell[][], amount: number) {
  const next = cloneBoard(board);
  for (let i = 0; i < amount; i += 1) {
    next.shift();
    const gap = Math.floor(Math.random() * WIDTH);
    next.push(Array.from({ length: WIDTH }, (_, index) => (index === gap ? 0 : 7)) as Cell[]);
  }
  return next;
}

function lockAndSpawn(player: PlayerState): { player: PlayerState; attack: number } {
  const merged = mergePiece(player.board, player.active);
  const result = clearLines(merged);
  const lineScores = [0, 100, 300, 500, 800];
  const drawn = drawFromBag(player.bag);
  const active = spawnPiece(player.next);
  const gameOver = collides(result.board, active);
  const totalLines = player.lines + result.cleared;

  return {
    player: {
      ...player,
      board: result.board,
      active,
      next: drawn.type,
      bag: drawn.bag,
      score: player.score + lineScores[result.cleared] * player.level,
      lines: totalLines,
      level: Math.floor(totalLines / 10) + 1,
      gameOver
    },
    attack: result.cleared > 1 ? result.cleared - 1 : 0
  };
}

function stepPlayer(player: PlayerState): { player: PlayerState; attack: number } {
  if (player.gameOver) return { player, attack: 0 };
  if (!collides(player.board, player.active, 0, 1)) {
    return {
      player: { ...player, active: { ...player.active, y: player.active.y + 1 } },
      attack: 0
    };
  }
  return lockAndSpawn(player);
}

function applyAction(player: PlayerState, action: Action): { player: PlayerState; attack: number } {
  if (action === "restart") return { player: createPlayer(player.id), attack: 0 };
  if (player.gameOver) return { player, attack: 0 };

  if (action === "left" && !collides(player.board, player.active, -1, 0)) {
    return { player: { ...player, active: { ...player.active, x: player.active.x - 1 } }, attack: 0 };
  }
  if (action === "right" && !collides(player.board, player.active, 1, 0)) {
    return { player: { ...player, active: { ...player.active, x: player.active.x + 1 } }, attack: 0 };
  }
  if (action === "rotate") {
    const matrix = rotate(player.active.matrix);
    for (const kick of [0, -1, 1, -2, 2]) {
      if (!collides(player.board, player.active, kick, 0, matrix)) {
        return {
          player: { ...player, active: { ...player.active, x: player.active.x + kick, matrix } },
          attack: 0
        };
      }
    }
  }
  if (action === "softDrop") {
    return stepPlayer(player);
  }
  if (action === "hardDrop") {
    let active = player.active;
    while (!collides(player.board, active, 0, 1)) {
      active = { ...active, y: active.y + 1 };
    }
    return lockAndSpawn({ ...player, active, score: player.score + 2 });
  }
  return { player, attack: 0 };
}

function visibleBoard(player: PlayerState) {
  const board = cloneBoard(player.board);
  player.active.matrix.forEach((row, y) => {
    row.forEach((value, x) => {
      if (!value) return;
      const boardY = player.active.y + y;
      const boardX = player.active.x + x;
      if (boardY >= 0 && boardY < HEIGHT && boardX >= 0 && boardX < WIDTH) {
        board[boardY][boardX] = value as Cell;
      }
    });
  });
  return board;
}

function useSocket() {
  const [socket, setSocket] = useState<Socket | null>(null);

  useEffect(() => {
    const nextSocket = io();
    setSocket(nextSocket);
    return () => {
      nextSocket.disconnect();
    };
  }, []);

  return socket;
}

function randomRoomId() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

function parseRoute() {
  const [, route, roomId] = window.location.pathname.split("/");
  const params = new URLSearchParams(window.location.search);
  return {
    route: route || "home",
    roomId,
    mode: "duo" as Mode
  };
}

function isLocalHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

function useControllerBaseUrl() {
  const [baseUrl, setBaseUrl] = useState(window.location.origin);

  useEffect(() => {
    let cancelled = false;

    async function loadBaseUrl() {
      try {
        const response = await fetch("/api/network");
        if (!response.ok) return;

        const network = (await response.json()) as NetworkInfo;
        const nextBaseUrl =
          network.configuredBaseUrl ||
          (isLocalHost(window.location.hostname) && network.lanBaseUrl
            ? network.lanBaseUrl
            : window.location.origin);

        if (!cancelled) setBaseUrl(nextBaseUrl);
      } catch {
        if (!cancelled) setBaseUrl(window.location.origin);
      }
    }

    loadBaseUrl();
    return () => {
      cancelled = true;
    };
  }, []);

  return baseUrl;
}

function HomeScreen() {
  const start = () => {
    window.location.href = `/game/${randomRoomId()}?mode=duo`;
  };

  return (
    <main className="home-shell">
      <section className="home-panel">
        <div className="brand-row">
          <Gamepad2 size={34} />
          <span>Phone Tetris</span>
        </div>
        <h1>Big-screen Tetris with phones as controllers.</h1>
        <p>
          Start a two-player room, show the QR code on the shared screen, then let both players join from
          their phones.
        </p>
        <div className="start-actions">
          <button className="primary-button" onClick={start}>
            <QrCode size={20} />
            Start game
          </button>
        </div>
      </section>
    </main>
  );
}

function GameScreen({ roomId, mode }: { roomId: string; mode: Mode }) {
  const socket = useSocket();
  const controllerBaseUrl = useControllerBaseUrl();
  const [room, setRoom] = useState<RoomState>({ screens: 0, controllers: [] });
  const [qr, setQr] = useState("");
  const [players, setPlayers] = useState<Record<PlayerId, PlayerState>>({
    1: createPlayer(1),
    2: createPlayer(2)
  });
  const lastTick = useRef(0);
  const playerCount = 2;
  const controllerUrl = `${controllerBaseUrl}/controller/${roomId}`;
  const connectedPlayers = useMemo(
    () => new Set(room.controllers.map((controller) => controller.playerId)),
    [room.controllers]
  );

  useEffect(() => {
    QRCode.toDataURL(controllerUrl, { margin: 1, width: 260 }).then(setQr);
  }, [controllerUrl]);

  useEffect(() => {
    if (!socket) return;
    socket.emit("screen:join", { roomId });
    socket.on("room:state", setRoom);
    socket.on("controller:input", ({ playerId, action }: { playerId: PlayerId; action: Action }) => {
      if (playerId > playerCount) return;
      setPlayers((current) => applyPlayerAction(current, playerId, action, playerCount));
    });
    return () => {
      socket.off("room:state", setRoom);
      socket.off("controller:input");
    };
  }, [socket, roomId, playerCount]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const keyMap: Record<string, { playerId: PlayerId; action: Action }> = {
        ArrowLeft: { playerId: 1, action: "left" },
        ArrowRight: { playerId: 1, action: "right" },
        ArrowUp: { playerId: 1, action: "rotate" },
        ArrowDown: { playerId: 1, action: "softDrop" },
        " ": { playerId: 1, action: "hardDrop" },
        a: { playerId: 2, action: "left" },
        d: { playerId: 2, action: "right" },
        w: { playerId: 2, action: "rotate" },
        s: { playerId: 2, action: "softDrop" },
        Shift: { playerId: 2, action: "hardDrop" },
        r: { playerId: 1, action: "restart" }
      };
      const mapped = keyMap[event.key];
      if (!mapped || mapped.playerId > playerCount) return;
      event.preventDefault();
      setPlayers((current) => applyPlayerAction(current, mapped.playerId, mapped.action, playerCount));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [playerCount]);

  useEffect(() => {
    let frame = 0;
    const loop = (time: number) => {
      setPlayers((current) => {
        if (connectedPlayers.size === 0) return current;
        const maxLevel = Math.max(current[1].level, playerCount === 2 ? current[2].level : 1);
        const interval = Math.max(150, 760 - maxLevel * 55);
        if (time - lastTick.current < interval) return current;
        lastTick.current = time;
        return tickPlayers(current, playerCount, connectedPlayers);
      });
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playerCount, connectedPlayers]);

  const winner = playerCount === 2 ? getWinner(players) : null;

  return (
    <main className="game-shell">
      <header className="game-header">
        <a className="icon-link" href="/" title="Home">
          <Home size={22} />
        </a>
        <div>
          <strong>Room {roomId}</strong>
          <span>Two-player match</span>
        </div>
        <button className="icon-button" title="Restart" onClick={() => setPlayers({ 1: createPlayer(1), 2: createPlayer(2) })}>
          <RefreshCw size={20} />
        </button>
      </header>

      <section className="arena duo">
        <PlayerBoard player={players[1]} connected={connectedPlayers.has(1)} />
        <PlayerBoard player={players[2]} connected={connectedPlayers.has(2)} />
      </section>

      <aside className="qr-panel">
        <div className="qr-card">
          {qr && <img src={qr} alt="Controller QR code" />}
        </div>
        <div className="status-row">
          <span>{room.controllers.length}/{playerCount} phones connected</span>
          {winner && <strong>{PLAYER_NAMES[winner]} wins</strong>}
        </div>
      </aside>
    </main>
  );
}

function applyPlayerAction(
  players: Record<PlayerId, PlayerState>,
  playerId: PlayerId,
  action: Action,
  playerCount: number
) {
  const result = applyAction(players[playerId], action);
  const next = { ...players, [playerId]: result.player };
  if (playerCount === 2 && result.attack > 0) {
    const opponent = playerId === 1 ? 2 : 1;
    next[opponent] = {
      ...next[opponent],
      board: addGarbage(next[opponent].board, result.attack)
    };
  }
  return next;
}

function tickPlayers(
  players: Record<PlayerId, PlayerState>,
  playerCount: number,
  connectedPlayers: ReadonlySet<PlayerId>
) {
  let next = { ...players };
  ([1, 2] as PlayerId[]).slice(0, playerCount).forEach((playerId) => {
    if (!connectedPlayers.has(playerId)) return;
    const result = stepPlayer(next[playerId]);
    next = { ...next, [playerId]: result.player };
    if (playerCount === 2 && result.attack > 0) {
      const opponent = playerId === 1 ? 2 : 1;
      next[opponent] = { ...next[opponent], board: addGarbage(next[opponent].board, result.attack) };
    }
  });
  return next;
}

function getWinner(players: Record<PlayerId, PlayerState>) {
  if (players[1].gameOver && !players[2].gameOver) return 2;
  if (players[2].gameOver && !players[1].gameOver) return 1;
  return null;
}

function PlayerBoard({ player, connected }: { player: PlayerState; connected: boolean }) {
  const board = useMemo(() => visibleBoard(player), [player]);

  return (
    <article className="player-panel">
      <div className="player-topline">
        <div>
          <strong>{PLAYER_NAMES[player.id]}</strong>
          <span className={connected ? "connected" : "waiting"}>
            {connected ? "phone connected" : "waiting for phone"}
          </span>
        </div>
        <div className="score-box">
          <span>Score</span>
          <strong>{player.score}</strong>
        </div>
      </div>

      <div className="board-wrap">
        <div className="board">
          {board.flatMap((row, y) =>
            row.map((cell, x) => <span className={`cell ${COLORS[cell]}`} key={`${y}-${x}`} />)
          )}
        </div>
        {player.gameOver && <div className="overlay">Game over</div>}
      </div>

      <div className="player-footer">
        <span>Lines {player.lines}</span>
        <span>Level {player.level}</span>
        <span>Next</span>
        <span className={`next-piece ${COLORS[player.next]}`} />
      </div>
    </article>
  );
}

function ControllerScreen({ roomId }: { roomId: string }) {
  const socket = useSocket();
  const [playerId, setPlayerId] = useState<PlayerId | null>(null);
  const [isFull, setIsFull] = useState(false);

  useEffect(() => {
    if (!socket) return;
    socket.emit("controller:join", { roomId, name: "Phone player" });
    socket.on("controller:assigned", ({ playerId: assigned }: { playerId: PlayerId }) => setPlayerId(assigned));
    socket.on("controller:full", () => setIsFull(true));
    return () => {
      socket.off("controller:assigned");
      socket.off("controller:full");
    };
  }, [socket, roomId]);

  const send = (action: Action) => {
    if (!socket || !playerId) return;
    navigator.vibrate?.(action === "hardDrop" ? 28 : 14);
    socket.emit("controller:input", { roomId, playerId, action });
  };

  if (isFull) {
    return (
      <main className="controller-shell player-waiting">
        <section className="controller-card room-full-card">
          <div className="controller-title">
            <Gamepad2 size={30} />
            <div>
              <strong>Room full</strong>
              <span>Room {roomId}</span>
            </div>
          </div>
          <p className="room-full-message">Two players are already connected.</p>
          <button className="restart-button" onClick={() => window.location.reload()}>
            <RefreshCw size={20} />
            Try again
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className={`controller-shell player-${playerId ?? "waiting"}`}>
      <section className="controller-card">
        <div className="controller-title">
          <Gamepad2 size={30} />
          <div>
            <strong>{playerId ? PLAYER_NAMES[playerId] : "Joining room"}</strong>
            <span>Room {roomId}</span>
          </div>
        </div>

        <div className="controller-pad">
          <button className="pad-button rotate-button" onPointerDown={() => send("rotate")} aria-label="Rotate">
            <RotateCw size={42} />
            <span>Rotate</span>
          </button>
          <button className="pad-button hard-drop-button" onPointerDown={() => send("hardDrop")} aria-label="Hard drop">
            <Zap size={46} />
            <span>Drop</span>
          </button>
          <div className="movement-row" aria-label="Movement controls">
            <button className="pad-button move-button" onPointerDown={() => send("left")} aria-label="Left">
              <ArrowLeft size={46} />
            </button>
            <button className="pad-button move-button soft-drop-button" onPointerDown={() => send("softDrop")} aria-label="Soft drop">
              <ArrowDown size={46} />
            </button>
            <button className="pad-button move-button" onPointerDown={() => send("right")} aria-label="Right">
              <ArrowRight size={46} />
            </button>
          </div>
        </div>

        <button className="restart-button" onClick={() => send("restart")}>
          <RefreshCw size={20} />
          Restart
        </button>
      </section>
    </main>
  );
}

function App() {
  const route = parseRoute();
  if (route.route === "controller" && route.roomId) return <ControllerScreen roomId={route.roomId} />;
  if (route.route === "game" && route.roomId) return <GameScreen roomId={route.roomId} mode={route.mode} />;
  if (route.route === "game") {
    window.location.replace(`/game/${randomRoomId()}?mode=duo`);
    return null;
  }
  return <HomeScreen />;
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
