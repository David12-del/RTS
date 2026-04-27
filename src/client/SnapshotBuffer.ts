import { HIGH_PING_THRESHOLD } from "../shared/balance";
import { lerpVec } from "../shared/math";
import type { GameSnapshot } from "../shared/types";

export class SnapshotBuffer {
  private snapshots: GameSnapshot[] = [];
  ping = 0;

  push(snapshot: GameSnapshot) {
    this.snapshots.push(snapshot);
    if (this.snapshots.length > 32) this.snapshots.shift();
  }

  current() {
    if (this.snapshots.length <= 1) return this.snapshots.at(-1);
    const delay = this.ping > HIGH_PING_THRESHOLD ? 360 : 110;
    const renderTime = Date.now() - delay;
    let older = this.snapshots[0];
    let newer = this.snapshots.at(-1)!;

    for (let i = 0; i < this.snapshots.length - 1; i++) {
      if (this.snapshots[i].serverTime <= renderTime && this.snapshots[i + 1].serverTime >= renderTime) {
        older = this.snapshots[i];
        newer = this.snapshots[i + 1];
        break;
      }
    }

    const span = Math.max(1, newer.serverTime - older.serverTime);
    const t = Math.max(0, Math.min(1, (renderTime - older.serverTime) / span));
    return interpolateSnapshots(older, newer, t);
  }
}

function interpolateSnapshots(a: GameSnapshot, b: GameSnapshot, t: number): GameSnapshot {
  const players = b.players.map((next) => {
    const prev = a.players.find((p) => p.id === next.id);
    return prev ? { ...next, pos: lerpVec(prev.pos, next.pos, t) } : next;
  });
  const units = b.units.map((next) => {
    const prev = a.units.find((u) => u.id === next.id);
    return prev ? { ...next, pos: lerpVec(prev.pos, next.pos, t) } : next;
  });
  const projectiles = b.projectiles.map((next) => {
    const prev = a.projectiles.find((p) => p.id === next.id);
    return prev ? { ...next, pos: lerpVec(prev.pos, next.pos, t) } : next;
  });
  return { ...b, players, units, projectiles };
}
