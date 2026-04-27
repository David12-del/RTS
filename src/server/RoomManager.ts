import type { PublicRoom } from "../shared/types";
import { GameRoom } from "./GameRoom";
import { makeRoomCode } from "./id";

export class RoomManager {
  private rooms = new Map<string, GameRoom>();

  create(hostId: string, hostName: string) {
    const code = makeRoomCode(new Set(this.rooms.keys()));
    const room = new GameRoom(code, hostId, hostName);
    room.addPlayer(hostId, hostName);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string) {
    return this.rooms.get(code.toUpperCase());
  }

  list(): PublicRoom[] {
    return [...this.rooms.values()].map((room) => room.toPublic());
  }

  removeEmpty() {
    for (const [code, room] of this.rooms) {
      if (room.isEmpty) this.rooms.delete(code);
    }
  }

  all() {
    return [...this.rooms.values()];
  }
}
