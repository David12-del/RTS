export type Team = "blue" | "red";
export type RoomPhase = "lobby" | "playing";
export type ClientRole = "player" | "spectator";
export type BuildType = "generator" | "wall" | "turret" | "barracks" | "commandCenter";
export type UnitType = "scout" | "soldier" | "heavySoldier" | "commander";

export interface Vec2 {
  x: number;
  y: number;
}

export interface PlayerState {
  id: string;
  name: string;
  team: Team;
  pos: Vec2;
  hp: number;
  angle: number;
  money: number;
  incomePerMinute: number;
  lastInputSeq: number;
}

export interface BuildingState {
  id: string;
  ownerId: string;
  team: Team;
  type: BuildType;
  pos: Vec2;
  hp: number;
  radius: number;
  cooldown: number;
}

export interface UnitState {
  id: string;
  ownerId: string;
  team: Team;
  type: UnitType;
  pos: Vec2;
  destination?: Vec2;
  cooldown: number;
  hp: number;
  targetId?: string;
  buffedUntil: number;
}

export interface CrystalState {
  id: string;
  pos: Vec2;
  claimedBy?: string;
}

export interface ProjectileState {
  id: string;
  team: Team;
  kind: "bullet" | "electric";
  pos: Vec2;
  vel: Vec2;
  damage: number;
  ttl: number;
  from?: Vec2;
  to?: Vec2;
}

export interface BaseState {
  team: Team;
  pos: Vec2;
  hp: number;
}

export interface PublicRoom {
  code: string;
  hostName: string;
  players: number;
  spectators: number;
  phase: RoomPhase;
}

export interface SpectatorState {
  id: string;
  name: string;
}

export interface GameSnapshot {
  serverTime: number;
  tick: number;
  roomCode: string;
  phase: RoomPhase;
  hostId: string;
  spectators: SpectatorState[];
  players: PlayerState[];
  buildings: BuildingState[];
  units: UnitState[];
  crystals: CrystalState[];
  projectiles: ProjectileState[];
  bases: BaseState[];
}

export interface PlayerInput {
  seq: number;
  keys: {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
  };
  aim: Vec2;
  shooting: boolean;
}

export interface BuildRequest {
  type: BuildType;
  pos: Vec2;
}

export interface TrainRequest {
  type: UnitType;
  buildingId: string;
}

export interface UnitCommandRequest {
  unitIds: string[];
  destination: Vec2;
}
