import { BUILDINGS, MAP_SIZE } from "../shared/balance";
import { distance } from "../shared/math";
import type { BuildType, BuildingState, GameSnapshot, ProjectileState, UnitState, Vec2 } from "../shared/types";

interface Tree {
  pos: Vec2;
  size: number;
  tone: number;
}

interface Grass {
  pos: Vec2;
  angle: number;
  length: number;
}

interface BuildPreview {
  type: BuildType;
  pos: Vec2;
  valid: boolean;
}

interface Burst {
  pos: Vec2;
  age: number;
  life: number;
  color: string;
  radius: number;
}

const BLUE = "#5aa7ff";
const RED = "#ff7373";
const GOLD = "#ffd66b";
const INK = "rgba(48, 61, 41, 0.28)";

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private camera: Vec2 = { x: MAP_SIZE.width / 2, y: MAP_SIZE.height / 2 };
  private trees = makeTrees();
  private grass = makeGrass();
  private lastProjectiles = new Set<string>();
  private bursts: Burst[] = [];
  selectedUnitIds = new Set<string>();
  selectionBox?: { start: Vec2; end: Vec2 };
  buildPreview?: BuildPreview;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly getPlayerId: () => string) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported");
    this.ctx = ctx;
    window.addEventListener("resize", () => this.resize());
    this.resize();
  }

  resize() {
    const scale = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(this.canvas.clientWidth * scale);
    this.canvas.height = Math.floor(this.canvas.clientHeight * scale);
    this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  screenToWorld(point: Vec2): Vec2 {
    return { x: point.x + this.camera.x, y: point.y + this.camera.y };
  }

  cameraView() {
    return { x: this.camera.x, y: this.camera.y, w: this.canvas.clientWidth, h: this.canvas.clientHeight };
  }

  unitAt(point: Vec2, snapshot?: GameSnapshot) {
    return snapshot?.units.find((unit) => distance(unit.pos, point) <= unitRadius(unit) + 10);
  }

  buildingAt(point: Vec2, snapshot?: GameSnapshot): BuildingState | undefined {
    return snapshot?.buildings.find((building) => distance(building.pos, point) <= building.radius + 12);
  }

  draw(snapshot?: GameSnapshot) {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const player = snapshot?.players.find((p) => p.id === this.getPlayerId());
    if (player) {
      const tx = player.pos.x - width / 2;
      const ty = player.pos.y - height / 2;
      this.camera.x += (tx - this.camera.x) * 0.22;
      this.camera.y += (ty - this.camera.y) * 0.22;
    }
    this.camera.x = Math.max(0, Math.min(Math.max(0, MAP_SIZE.width - width), this.camera.x));
    this.camera.y = Math.max(0, Math.min(Math.max(0, MAP_SIZE.height - height), this.camera.y));

    this.ctx.clearRect(0, 0, width, height);
    this.ctx.save();
    this.ctx.translate(-this.camera.x, -this.camera.y);
    this.drawGround();
    if (snapshot) this.drawSnapshot(snapshot);
    if (this.buildPreview) this.drawBuildPreview(this.buildPreview);
    this.updateBursts();
    this.drawBursts();
    this.ctx.restore();
    this.drawSelectionBox();
  }

  private visible(pos: Vec2, pad = 150) {
    return pos.x >= this.camera.x - pad && pos.y >= this.camera.y - pad && pos.x <= this.camera.x + this.canvas.clientWidth + pad && pos.y <= this.camera.y + this.canvas.clientHeight + pad;
  }

  private drawGround() {
    const { x, y, w, h } = this.cameraView();
    this.ctx.fillStyle = "#cce8a8";
    this.ctx.fillRect(x, y, w, h);

    this.ctx.strokeStyle = "rgba(82, 133, 71, 0.12)";
    this.ctx.lineWidth = 1;
    const grid = 120;
    const gx = Math.floor(x / grid) * grid;
    const gy = Math.floor(y / grid) * grid;
    for (let px = gx; px <= x + w + grid; px += grid) {
      this.ctx.beginPath();
      this.ctx.moveTo(px, y);
      this.ctx.lineTo(px, y + h);
      this.ctx.stroke();
    }
    for (let py = gy; py <= y + h + grid; py += grid) {
      this.ctx.beginPath();
      this.ctx.moveTo(x, py);
      this.ctx.lineTo(x + w, py);
      this.ctx.stroke();
    }

    this.ctx.strokeStyle = "rgba(82, 150, 60, 0.18)";
    for (const blade of this.grass) {
      if (!this.visible(blade.pos, 20)) continue;
      this.ctx.beginPath();
      this.ctx.moveTo(blade.pos.x, blade.pos.y);
      this.ctx.lineTo(blade.pos.x + Math.cos(blade.angle) * blade.length, blade.pos.y + Math.sin(blade.angle) * blade.length);
      this.ctx.stroke();
    }
  }

  private drawSnapshot(snapshot: GameSnapshot) {
    this.trackProjectileBursts(snapshot.projectiles);
    for (const node of snapshot.crystals) {
      if (!this.visible(node.pos)) continue;
      this.softShadow(node.pos, 32, 0.12);
      this.blob(node.pos, 31, node.claimedBy ? "#9fb5a0" : "#78d489", "#eaffdf");
    }
    for (const tree of this.trees) if (this.visible(tree.pos, 90)) this.drawTree(tree);
    for (const base of snapshot.bases) {
      if (!this.visible(base.pos, 260)) continue;
      this.drawBase(base.pos, base.team === "blue" ? BLUE : RED);
      this.health(base.pos, 150, base.hp / 1800, -94);
    }
    for (const building of snapshot.buildings) if (this.visible(building.pos, 230)) this.drawBuilding(building);
    for (const unit of snapshot.units) if (this.visible(unit.pos)) this.drawUnit(unit);
    for (const player of snapshot.players) if (this.visible(player.pos)) this.drawPlayer(player);
    for (const projectile of snapshot.projectiles) if (this.visible(projectile.pos, 220) || projectile.kind === "electric") this.drawProjectile(projectile);
  }

  private drawBuildPreview(preview: BuildPreview) {
    const spec = BUILDINGS[preview.type];
    this.ctx.save();
    this.ctx.globalAlpha = 0.68;
    this.drawBuilding({
      id: "preview",
      ownerId: this.getPlayerId(),
      team: "blue",
      type: preview.type,
      pos: preview.pos,
      hp: spec.hp,
      radius: spec.radius,
      cooldown: 0
    });
    this.ctx.restore();
    this.ctx.strokeStyle = preview.valid ? "rgba(68, 190, 104, 0.95)" : "rgba(255, 95, 88, 0.95)";
    this.ctx.lineWidth = 4;
    this.roundRect(preview.pos.x - spec.radius - 8, preview.pos.y - spec.radius - 8, (spec.radius + 8) * 2, (spec.radius + 8) * 2, 14, false, true);
  }

  private drawSelectionBox() {
    if (!this.selectionBox) return;
    const { start, end } = this.selectionBox;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(start.x - end.x);
    const h = Math.abs(start.y - end.y);
    this.ctx.fillStyle = "rgba(255, 214, 107, 0.16)";
    this.ctx.strokeStyle = "rgba(255, 214, 107, 0.95)";
    this.roundRect(x, y, w, h, 8, true, true);
  }

  private drawUnit(unit: UnitState) {
    const selected = this.selectedUnitIds.has(unit.id);
    const radius = unitRadius(unit);
    const fill = unit.team === "blue" ? "#b8dcff" : "#ffc4bd";
    const stroke = unit.team === "blue" ? BLUE : RED;
    this.softShadow(unit.pos, radius + 7, 0.18);
    if (selected) this.glow(unit.pos, radius + 14, "rgba(255,214,107,0.42)");
    this.circle(unit.pos, radius, fill);
    this.ctx.strokeStyle = selected ? GOLD : stroke;
    this.ctx.lineWidth = 4;
    this.circle(unit.pos, radius + 2, "transparent", true);
    this.ctx.fillStyle = stroke;
    if (unit.type === "scout") this.roundRect(unit.pos.x - 4, unit.pos.y - radius - 4, 8, 10, 4, true, false);
    if (unit.type === "heavySoldier") this.roundRect(unit.pos.x - 11, unit.pos.y - 4, 22, 8, 4, true, false);
    if (unit.type === "commander") this.star(unit.pos, radius + 1, "#fff0a6");
    if (unit.destination && selected) {
      this.ctx.strokeStyle = "rgba(255,214,107,0.52)";
      this.ctx.lineWidth = 3;
      this.line(unit.pos, unit.destination);
      this.glow(unit.destination, 15, "rgba(255,214,107,0.28)");
    }
  }

  private drawPlayer(player: { id: string; name: string; team: "blue" | "red"; pos: Vec2 }) {
    const mine = player.id === this.getPlayerId();
    const stroke = player.team === "blue" ? BLUE : RED;
    this.softShadow(player.pos, 24, 0.18);
    if (mine) this.glow(player.pos, 34, "rgba(255,214,107,0.4)");
    this.circle(player.pos, 17, player.team === "blue" ? "#e1f2ff" : "#ffe0dc");
    this.ctx.strokeStyle = mine ? GOLD : stroke;
    this.ctx.lineWidth = 4;
    this.circle(player.pos, 21, "transparent", true);
    this.ctx.fillStyle = "rgba(48,61,41,0.72)";
    this.ctx.font = "600 12px Segoe UI, Arial";
    this.ctx.fillText(player.name, player.pos.x - 22, player.pos.y - 30);
  }

  private drawProjectile(projectile: ProjectileState) {
    if (projectile.kind === "electric" && projectile.from && projectile.to) {
      this.ctx.strokeStyle = projectile.team === "blue" ? "rgba(96,190,255,0.85)" : "rgba(255,128,128,0.85)";
      this.ctx.lineWidth = 5;
      this.line(projectile.from, projectile.to);
      this.ctx.strokeStyle = "rgba(255,255,255,0.92)";
      this.ctx.lineWidth = 2;
      this.line(projectile.from, projectile.to);
      this.glow(projectile.to, 30, "rgba(145,220,255,0.42)");
      return;
    }
    this.glow(projectile.pos, 14, projectile.team === "blue" ? "rgba(90,167,255,0.35)" : "rgba(255,115,115,0.35)");
    this.circle(projectile.pos, 5, projectile.team === "blue" ? "#5aa7ff" : "#ff7373");
  }

  private drawBuilding(building: BuildingState) {
    const color = building.team === "blue" ? BLUE : RED;
    const body = building.team === "blue" ? "#70b7ff" : "#ff8888";
    this.softShadow(building.pos, building.radius + 18, 0.18);
    this.ctx.strokeStyle = INK;
    this.ctx.lineWidth = 3;
    this.ctx.fillStyle = body;
    const x = building.pos.x;
    const y = building.pos.y;

    if (building.type === "wall") {
      this.ctx.fillStyle = "#bac7aa";
      this.roundRect(x - 42, y - 20, 84, 40, 12, true, true);
      this.ctx.fillStyle = "#d8e2ca";
      this.roundRect(x - 30, y - 12, 24, 12, 5, true, false);
      this.roundRect(x + 8, y + 1, 24, 12, 5, true, false);
    } else if (building.type === "turret") {
      this.ctx.fillStyle = "#9caab0";
      this.circle(building.pos, 35, "#9caab0");
      this.ctx.strokeStyle = INK;
      this.ctx.lineWidth = 3;
      this.circle(building.pos, 35, "transparent", true);
      this.ctx.fillStyle = color;
      this.roundRect(x - 9, y - 56, 18, 62, 8, true, false);
      this.ctx.fillStyle = "#526169";
      this.roundRect(x - 5, y - 76, 10, 26, 5, true, false);
    } else if (building.type === "generator") {
      this.ctx.fillStyle = "#86b995";
      this.roundRect(x - 40, y - 32, 80, 64, 16, true, true);
      this.glow(building.pos, 28, "rgba(122,226,112,0.25)");
      this.circle(building.pos, 20, "#82dc76");
      this.ctx.strokeStyle = "#f5ffe7";
      this.ctx.lineWidth = 4;
      this.ctx.beginPath();
      this.ctx.moveTo(x - 9, y - 5);
      this.ctx.lineTo(x + 2, y - 5);
      this.ctx.lineTo(x - 4, y + 13);
      this.ctx.lineTo(x + 13, y - 9);
      this.ctx.stroke();
    } else if (building.type === "barracks") {
      this.roundRect(x - 48, y - 36, 96, 72, 14, true, true);
      this.ctx.fillStyle = "rgba(255,255,255,0.28)";
      this.roundRect(x - 35, y - 24, 70, 12, 6, true, false);
      this.roundRect(x - 35, y + 2, 70, 12, 6, true, false);
      this.ctx.fillStyle = "#40513b";
      this.roundRect(x - 14, y + 12, 28, 24, 8, true, false);
    } else {
      this.roundRect(x - 58, y - 48, 116, 96, 18, true, true);
      this.ctx.fillStyle = "rgba(255,255,255,0.26)";
      this.roundRect(x - 34, y - 24, 68, 48, 14, true, false);
      this.ctx.strokeStyle = "#fff2a6";
      this.ctx.lineWidth = 5;
      this.line({ x, y: y - 48 }, { x, y: y - 82 });
      this.line({ x: x - 16, y: y - 70 }, { x: x + 16, y: y - 70 });
    }
    this.health(building.pos, building.radius + 36, building.hp / BUILDINGS[building.type].hp, -building.radius - 18);
  }

  private drawBase(pos: Vec2, color: string) {
    this.softShadow(pos, 120, 0.2);
    this.ctx.fillStyle = color;
    this.roundRect(pos.x - 90, pos.y - 68, 180, 136, 22, true, true);
    this.ctx.fillStyle = "rgba(255,255,255,0.28)";
    this.roundRect(pos.x - 58, pos.y - 34, 116, 64, 16, true, false);
    this.ctx.fillStyle = "#40513b";
    this.roundRect(pos.x - 16, pos.y + 18, 32, 50, 10, true, false);
    this.ctx.fillStyle = "#ffe082";
    this.roundRect(pos.x - 12, pos.y - 94, 24, 30, 8, true, false);
  }

  private drawTree(tree: Tree) {
    const palette = tree.tone % 3 === 0 ? ["#66b957", "#51a449", "#3f8b3f"] : tree.tone % 3 === 1 ? ["#74c763", "#5dad50", "#438f42"] : ["#5ead59", "#4c9d48", "#377c38"];
    this.softShadow({ x: tree.pos.x, y: tree.pos.y + tree.size * 0.35 }, tree.size * 0.8, 0.12);
    this.ctx.fillStyle = "#9a7049";
    this.roundRect(tree.pos.x - 4, tree.pos.y + tree.size * 0.18, 8, tree.size * 0.66, 4, true, false);
    this.circle({ x: tree.pos.x, y: tree.pos.y - tree.size * 0.14 }, tree.size, palette[0]);
    this.circle({ x: tree.pos.x - tree.size * 0.5, y: tree.pos.y + tree.size * 0.06 }, tree.size * 0.72, palette[1]);
    this.circle({ x: tree.pos.x + tree.size * 0.48, y: tree.pos.y + tree.size * 0.06 }, tree.size * 0.7, palette[1]);
    this.circle({ x: tree.pos.x - tree.size * 0.06, y: tree.pos.y + tree.size * 0.44 }, tree.size * 0.76, palette[2]);
    this.circle({ x: tree.pos.x - tree.size * 0.28, y: tree.pos.y - tree.size * 0.42 }, tree.size * 0.32, "rgba(241,255,219,0.32)");
  }

  private trackProjectileBursts(projectiles: ProjectileState[]) {
    const next = new Set(projectiles.map((p) => p.id));
    for (const projectile of projectiles) {
      if (!this.lastProjectiles.has(projectile.id) && projectile.kind === "electric" && projectile.to) {
        this.bursts.push({ pos: projectile.to, age: 0, life: 0.22, color: "#9de4ff", radius: 26 });
      }
    }
    this.lastProjectiles = next;
  }

  private updateBursts() {
    for (const burst of this.bursts) burst.age += 1 / 60;
    this.bursts = this.bursts.filter((burst) => burst.age < burst.life);
  }

  private drawBursts() {
    for (const burst of this.bursts) {
      const t = burst.age / burst.life;
      this.ctx.globalAlpha = 1 - t;
      this.glow(burst.pos, burst.radius * (1 + t), burst.color);
      this.ctx.globalAlpha = 1;
    }
  }

  private blob(pos: Vec2, radius: number, color: string, highlight: string) {
    this.circle(pos, radius, color);
    this.circle({ x: pos.x - radius * 0.3, y: pos.y - radius * 0.35 }, radius * 0.35, highlight);
  }

  private softShadow(pos: Vec2, radius: number, alpha: number) {
    this.ctx.fillStyle = `rgba(60, 85, 50, ${alpha})`;
    this.ctx.beginPath();
    this.ctx.ellipse(pos.x + 4, pos.y + radius * 0.28, radius, radius * 0.38, 0, 0, Math.PI * 2);
    this.ctx.fill();
  }

  private glow(pos: Vec2, radius: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.beginPath();
    this.ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    this.ctx.fill();
  }

  private star(pos: Vec2, radius: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? radius * 0.75 : radius * 0.36;
      const x = pos.x + Math.cos(a) * r;
      const y = pos.y + Math.sin(a) * r;
      if (i === 0) this.ctx.moveTo(x, y);
      else this.ctx.lineTo(x, y);
    }
    this.ctx.closePath();
    this.ctx.fill();
  }

  private circle(pos: Vec2, radius: number, color: string, strokeOnly = false) {
    if (!strokeOnly) this.ctx.fillStyle = color;
    this.ctx.beginPath();
    this.ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    if (strokeOnly) this.ctx.stroke();
    else this.ctx.fill();
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number, fill: boolean, stroke: boolean) {
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, r);
    if (fill) this.ctx.fill();
    if (stroke) this.ctx.stroke();
  }

  private line(a: Vec2, b: Vec2) {
    this.ctx.beginPath();
    this.ctx.moveTo(a.x, a.y);
    this.ctx.lineTo(b.x, b.y);
    this.ctx.stroke();
  }

  private health(pos: Vec2, width: number, ratio: number, yOffset: number) {
    this.ctx.fillStyle = "rgba(49, 73, 42, 0.18)";
    this.roundRect(pos.x - width / 2, pos.y + yOffset, width, 7, 4, true, false);
    this.ctx.fillStyle = ratio > 0.4 ? "#62c96d" : "#ff7670";
    this.roundRect(pos.x - width / 2, pos.y + yOffset, width * Math.max(0, Math.min(1, ratio)), 7, 4, true, false);
  }
}

