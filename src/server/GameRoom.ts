import {
  BASE_INCOME_PER_MINUTE,
  BUILD_LINK_RANGE,
  BUILDINGS,
  GENERATOR_INCOME_PER_MINUTE,
  MAP_SIZE,
  PLAYER_DAMAGE,
  PLAYER_FIRE_RATE,
  PLAYER_RANGE,
  PLAYER_SPEED,
  PROJECTILE_RADIUS,
  PROJECTILE_SPEED,
  SNAPSHOT_RATE,
  STARTING_MONEY,
  TICK_RATE,
  UNITS
} from "../shared/balance";
import { clamp, distSq, distance, normalize } from "../shared/math";
import type {
  BaseState,
  BuildRequest,
  BuildingState,
  CrystalState,
  GameSnapshot,
  PlayerInput,
  PlayerState,
  ProjectileState,
  PublicRoom,
  SpectatorState,
  Team,
  TrainRequest,
  UnitCommandRequest,
  UnitState,
  UnitType,
  Vec2
} from "../shared/types";
import { makeId } from "./id";

const TEAM_SPAWNS: Record<Team, Vec2> = {
  blue: { x: 620, y: MAP_SIZE.height / 2 },
  red: { x: MAP_SIZE.width - 620, y: MAP_SIZE.height / 2 }
};

type Damageable = PlayerState | UnitState | BuildingState | BaseState;

export class GameRoom {
  readonly code: string;
  readonly hostId: string;
  private hostName: string;
  private tick = 0;
  private phase: "lobby" | "playing" = "lobby";
  private players = new Map<string, PlayerState>();
  private spectators = new Map<string, SpectatorState>();
  private inputs = new Map<string, PlayerInput>();
  private buildings = new Map<string, BuildingState>();
  private units = new Map<string, UnitState>();
  private projectiles = new Map<string, ProjectileState>();
  private crystals: CrystalState[] = makeResourceNodes();
  private bases: BaseState[] = [
    { team: "blue", pos: TEAM_SPAWNS.blue, hp: 1800 },
    { team: "red", pos: TEAM_SPAWNS.red, hp: 1800 }
  ];
  private baseCooldowns = new Map<Team, number>([
    ["blue", 0],
    ["red", 0]
  ]);

  constructor(code: string, hostId: string, hostName: string) {
    this.code = code;
    this.hostId = hostId;
    this.hostName = hostName;
  }

  get isEmpty() {
    return this.players.size === 0 && this.spectators.size === 0;
  }

  addPlayer(id: string, name: string) {
    if (this.phase === "playing") {
      const spectator = { id, name };
      this.spectators.set(id, spectator);
      return { role: "spectator" as const, state: spectator };
    }

    const blueCount = [...this.players.values()].filter((p) => p.team === "blue").length;
    const redCount = [...this.players.values()].filter((p) => p.team === "red").length;
    const team: Team = blueCount <= redCount ? "blue" : "red";
    const spawn = TEAM_SPAWNS[team];
    const player: PlayerState = {
      id,
      name,
      team,
      pos: { x: spawn.x, y: spawn.y + Math.random() * 120 - 60 },
      hp: 220,
      angle: 0,
      money: STARTING_MONEY,
      incomePerMinute: 0,
      lastInputSeq: 0
    };
    this.players.set(id, player);
    if (id === this.hostId) this.hostName = name;
    return { role: "player" as const, state: player };
  }

  removePlayer(id: string) {
    this.players.delete(id);
    this.spectators.delete(id);
    this.inputs.delete(id);
  }

  chooseTeam(id: string, team: Team) {
    if (this.phase !== "lobby") return false;
    const player = this.players.get(id);
    if (!player) return false;
    player.team = team;
    player.pos = { ...TEAM_SPAWNS[team] };
    return true;
  }

  start(id: string) {
    if (id !== this.hostId || this.phase !== "lobby" || this.players.size === 0) return false;
    this.phase = "playing";
    return true;
  }

  setInput(id: string, input: PlayerInput) {
    if (this.phase !== "playing" || !this.players.has(id)) return;
    this.inputs.set(id, input);
  }

  build(id: string, request: BuildRequest) {
    if (this.phase !== "playing") return false;
    const player = this.players.get(id);
    const spec = BUILDINGS[request.type];
    if (!player || !spec || player.money < spec.cost) return false;
    const pos = { x: clamp(request.pos.x, 60, MAP_SIZE.width - 60), y: clamp(request.pos.y, 60, MAP_SIZE.height - 60) };
    if (!this.canBuildAt(player, request.type, pos, spec.radius)) return false;

    if (request.type === "generator") {
      const node = this.crystals.find((c) => distance(c.pos, pos) < 115 && !c.claimedBy);
      if (!node) return false;
      node.claimedBy = id;
    }

    player.money -= spec.cost;
    const buildingId = makeId("building");
    this.buildings.set(buildingId, {
      id: buildingId,
      ownerId: id,
      team: player.team,
      type: request.type,
      pos,
      hp: spec.hp,
      radius: spec.radius,
      cooldown: 0
    });
    return true;
  }

