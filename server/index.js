import express from "express";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { Server } from "socket.io";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: {
    origin: true,
    methods: ["GET", "POST"]
  }
});

const PORT = Number(process.env.PORT ?? 3001);
const rooms = new Map();

function normalizeBaseUrl(url) {
  return url?.trim().replace(/\/+$/, "");
}

function getRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      screens: new Set(),
      controllers: new Map()
    });
  }
  return rooms.get(roomId);
}

function serializeRoom(room) {
  return {
    screens: room.screens.size,
    controllers: [...room.controllers.values()].map(({ playerId, name }) => ({
      playerId,
      name
    }))
  };
}

function emitRoomState(roomId) {
  const room = getRoom(roomId);
  io.to(roomId).emit("room:state", serializeRoom(room));
}

function assignPlayer(room) {
  const taken = new Set([...room.controllers.values()].map((controller) => controller.playerId));
  if (!taken.has(1)) return 1;
  if (!taken.has(2)) return 2;
  return null;
}

function findLanAddress() {
  for (const iface of Object.values(networkInterfaces())) {
    for (const details of iface ?? []) {
      if (details.family === "IPv4" && !details.internal) {
        return details.address;
      }
    }
  }
  return "localhost";
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/network", (req, res) => {
  const host = req.headers.host?.split(":")[0] || findLanAddress();
  const protocol = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const configuredBaseUrl = normalizeBaseUrl(process.env.PUBLIC_BASE_URL);
  const lanAddress = findLanAddress();
  const requestPort = req.headers.host?.split(":")[1] || String(PORT);

  res.json({
    host,
    lanAddress,
    port: PORT,
    protocol,
    configuredBaseUrl,
    lanBaseUrl: `${protocol}://${lanAddress}:${requestPort}`
  });
});

const distPath = path.resolve(__dirname, "../dist");
app.use(express.static(distPath));
app.get(/^\/(?!api|socket\.io).*/, (_req, res) => {
  res.sendFile(path.join(distPath, "index.html"), (error) => {
    if (error) {
      res.status(404).send("Build the client with npm run build, or use npm run dev for development.");
    }
  });
});

io.on("connection", (socket) => {
  socket.on("screen:join", ({ roomId }) => {
    const room = getRoom(roomId);
    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.role = "screen";
    room.screens.add(socket.id);
    emitRoomState(roomId);
  });

  socket.on("controller:join", ({ roomId, name }) => {
    const room = getRoom(roomId);
    const playerId = assignPlayer(room);

    if (!playerId) {
      socket.emit("controller:full");
      return;
    }

    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.role = "controller";
    socket.data.playerId = playerId;
    room.controllers.set(socket.id, {
      playerId,
      name: name || `Player ${playerId}`
    });

    socket.emit("controller:assigned", { playerId });
    emitRoomState(roomId);
  });

  socket.on("controller:input", ({ roomId, playerId, action }) => {
    io.to(roomId).emit("controller:input", { playerId, action });
  });

  socket.on("disconnect", () => {
    const { roomId, role } = socket.data;
    if (!roomId || !rooms.has(roomId)) return;

    const room = rooms.get(roomId);
    if (role === "screen") room.screens.delete(socket.id);
    if (role === "controller") room.controllers.delete(socket.id);

    emitRoomState(roomId);
    if (room.screens.size === 0 && room.controllers.size === 0) {
      rooms.delete(roomId);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Phone Tetris server listening on http://localhost:${PORT}`);
});