function unitRadius(unit: UnitState) {
  if (unit.type === "heavySoldier") return 17;
  if (unit.type === "commander") return 18;
  if (unit.type === "scout") return 9;
  return 12;
}

function makeTrees() {
  const trees: Tree[] = [];
  let seed = 1337;
  for (let i = 0; i < 760; i++) {
    seed = nextSeed(seed);
    const x = 140 + (seed % (MAP_SIZE.width - 280));
    seed = nextSeed(seed);
    const y = 140 + (seed % (MAP_SIZE.height - 280));
    if (x < 1200 && Math.abs(y - MAP_SIZE.height / 2) < 680) continue;
    if (x > MAP_SIZE.width - 1200 && Math.abs(y - MAP_SIZE.height / 2) < 680) continue;
    seed = nextSeed(seed);
    trees.push({ pos: { x, y }, size: 18 + (seed % 18), tone: seed });
  }
  return trees;
}

function makeGrass() {
  const grass: Grass[] = [];
  let seed = 8911;
  for (let i = 0; i < 1200; i++) {
    seed = nextSeed(seed);
    const x = seed % MAP_SIZE.width;
    seed = nextSeed(seed);
    const y = seed % MAP_SIZE.height;
    seed = nextSeed(seed);
    grass.push({ pos: { x, y }, angle: (seed % 628) / 100, length: 6 + (seed % 8) });
  }
  return grass;
}

function nextSeed(seed: number) {
  return (seed * 1664525 + 1013904223) >>> 0;
}
