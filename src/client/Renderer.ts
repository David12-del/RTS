import { BUILD_LINK_RANGE, BUILDINGS, MAP_SIZE } from "../shared/balance";
import { distance } from "../shared/math";
import type { BuildType, BuildingState, GameSnapshot, UnitState, Vec2 } from "../shared/types";

interface Tree {
  pos: Vec2;
  size: number;
  color: string;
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

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private camera: Vec2 = { x: MAP_SIZE.width / 2, y: MAP_SIZE.height / 2 };
  private trees = makeTrees();
  private grass = makeGrass();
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

  unitAt(point: Vec2, snapshot?: GameSnapshot) {
    return snapshot?.units.find((unit) => distance(unit.pos, point) <= unitRadius(unit) + 8);
  }

  buildingAt(point: Vec2, snapshot?: GameSnapshot): BuildingState | undefined {
    return snapshot?.buildings.find((building) => distance(building.pos, point) <= building.radius + 10);
  }

  draw(snapshot?: GameSnapshot) {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const player = snapshot?.players.find((p) => p.id === this.getPlayerId());
    if (player) {
      this.camera.x = player.pos.x - width / 2;
      this.camera.y = player.pos.y - height / 2;
    }
    this.camera.x = Math.max(0, Math.min(Math.max(0, MAP_SIZE.width - width), this.camera.x));
    this.camera.y = Math.max(0, Math.min(Math.max(0, MAP_SIZE.height - height), this.camera.y));

    this.ctx.clearRect(0, 0, width, height);
    this.ctx.save();
    this.ctx.translate(-this.camera.x, -this.camera.y);
    this.drawGround();
    if (snapshot) this.drawSnapshot(snapshot);
    if (this.buildPreview) this.drawBuildPreview(this.buildPreview);
    this.ctx.restore();
    this.drawSelectionBox();
  }

  private visible(pos: Vec2, pad = 140) {
    return pos.x >= this.camera.x - pad && pos.y >= this.camera.y - pad && pos.x <= this.camera.x + this.canvas.clientWidth + pad && pos.y <= this.camera.y + this.canvas.clientHeight + pad;
  }

