import { io, Socket } from "socket.io-client";
import type { BuildRequest, ClientRole, GameSnapshot, PublicRoom, Team, TrainRequest, UnitCommandRequest } from "../shared/types";

export class NetworkClient extends EventTarget {
  readonly socket: Socket;
  playerId = "";
  role: ClientRole = "spectator";
  isHost = false;
  ping = 0;
  private lastPingAt = performance.now();

  constructor() {
    super();
    this.socket = io({ transports: ["websocket", "polling"] });
    this.socket.on("rooms", (rooms: PublicRoom[]) => this.emit("rooms", rooms));
    this.socket.on("snapshot", (snapshot: GameSnapshot) => this.emit("snapshot", snapshot));
    setInterval(() => this.measurePing(), 1000);
  }

  createRoom(name: string) {
    this.socket.emit("room:create", name, (response: JoinResponse) => this.handleJoin(response));
  }

  joinRoom(code: string, name: string) {
    this.socket.emit("room:join", { code, name }, (response: JoinResponse) => this.handleJoin(response));
  }

  chooseTeam(team: Team) {
    this.socket.emit("room:team", team);
  }

  startRoom() {
    this.socket.emit("room:start");
  }

  sendInput(input: unknown) {
    if (this.role === "player") this.socket.emit("player:input", input);
  }

  build(request: BuildRequest) {
    if (this.role === "player") this.socket.emit("build", request);
  }

  train(request: TrainRequest) {
    if (this.role === "player") this.socket.emit("train", request);
  }

  commandUnits(request: UnitCommandRequest) {
    if (this.role === "player") this.socket.emit("unit:command", request);
  }

  onData<T>(type: string, listener: (payload: T) => void) {
    this.addEventListener(type, ((event: CustomEvent<T>) => listener(event.detail)) as EventListener);
  }

  private handleJoin(response: JoinResponse) {
    if (!response.ok) {
      alert(response.error ?? "Не удалось войти");
      return;
    }
    this.playerId = response.playerId;
    this.role = response.role;
    this.isHost = response.isHost;
    this.emit("joined", response);
  }

  private measurePing() {
    this.lastPingAt = performance.now();
    this.socket.timeout(900).emit("ping:client", this.lastPingAt, () => {
      this.ping = Math.round(performance.now() - this.lastPingAt);
      this.emit("ping", this.ping);
    });
  }

  private emit<T>(type: string, detail: T) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}

export interface JoinResponse {
  ok: boolean;
  room: PublicRoom;
  playerId: string;
  role: ClientRole;
  isHost: boolean;
  error?: string;
}