  train(id: string, request: TrainRequest) {
    if (this.phase !== "playing") return false;
    const player = this.players.get(id);
    const spec = UNITS[request.type];
    const spawner = this.buildings.get(request.buildingId);
    if (!player || !spec || !spawner || player.money < spec.cost) return false;
    if (spawner.ownerId !== id || spawner.team !== player.team) return false;
    if (!canSpawnerTrain(spawner.type, request.type)) return false;
    if (distance(player.pos, spawner.pos) > 520) return false;

    player.money -= spec.cost;
    const unitId = makeId("unit");
    this.units.set(unitId, {
      id: unitId,
      ownerId: id,
      team: player.team,
      type: request.type,
      pos: { x: spawner.pos.x + Math.random() * 84 - 42, y: spawner.pos.y + Math.random() * 84 - 42 },
      hp: spec.hp,
      cooldown: 0,
      buffedUntil: 0
    });
    return true;
  }

  commandUnits(id: string, request: UnitCommandRequest) {
    if (this.phase !== "playing") return false;
    const player = this.players.get(id);
    if (!player) return false;
    for (const unitId of request.unitIds.slice(0, 60)) {
      const unit = this.units.get(unitId);
      if (unit?.ownerId === id) {
        unit.destination = {
          x: clamp(request.destination.x, 30, MAP_SIZE.width - 30),
          y: clamp(request.destination.y, 30, MAP_SIZE.height - 30)
        };
      }
    }
    return true;
  }

  update(dt: number) {
    this.tick += 1;
    if (this.phase !== "playing") return;
    this.updateEconomy(dt);
    this.updatePlayers(dt);
    this.updateBuildings(dt);
    this.updateBases(dt);
    this.updateUnits(dt);
    this.updateProjectiles(dt);
    this.cleanupDead();
  }

  shouldBroadcast() {
    return this.tick % Math.max(1, Math.floor(TICK_RATE / SNAPSHOT_RATE)) === 0;
  }

  snapshot(): GameSnapshot {
    return {
      serverTime: Date.now(),
      tick: this.tick,
      roomCode: this.code,
      phase: this.phase,
      hostId: this.hostId,
      spectators: [...this.spectators.values()],
      players: [...this.players.values()],
      buildings: [...this.buildings.values()],
      units: [...this.units.values()],
      crystals: this.crystals,
      projectiles: [...this.projectiles.values()],
      bases: this.bases
    };
  }

  toPublic(): PublicRoom {
    return {
      code: this.code,
      hostName: this.hostName,
      players: this.players.size,
      spectators: this.spectators.size,
      phase: this.phase
    };
  }

  private updateEconomy(dt: number) {
    for (const player of this.players.values()) {
      const generators = [...this.buildings.values()].filter((b) => b.ownerId === player.id && b.type === "generator").length;
      player.incomePerMinute = BASE_INCOME_PER_MINUTE + generators * GENERATOR_INCOME_PER_MINUTE;
      player.money += (player.incomePerMinute / 60) * dt;
    }
  }

  private updatePlayers(dt: number) {
    for (const player of this.players.values()) {
      const input = this.inputs.get(player.id);
      if (!input) continue;
      const dir = normalize({
        x: Number(input.keys.right) - Number(input.keys.left),
        y: Number(input.keys.down) - Number(input.keys.up)
      });
      player.pos.x = clamp(player.pos.x + dir.x * PLAYER_SPEED * dt, 20, MAP_SIZE.width - 20);
      player.pos.y = clamp(player.pos.y + dir.y * PLAYER_SPEED * dt, 20, MAP_SIZE.height - 20);
      player.angle = Math.atan2(input.aim.y - player.pos.y, input.aim.x - player.pos.x);
      player.lastInputSeq = input.seq;
      if (input.shooting && this.tick % Math.max(1, Math.round(TICK_RATE / PLAYER_FIRE_RATE)) === 0) {
        this.fireProjectile(player.team, player.pos, input.aim, PLAYER_RANGE, PLAYER_DAMAGE);
      }
    }
  }