  private drawGround() {
    const viewX = this.camera.x;
    const viewY = this.camera.y;
    const viewW = this.canvas.clientWidth;
    const viewH = this.canvas.clientHeight;
    const g = this.ctx.createLinearGradient(viewX, viewY, viewX + viewW, viewY + viewH);
    g.addColorStop(0, "#cfe8a9");
    g.addColorStop(0.5, "#bfe093");
    g.addColorStop(1, "#d8efb8");
    this.ctx.fillStyle = g;
    this.ctx.fillRect(viewX, viewY, viewW, viewH);

    this.ctx.strokeStyle = "rgba(86, 139, 58, 0.18)";
    this.ctx.lineWidth = 1;
    for (const blade of this.grass) {
      if (!this.visible(blade.pos, 20)) continue;
      this.ctx.beginPath();
      this.ctx.moveTo(blade.pos.x, blade.pos.y);
      this.ctx.lineTo(blade.pos.x + Math.cos(blade.angle) * blade.length, blade.pos.y + Math.sin(blade.angle) * blade.length);
      this.ctx.stroke();
    }

    this.ctx.fillStyle = "rgba(133, 181, 91, 0.18)";
    const startX = Math.floor(viewX / 380) * 380;
    const startY = Math.floor(viewY / 320) * 320;
    for (let x = startX; x <= viewX + viewW + 380; x += 380) {
      for (let y = startY; y <= viewY + viewH + 320; y += 320) {
        this.ctx.beginPath();
        this.ctx.ellipse(x + 110, y + 130, 130, 52, -0.3, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }
  }

  private drawSnapshot(snapshot: GameSnapshot) {
    for (const node of snapshot.crystals) {
      if (!this.visible(node.pos)) continue;
      this.ring(node.pos, 58, node.claimedBy ? "rgba(166,190,178,0.18)" : "rgba(112,205,153,0.28)");
      this.circle(node.pos, 30, node.claimedBy ? "#7f988a" : "#80d697");
      this.circle(node.pos, 13, "#eaffdf");
    }
    for (const base of snapshot.bases) {
      if (!this.visible(base.pos, 240)) continue;
      this.drawBase(base.pos, base.team === "blue" ? "#3b8eea" : "#df5651");
      this.health(base.pos, 140, base.hp / 1800, -92);
      this.ring(base.pos, BUILD_LINK_RANGE + 110, base.team === "blue" ? "rgba(80,150,255,0.12)" : "rgba(255,90,90,0.12)");
    }
    for (const building of snapshot.buildings) {
      if (this.visible(building.pos, 220)) this.drawBuilding(building);
    }
    for (const unit of snapshot.units) {
      if (!this.visible(unit.pos)) continue;
      const selected = this.selectedUnitIds.has(unit.id);
      this.circle(unit.pos, unitRadius(unit), unit.team === "blue" ? "#a7d8ff" : "#ffc0b6");
      this.ring(unit.pos, unitRadius(unit) + 5, selected ? "#f6d365" : unit.team === "blue" ? "#2f80ed" : "#df4747");
      if (unit.destination && selected) {
        this.ring(unit.destination, 16, "#f6d365");
        this.line(unit.pos, unit.destination, "rgba(246,211,101,0.45)");
      }
      if (unit.buffedUntil > Date.now()) this.ring(unit.pos, unitRadius(unit) + 12, "#f6d365");
    }
    for (const player of snapshot.players) {
      if (!this.visible(player.pos)) continue;
      this.circle(player.pos, 17, player.team === "blue" ? "#d7edff" : "#ffe2dc");
      this.ring(player.pos, 23, player.id === this.getPlayerId() ? "#f6d365" : "rgba(255,255,255,0.35)");
      this.ctx.fillStyle = "#ffffff";
      this.ctx.font = "13px Segoe UI, Arial";
      this.ctx.fillText(player.name, player.pos.x - 24, player.pos.y - 30);
    }
    for (const projectile of snapshot.projectiles) if (this.visible(projectile.pos)) this.circle(projectile.pos, 5, "#ffe37a");
    for (const tree of this.trees) if (this.visible(tree.pos, 90)) this.drawTree(tree);
  }

  private drawBuildPreview(preview: BuildPreview) {
    const spec = BUILDINGS[preview.type];
    this.ring(preview.pos, spec.radius + 8, preview.valid ? "rgba(105,220,132,0.82)" : "rgba(255,91,87,0.9)");
    this.ring(preview.pos, BUILD_LINK_RANGE, preview.valid ? "rgba(105,220,132,0.18)" : "rgba(255,91,87,0.14)");
    this.ctx.globalAlpha = 0.58;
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
    this.ctx.globalAlpha = 1;
  }

  private drawSelectionBox() {
    if (!this.selectionBox) return;
    const { start, end } = this.selectionBox;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(start.x - end.x);
    const h = Math.abs(start.y - end.y);
    this.ctx.fillStyle = "rgba(246, 211, 101, 0.13)";
    this.ctx.strokeStyle = "rgba(246, 211, 101, 0.85)";
    this.ctx.fillRect(x, y, w, h);
    this.ctx.strokeRect(x, y, w, h);
  }

  private drawBuilding(building: BuildingState) {
    const color = building.team === "blue" ? "#4c9dff" : "#ff6862";
    const dark = building.team === "blue" ? "#2f6fac" : "#b94b45";
    this.ctx.save();
    this.ctx.translate(building.pos.x, building.pos.y);
    this.ctx.fillStyle = dark;
    this.ctx.strokeStyle = "rgba(33,48,31,0.24)";
    this.ctx.lineWidth = 2;

    if (building.type === "wall") {
      this.ctx.fillStyle = "#8a9279";
      this.ctx.fillRect(-38, -18, 76, 36);
      for (let x = -30; x <= 20; x += 20) {
        this.ctx.strokeRect(x, -14, 18, 12);
        this.ctx.strokeRect(x + 8, 0, 18, 12);
      }
    } else if (building.type === "turret") {
      this.ctx.fillStyle = "#6d767b";
      this.ctx.beginPath();
      this.ctx.arc(0, 0, 34, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.stroke();
      this.ctx.fillStyle = color;
      this.ctx.fillRect(-7, -54, 14, 58);
      this.ctx.fillStyle = "#2f3638";
      this.ctx.fillRect(-4, -70, 8, 22);
    } else if (building.type === "generator") {
      this.ctx.fillStyle = "#6c8a75";
      this.ctx.fillRect(-34, -28, 68, 56);
      this.ctx.strokeRect(-34, -28, 68, 56);
      this.ctx.fillStyle = "#79d66f";
      this.ctx.beginPath();
      this.ctx.arc(0, 0, 18, 0, Math.PI * 2);
      this.ctx.fill();
      this.ctx.stroke();
      this.ctx.strokeStyle = "#e9ffe3";
      this.ctx.beginPath();
      this.ctx.moveTo(-8, -4);
      this.ctx.lineTo(2, -4);
      this.ctx.lineTo(-4, 12);
      this.ctx.lineTo(12, -8);
      this.ctx.stroke();
    } else if (building.type === "barracks") {
      this.ctx.fillStyle = dark;
      this.ctx.fillRect(-44, -34, 88, 68);
      this.ctx.strokeRect(-44, -34, 88, 68);
      this.ctx.fillStyle = color;
      this.ctx.fillRect(-34, -24, 68, 12);
      this.ctx.fillRect(-34, 0, 68, 12);
      this.ctx.fillStyle = "#263b2a";
      this.ctx.fillRect(-12, 8, 24, 26);
    } else {
      const r = building.radius;
      this.ctx.fillRect(-r * 0.8, -r * 0.65, r * 1.6, r * 1.3);
      this.ctx.strokeRect(-r * 0.8, -r * 0.65, r * 1.6, r * 1.3);
      this.ctx.fillStyle = color;
      this.ctx.fillRect(-r * 0.45, -r * 0.35, r * 0.9, r * 0.55);
      this.ctx.strokeStyle = "#f6f1c3";
      this.ctx.beginPath();
      this.ctx.moveTo(0, -r * 0.7);
      this.ctx.lineTo(0, -r * 1.15);
      this.ctx.moveTo(-14, -r * 1.02);
      this.ctx.lineTo(14, -r * 1.02);
      this.ctx.stroke();
    }
    this.ctx.restore();
    this.health(building.pos, building.radius + 28, building.hp / BUILDINGS[building.type].hp, -building.radius - 17);
  }

  private drawBase(pos: Vec2, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(pos.x - 84, pos.y - 62, 168, 124);
    this.ctx.strokeStyle = "rgba(33,48,31,0.28)";
    this.ctx.strokeRect(pos.x - 84, pos.y - 62, 168, 124);
    this.ctx.fillStyle = "rgba(255,255,255,0.34)";
    this.ctx.fillRect(pos.x - 52, pos.y - 30, 104, 60);
    this.ctx.fillStyle = "#33422f";
    this.ctx.fillRect(pos.x - 12, pos.y + 16, 24, 46);
    this.ctx.fillStyle = "#f2d66a";
    this.ctx.fillRect(pos.x - 10, pos.y - 86, 20, 24);
  }

  private drawTree(tree: Tree) {
    this.ctx.fillStyle = "#8a623d";
    this.ctx.fillRect(tree.pos.x - 4, tree.pos.y + tree.size * 0.18, 8, tree.size * 0.62);
    this.circle({ x: tree.pos.x, y: tree.pos.y - tree.size * 0.12 }, tree.size, tree.color);
    this.circle({ x: tree.pos.x - tree.size * 0.48, y: tree.pos.y + tree.size * 0.08 }, tree.size * 0.72, "#4f963f");
    this.circle({ x: tree.pos.x + tree.size * 0.46, y: tree.pos.y + tree.size * 0.06 }, tree.size * 0.7, "#397a35");
    this.circle({ x: tree.pos.x - tree.size * 0.08, y: tree.pos.y + tree.size * 0.42 }, tree.size * 0.74, "#2f6f32");
    this.circle({ x: tree.pos.x - tree.size * 0.25, y: tree.pos.y - tree.size * 0.38 }, tree.size * 0.34, "rgba(224,255,192,0.32)");
  }

  private circle(pos: Vec2, radius: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.beginPath();
    this.ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    this.ctx.fill();
  }

  private ring(pos: Vec2, radius: number, color: string) {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = 3;
    this.ctx.beginPath();
    this.ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
    this.ctx.stroke();
  }

  private line(a: Vec2, b: Vec2, color: string) {
    this.ctx.strokeStyle = color;
    this.ctx.lineWidth = 2;
    this.ctx.beginPath();
    this.ctx.moveTo(a.x, a.y);
    this.ctx.lineTo(b.x, b.y);
    this.ctx.stroke();
  }

  private health(pos: Vec2, width: number, ratio: number, yOffset: number) {
    this.ctx.fillStyle = "rgba(0,0,0,0.58)";
    this.ctx.fillRect(pos.x - width / 2, pos.y + yOffset, width, 6);
    this.ctx.fillStyle = ratio > 0.4 ? "#65d26f" : "#ff6761";
    this.ctx.fillRect(pos.x - width / 2, pos.y + yOffset, width * Math.max(0, Math.min(1, ratio)), 6);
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
  for (let i = 0; i < 900; i++) {
    seed = nextSeed(seed);
    const x = 140 + (seed % (MAP_SIZE.width - 280));
    seed = nextSeed(seed);
    const y = 140 + (seed % (MAP_SIZE.height - 280));
    if (x < 1200 && Math.abs(y - MAP_SIZE.height / 2) < 680) continue;
    if (x > MAP_SIZE.width - 1200 && Math.abs(y - MAP_SIZE.height / 2) < 680) continue;
    seed = nextSeed(seed);
    trees.push({ pos: { x, y }, size: 16 + (seed % 18), color: seed % 2 === 0 ? "#2d6537" : "#25552f" });
  }
  return trees;
}

function makeGrass() {
  const grass: Grass[] = [];
  let seed = 8911;
  for (let i = 0; i < 1800; i++) {
    seed = nextSeed(seed);
    const x = seed % MAP_SIZE.width;
    seed = nextSeed(seed);
    const y = seed % MAP_SIZE.height;
    seed = nextSeed(seed);
    grass.push({ pos: { x, y }, angle: (seed % 628) / 100, length: 6 + (seed % 10) });
  }
  return grass;
}

function nextSeed(seed: number) {
  return (seed * 1664525 + 1013904223) >>> 0;
}
