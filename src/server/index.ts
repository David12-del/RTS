import express from "express";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { TICK_RATE } from "../shared/balance";
import type { BuildRequest, PlayerInput, Team, TrainRequest, UnitCommandRequest } from "../shared/types";
import { RoomManager } from "./RoomManager";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
  pingInterval: 2000,
  pingTimeout: 8000,
  transports: ["websocket", "polling"]
});
const rooms = new RoomManager();
const socketsToRooms = new Map<string, string>();

app.use(express.json());
app.get("/api/rooms", (_req, res) => res.json(rooms.list()));

const clientDist = path.resolve(__dirname, "../../dist/client");
app.use(express.static(clientDist));
app.get("*", (_req, res) => res.sendFile(path.join(clientDist, "index.html")));

io.on("connection", (socket) => {
  socket.emit("rooms", rooms.list());

  socket.on("room:create", (name: string, ack) => {
    const room = rooms.create(socket.id, cleanName(name));
    socketsToRooms.set(socket.id, room.code);
    socket.join(room.code);
    ack?.({ ok: true, room: room.toPublic(), playerId: socket.id, role: "player", isHost: true });
    io.to(room.code).emit("snapshot", room.snapshot());
    broadcastRooms();
  });

  socket.on("room:join", (payload: { code: string; name: string }, ack) => {
    const room = rooms.get(payload.code);
    if (!room) {
      ack?.({ ok: false, error: "Комната не найдена" });
      return;
    }
    const joined = room.addPlayer(socket.id, cleanName(payload.name));
    socketsToRooms.set(socket.id, room.code);
    socket.join(room.code);
    ack?.({ ok: true, room: room.toPublic(), playerId: socket.id, role: joined.role, isHost: socket.id === room.hostId });
    io.to(room.code).emit("snapshot", room.snapshot());
    broadcastRooms();
  });

  socket.on("player:input", (input: PlayerInput) => currentRoom(socket.id)?.setInput(socket.id, input));
  socket.on("build", (request: BuildRequest) => currentRoom(socket.id)?.build(socket.id, request));
  socket.on("train", (request: TrainRequest) => currentRoom(socket.id)?.train(socket.id, request));
  socket.on("unit:command", (request: UnitCommandRequest) => currentRoom(socket.id)?.commandUnits(socket.id, request));
  socket.on("room:team", (team: Team) => {
    const room = currentRoom(socket.id);
    if (room?.chooseTeam(socket.id, team)) io.to(room.code).emit("snapshot", room.snapshot());
  });
  socket.on("room:start", () => {
    const room = currentRoom(socket.id);
    if (room?.start(socket.id)) {
      io.to(room.code).emit("snapshot", room.snapshot());
      broadcastRooms();
    }
  });
  socket.on("ping:client", (_sentAt: number, ack) => ack?.());

  socket.on("disconnect", () => {
    const room = currentRoom(socket.id);
    room?.removePlayer(socket.id);
    socketsToRooms.delete(socket.id);
    rooms.removeEmpty();
    broadcastRooms();
  });
});

setInterval(() => {
  const dt = 1 / TICK_RATE;
  for (const room of rooms.all()) {
    room.update(dt);
    if (room.shouldBroadcast()) io.to(room.code).emit("snapshot", room.snapshot());
  }
}, 1000 / TICK_RATE);

function currentRoom(socketId: string) {
  const code = socketsToRooms.get(socketId);
  return code ? rooms.get(code) : undefined;
}

function broadcastRooms() {
  io.emit("rooms", rooms.list());
}

function cleanName(name?: string) {
  return (name || "Player").replace(/[^\wа-яА-Я -]/g, "").slice(0, 18) || "Player";
}

const port = Number(process.env.PORT ?? 3000);
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`RTS server listening on http://localhost:${port}`);
});