  private updateBuildings(dt: number) {
    for (const building of this.buildings.values()) {
      building.cooldown = Math.max(0, building.cooldown - dt);
      const spec = BUILDINGS[building.type];
      if (spec.range <= 0 || building.cooldown > 0) continue;
      const target = this.findNearestEnemy(building.team, building.pos, spec.range);
      if (target) {
        if (building.type === "commandCenter") {
          this.electricStrike(building.team, building.pos, target, spec.damage);
          building.cooldown = 0.38;
        } else {
          this.fireProjectile(building.team, building.pos, this.predictTargetPoint(building.pos, target), spec.range, spec.damage);
          building.cooldown = 1 / spec.fireRate;
        }
      }
    }
  }

  private updateBases(dt: number) {
    for (const base of this.bases) {
      const cooldown = Math.max(0, (this.baseCooldowns.get(base.team) ?? 0) - dt);
      this.baseCooldowns.set(base.team, cooldown);
      if (cooldown > 0) continue;
      const target = this.findNearestEnemy(base.team, base.pos, 760);
      if (!target) continue;
      this.electricStrike(base.team, base.pos, target, 22);
      this.baseCooldowns.set(base.team, 0.46);
    }
  }

  private updateUnits(dt: number) {
    for (const unit of this.units.values()) {
      const spec = UNITS[unit.type];
      if (unit.destination) {
        const d = distance(unit.pos, unit.destination);
        if (d < 18) {
          unit.destination = undefined;
        } else {
          const dir = normalize({ x: unit.destination.x - unit.pos.x, y: unit.destination.y - unit.pos.y });
          const boost = unit.buffedUntil > Date.now() ? 1.15 : 1;
          unit.pos.x = clamp(unit.pos.x + dir.x * spec.speed * boost * dt, 20, MAP_SIZE.width - 20);
          unit.pos.y = clamp(unit.pos.y + dir.y * spec.speed * boost * dt, 20, MAP_SIZE.height - 20);
        }
      }

      if (unit.type === "commander") {
        for (const ally of this.units.values()) {
          if (ally.team === unit.team && distance(ally.pos, unit.pos) < 250) ally.buffedUntil = Date.now() + 1200;
        }
      }

      unit.cooldown = Math.max(0, unit.cooldown - dt);
      const target = this.findNearestEnemy(unit.team, unit.pos, spec.range);
      if (target && unit.cooldown <= 0) {
        this.fireProjectile(unit.team, unit.pos, this.predictTargetPoint(unit.pos, target), spec.range, spec.damage * (unit.buffedUntil > Date.now() ? 1.2 : 1));
        unit.cooldown = 1 / spec.fireRate;
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (const [id, projectile] of this.projectiles) {
      projectile.pos.x += projectile.vel.x * dt;
      projectile.pos.y += projectile.vel.y * dt;
      projectile.ttl -= dt;
      const hit = this.findProjectileHit(projectile.team, projectile.pos);
      if (hit) {
        hit.hp -= projectile.damage;
        this.projectiles.delete(id);
        continue;
      }
      if (projectile.ttl <= 0) this.projectiles.delete(id);
    }
  }

  private cleanupDead() {
    for (const [id, unit] of this.units) if (unit.hp <= 0) this.units.delete(id);
    for (const [id, building] of this.buildings) if (building.hp <= 0) this.buildings.delete(id);
    for (const player of this.players.values()) {
      if (player.hp > 0) continue;
      const spawn = TEAM_SPAWNS[player.team];
      player.pos = { ...spawn };
      player.hp = 220;
    }
  }

  private canBuildAt(player: PlayerState, type: BuildRequest["type"], pos: Vec2, radius: number) {
    if (this.isBlocked(pos, radius)) return false;
    const baseAnchor = this.bases.some((base) => base.team === player.team && distance(base.pos, pos) <= BUILD_LINK_RANGE + 110);
    const buildingAnchor = [...this.buildings.values()].some((b) => b.ownerId === player.id && distance(b.pos, pos) <= BUILD_LINK_RANGE);
    if (type !== "generator") return baseAnchor || buildingAnchor;

    const resource = this.crystals.some((node) => !node.claimedBy && distance(node.pos, pos) < 115);
    const unitAnchor = [...this.units.values()].some((u) => u.ownerId === player.id && distance(u.pos, pos) <= BUILD_LINK_RANGE);
    const playerAnchor = distance(player.pos, pos) <= BUILD_LINK_RANGE;
    return resource && (baseAnchor || buildingAnchor || unitAnchor || playerAnchor);
  }

  private fireProjectile(team: Team, from: Vec2, toward: Vec2, range: number, damage: number) {
    const dir = normalize({ x: toward.x - from.x, y: toward.y - from.y });
    if (dir.x === 0 && dir.y === 0) return;
    const projectileId = makeId("shot");
    this.projectiles.set(projectileId, {
      id: projectileId,
      team,
      kind: "bullet",
      pos: { x: from.x + dir.x * 28, y: from.y + dir.y * 28 },
      vel: { x: dir.x * PROJECTILE_SPEED, y: dir.y * PROJECTILE_SPEED },
      damage,
      ttl: range / PROJECTILE_SPEED
    });
  }

  private electricStrike(team: Team, from: Vec2, target: Damageable, damage: number) {
    target.hp -= damage;
    const projectileId = makeId("zap");
    this.projectiles.set(projectileId, {
      id: projectileId,
      team,
      kind: "electric",
      pos: { ...target.pos },
      vel: { x: 0, y: 0 },
      damage,
      ttl: 0.22,
      from: { ...from },
      to: { ...target.pos }
    });
  }

  private predictTargetPoint(from: Vec2, target: Damageable) {
    const vel = this.targetVelocity(target);
    const travel = distance(from, target.pos) / PROJECTILE_SPEED;
    return {
      x: target.pos.x + vel.x * travel * 0.78,
      y: target.pos.y + vel.y * travel * 0.78
    };
  }

  private targetVelocity(target: Damageable): Vec2 {
    if ("name" in target) {
      const input = this.inputs.get(target.id);
      if (!input) return { x: 0, y: 0 };
      const dir = normalize({
        x: Number(input.keys.right) - Number(input.keys.left),
        y: Number(input.keys.down) - Number(input.keys.up)
      });
      return { x: dir.x * PLAYER_SPEED, y: dir.y * PLAYER_SPEED };
    }
    if ("destination" in target && target.destination) {
      const spec = UNITS[target.type];
      const dir = normalize({ x: target.destination.x - target.pos.x, y: target.destination.y - target.pos.y });
      return { x: dir.x * spec.speed, y: dir.y * spec.speed };
    }
    return { x: 0, y: 0 };
  }

  private findProjectileHit(team: Team, pos: Vec2) {
    return this.enemyCandidates(team).find((entity) => distance(entity.pos, pos) < PROJECTILE_RADIUS + entityRadius(entity));
  }

  private findNearestEnemy(team: Team, pos: Vec2, maxRange = Infinity) {
    const max = maxRange * maxRange;
    return this.enemyCandidates(team)
      .filter((entity) => distSq(entity.pos, pos) <= max)
      .sort((a, b) => distSq(a.pos, pos) - distSq(b.pos, pos))[0];
  }

  private enemyCandidates(team: Team): Damageable[] {
    return [
      ...[...this.players.values()].filter((p) => p.team !== team),
      ...[...this.units.values()].filter((u) => u.team !== team),
      ...[...this.buildings.values()].filter((b) => b.team !== team),
      ...this.bases.filter((b) => b.team !== team)
    ];
  }

  private isBlocked(pos: Vec2, radius: number) {
    const entities = [...this.buildings.values(), ...this.units.values(), ...this.players.values(), ...this.bases];
    return entities.some((entity) => distance(entity.pos, pos) < radius + entityRadius(entity));
  }
}

function canSpawnerTrain(buildingType: BuildRequest["type"], unitType: UnitType) {
  if (unitType === "commander") return buildingType === "commandCenter";
  return buildingType === "barracks";
}

function entityRadius(entity: Damageable) {
  if ("radius" in entity) return entity.radius;
  if ("name" in entity) return 18;
  if ("type" in entity) return entity.type === "heavySoldier" ? 18 : entity.type === "commander" ? 17 : 12;
  return 95;
}

function makeResourceNodes() {
  const nodes: CrystalState[] = [];
  let seed = 42069;
  const baseY = MAP_SIZE.height / 2;
  for (let i = 0; i < 42; i++) {
    seed = nextSeed(seed);
    const x = 600 + (seed % (MAP_SIZE.width - 1200));
    seed = nextSeed(seed);
    const y = 500 + (seed % (MAP_SIZE.height - 1000));
    const farFromBases = !(x < 1200 && Math.abs(y - baseY) < 620) && !(x > MAP_SIZE.width - 1200 && Math.abs(y - baseY) < 620);
    const farFromOther = nodes.every((node) => distance(node.pos, { x, y }) > 520);
    if (farFromBases && farFromOther) nodes.push({ id: `node_${nodes.length + 1}`, pos: { x, y } });
  }
  return nodes;
}

function nextSeed(seed: number) {
  return (seed * 1664525 + 1013904223) >>> 0;
}
