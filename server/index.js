import express from "express";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { Server } from "socket.io";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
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
const runtimeConfig = loadRuntimeConfig();

function normalizeBaseUrl(url) {
  return url?.trim().replace(/\/+$/, "");
}


function parseDotEnvValue(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function readDotEnv(filePath) {
  if (!existsSync(filePath)) return {};

  return readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .reduce((values, line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return values;

      const separatorIndex = trimmed.indexOf("=");
      if (separatorIndex === -1) return values;

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1);
      values[key] = parseDotEnvValue(value);
      return values;
    }, {});
}

function readJsonConfig(filePath) {
  if (!existsSync(filePath)) return {};
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function loadRuntimeConfig() {
  const dotEnv = readDotEnv(path.join(rootDir, ".env"));
  const jsonConfig = readJsonConfig(path.join(rootDir, "config/app.config.json"));

  return {
    publicBaseUrl: normalizeBaseUrl(
      jsonConfig.publicBaseUrl || jsonConfig.baseUrl || dotEnv.PUBLIC_BASE_URL || process.env.PUBLIC_BASE_URL
    )
  };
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
  const configuredBaseUrl = runtimeConfig.publicBaseUrl;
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

server.listen(PORT, process.env.HOST || "127.0.0.1", () => {
  console.log(`Phone Tetris server listening on http://localhost:${PORT}`);
});
