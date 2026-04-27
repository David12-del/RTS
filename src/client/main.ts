import "./styles.css";
import { InputController } from "./InputController";
import { JoinResponse, NetworkClient } from "./NetworkClient";
import { Renderer } from "./Renderer";
import { SnapshotBuffer } from "./SnapshotBuffer";
import { BUILD_LINK_RANGE, BUILDINGS, UNITS } from "../shared/balance";
import { distance } from "../shared/math";
import type { BuildType, BuildingState, GameSnapshot, PublicRoom, Team, UnitState, UnitType, Vec2 } from "../shared/types";

const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const lobbyPanel = document.querySelector<HTMLElement>("#lobbyPanel")!;
const roomPanel = document.querySelector<HTMLElement>("#roomPanel")!;
const gamePanel = document.querySelector<HTMLElement>("#gamePanel")!;
const buildBar = document.querySelector<HTMLElement>("#buildBar")!;
const trainMenu = document.querySelector<HTMLElement>("#trainMenu")!;
const roomList = document.querySelector<HTMLElement>("#roomList")!;
const teamList = document.querySelector<HTMLElement>("#teamList")!;
const teamActions = document.querySelector<HTMLElement>("#teamActions")!;
const startGame = document.querySelector<HTMLButtonElement>("#startGame")!;
const playerName = document.querySelector<HTMLInputElement>("#playerName")!;
const roomCode = document.querySelector<HTMLInputElement>("#roomCode")!;
const money = document.querySelector<HTMLElement>("#money")!;
const income = document.querySelector<HTMLElement>("#income")!;
const ping = document.querySelector<HTMLElement>("#ping")!;
const roomInfo = document.querySelector<HTMLElement>("#roomInfo")!;
const playerHp = document.querySelector<HTMLElement>("#playerHp")!;
const baseHp = document.querySelector<HTMLElement>("#baseHp")!;
const selectedStats = document.querySelector<HTMLElement>("#selectedStats")!;
const roomTitle = document.querySelector<HTMLElement>("#roomTitle")!;
const roomState = document.querySelector<HTMLElement>("#roomState")!;

const net = new NetworkClient();
const snapshots = new SnapshotBuffer();
const renderer = new Renderer(canvas, () => net.playerId);
const input = new InputController(canvas, (point) => renderer.screenToWorld(point));

let latest: GameSnapshot | undefined;
let selectedBuild: BuildType | undefined;
let selectedSpawner: BuildingState | undefined;
let dragStartScreen: Vec2 | undefined;
let dragStartWorld: Vec2 | undefined;
let pointerWorld: Vec2 = { x: 0, y: 0 };

document.querySelector<HTMLButtonElement>("#createRoom")!.addEventListener("click", () => net.createRoom(playerName.value));
document.querySelector<HTMLButtonElement>("#joinCode")!.addEventListener("click", () => net.joinRoom(roomCode.value, playerName.value));
startGame.addEventListener("click", () => net.startRoom());

document.querySelectorAll<HTMLButtonElement>("[data-team]").forEach((button) => {
  button.addEventListener("click", () => net.chooseTeam(button.dataset.team as Team));
});

document.querySelectorAll<HTMLButtonElement>("[data-build]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedBuild = button.dataset.build as BuildType;
    hideTrainMenu();
    document.querySelectorAll("[data-build]").forEach((el) => el.classList.toggle("active", el === button));
    updateBuildPreview();
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-train]").forEach((button) => {
  button.addEventListener("click", () => {
    if (!selectedSpawner) return;
    net.train({ type: button.dataset.train as UnitType, buildingId: selectedSpawner.id });
    hideTrainMenu();
  });
});

canvas.addEventListener("mousemove", (event) => {
  pointerWorld = eventToWorld(event);
  if (dragStartScreen) {
    renderer.selectionBox = {
      start: dragStartScreen,
      end: { x: event.clientX, y: event.clientY }
    };
  }
  updateBuildPreview();
});

canvas.addEventListener("mousedown", (event) => {
  if (event.button !== 0 || selectedBuild || net.role !== "player") return;
  dragStartScreen = { x: event.clientX, y: event.clientY };
  dragStartWorld = eventToWorld(event);
  hideTrainMenu();
});

canvas.addEventListener("mouseup", (event) => {
  if (event.button !== 0 || !dragStartScreen || !dragStartWorld || selectedBuild || !latest) return;
  const endScreen = { x: event.clientX, y: event.clientY };
  const endWorld = eventToWorld(event);
  const moved = Math.hypot(endScreen.x - dragStartScreen.x, endScreen.y - dragStartScreen.y);
  if (moved < 8) selectSingleUnit(endWorld);
  else selectUnitsInBox(dragStartWorld, endWorld);
  dragStartScreen = undefined;
  dragStartWorld = undefined;
  renderer.selectionBox = undefined;
});

canvas.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  if (!latest || net.role !== "player" || latest.phase !== "playing") return;
  const world = eventToWorld(event);
  const building = renderer.buildingAt(world, latest);
  const player = latest.players.find((p) => p.id === net.playerId);

  if (building && player && building.ownerId === net.playerId && (building.type === "barracks" || building.type === "commandCenter")) {
    selectedSpawner = building;
    selectedBuild = undefined;
    renderer.selectedUnitIds.clear();
    document.querySelectorAll("[data-build]").forEach((el) => el.classList.remove("active"));
    showTrainMenu(event.clientX, event.clientY, building.type);
    return;
  }

  if (renderer.selectedUnitIds.size > 0) {
    net.commandUnits({ unitIds: [...renderer.selectedUnitIds], destination: world });
    hideTrainMenu();
  }
});

canvas.addEventListener("click", (event) => {
  if (!selectedBuild || !latest || latest.phase !== "playing") return;
  const pos = eventToWorld(event);
  if (canBuildPreview(selectedBuild, pos, latest)) net.build({ type: selectedBuild, pos });
  selectedBuild = undefined;
  renderer.buildPreview = undefined;
  document.querySelectorAll("[data-build]").forEach((el) => el.classList.remove("active"));
});

net.onData<PublicRoom[]>("rooms", renderRooms);
net.onData<JoinResponse>("joined", (response) => {
  lobbyPanel.classList.add("hidden");
  if (response.room.phase === "lobby") {
    roomPanel.classList.remove("hidden");
    gamePanel.classList.add("hidden");
    buildBar.classList.add("hidden");
  } else {
    roomPanel.classList.add("hidden");
    gamePanel.classList.remove("hidden");
    buildBar.classList.toggle("hidden", response.role !== "player");
  }
  startGame.classList.toggle("hidden", !response.isHost);
  roomInfo.textContent = response.role === "spectator" ? "Зритель" : "";
});
net.onData<number>("ping", (value) => {
  snapshots.ping = value;
  ping.textContent = `${value}ms`;
});
net.onData<GameSnapshot>("snapshot", (snapshot) => {
  snapshots.push(snapshot);
  latest = snapshot;
  updatePanels(snapshot);
  updateBuildPreview();
});

setInterval(() => {
  if (net.playerId && net.role === "player") net.sendInput(input.snapshot());
}, 1000 / 30);

function frame() {
  renderer.draw(snapshots.current());
  requestAnimationFrame(frame);
}
frame();

function renderRooms(rooms: PublicRoom[]) {
  roomList.innerHTML = "";
  for (const room of rooms) {
    const row = document.createElement("div");
    row.className = "room";
    const status = room.phase === "lobby" ? "ожидание" : "идет бой";
    row.innerHTML = `<div><strong>${room.code}</strong><span>${room.hostName} · ${room.players} игроков · ${room.spectators} зрителей · ${status}</span></div>`;
    const button = document.createElement("button");
    button.textContent = room.phase === "lobby" ? "Войти" : "Смотреть";
    button.addEventListener("click", () => net.joinRoom(room.code, playerName.value));
    row.append(button);
    roomList.append(row);
  }
  if (rooms.length === 0) {
    const empty = document.createElement("div");
    empty.className = "room";
    empty.textContent = "Комнат пока нет";
    roomList.append(empty);
  }
}

function updatePanels(snapshot: GameSnapshot) {
  roomTitle.textContent = `Комната ${snapshot.roomCode}`;
  roomState.textContent = snapshot.phase === "lobby" ? "Ожидание старта" : "Игра идет";
  const player = snapshot.players.find((p) => p.id === net.playerId);
  const inLobby = snapshot.phase === "lobby";
  roomPanel.classList.toggle("hidden", !inLobby || !net.playerId);
  gamePanel.classList.toggle("hidden", inLobby || !net.playerId);
  buildBar.classList.toggle("hidden", inLobby || net.role !== "player");
  teamActions.classList.toggle("hidden", !inLobby || net.role !== "player");
  startGame.classList.toggle("hidden", !inLobby || !net.isHost);
  renderTeams(snapshot);

  if (!player) {
    money.textContent = "$0";
    income.textContent = "+0/мин";
    playerHp.textContent = "HP 0";
    baseHp.textContent = "HP 0";
    selectedStats.textContent = "Режим зрителя";
    roomInfo.textContent = "Зритель";
    return;
  }

  const base = snapshot.bases.find((item) => item.team === player.team);
  money.textContent = `$${Math.floor(player.money)}`;
  income.textContent = `+${Math.floor(player.incomePerMinute)}/мин`;
  playerHp.textContent = `HP ${Math.max(0, Math.ceil(player.hp))}`;
  baseHp.textContent = `HP ${Math.max(0, Math.ceil(base?.hp ?? 0))}`;
  selectedStats.textContent = selectedUnitSummary(snapshot);
  if (selectedBuild) roomInfo.textContent = `${snapshot.roomCode} · ${labelBuild(selectedBuild)} ${BUILDINGS[selectedBuild].cost}`;
  else roomInfo.textContent = snapshot.roomCode;
}

function renderTeams(snapshot: GameSnapshot) {
  teamList.innerHTML = "";
  const blue = snapshot.players.filter((p) => p.team === "blue").map((p) => p.name);
  const red = snapshot.players.filter((p) => p.team === "red").map((p) => p.name);
  const spectators = snapshot.spectators.map((p) => p.name);
  teamList.append(teamCard("Синие", blue, "blue"));
  teamList.append(teamCard("Красные", red, "red"));
  if (spectators.length > 0) teamList.append(teamCard("Зрители", spectators, "spectator"));
}

function teamCard(title: string, names: string[], tone: "blue" | "red" | "spectator") {
  const card = document.createElement("div");
  card.className = `team-card ${tone}`;
  card.innerHTML = `<div><strong>${title}</strong><span>${names.length ? names.join(", ") : "пусто"}</span></div><span>${names.length}</span>`;
  return card;
}

function selectSingleUnit(world: Vec2) {
  if (!latest) return;
  renderer.selectedUnitIds.clear();
  const unit = renderer.unitAt(world, latest);
  if (unit?.ownerId === net.playerId) renderer.selectedUnitIds.add(unit.id);
  updatePanels(latest);
}

function selectUnitsInBox(a: Vec2, b: Vec2) {
  if (!latest) return;
  renderer.selectedUnitIds.clear();
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  for (const unit of latest.units) {
    if (unit.ownerId === net.playerId && unit.pos.x >= minX && unit.pos.x <= maxX && unit.pos.y >= minY && unit.pos.y <= maxY) {
      renderer.selectedUnitIds.add(unit.id);
    }
  }
  updatePanels(latest);
}

function showTrainMenu(x: number, y: number, buildingType: BuildType) {
  for (const button of trainMenu.querySelectorAll<HTMLButtonElement>("[data-train]")) {
    const type = button.dataset.train as UnitType;
    const visible = buildingType === "barracks" ? type !== "commander" : type === "commander";
    button.classList.toggle("hidden", !visible);
    button.textContent = `${labelUnit(type)} ${UNITS[type].cost}`;
  }
  trainMenu.style.left = `${Math.min(x, window.innerWidth - 170)}px`;
  trainMenu.style.top = `${Math.min(y, window.innerHeight - 150)}px`;
  trainMenu.classList.remove("hidden");
}

function hideTrainMenu() {
  trainMenu.classList.add("hidden");
  selectedSpawner = undefined;
}

function updateBuildPreview() {
  if (!latest || !selectedBuild) {
    renderer.buildPreview = undefined;
    return;
  }
  renderer.buildPreview = { type: selectedBuild, pos: pointerWorld, valid: canBuildPreview(selectedBuild, pointerWorld, latest) };
}

function canBuildPreview(type: BuildType, pos: Vec2, snapshot: GameSnapshot) {
  const player = snapshot.players.find((p) => p.id === net.playerId);
  if (!player) return false;
  const radius = BUILDINGS[type].radius;
  const blocked = [
    ...snapshot.buildings,
    ...snapshot.units,
    ...snapshot.players,
    ...snapshot.bases
  ].some((entity) => distance(entity.pos, pos) < radius + entityRadius(entity));
  if (blocked) return false;

  const baseAnchor = snapshot.bases.some((base) => base.team === player.team && distance(base.pos, pos) <= BUILD_LINK_RANGE + 110);
  const buildingAnchor = snapshot.buildings.some((b) => b.ownerId === net.playerId && distance(b.pos, pos) <= BUILD_LINK_RANGE);
  if (type !== "generator") return baseAnchor || buildingAnchor;

  const resource = snapshot.crystals.some((node) => !node.claimedBy && distance(node.pos, pos) < 115);
  const unitAnchor = snapshot.units.some((u) => u.ownerId === net.playerId && distance(u.pos, pos) <= BUILD_LINK_RANGE);
  const playerAnchor = distance(player.pos, pos) <= BUILD_LINK_RANGE;
  return resource && (baseAnchor || buildingAnchor || unitAnchor || playerAnchor);
}

function entityRadius(entity: BuildingState | UnitState | { pos: Vec2; hp: number; name?: string; type?: string }) {
  if ("radius" in entity) return entity.radius;
  if ("name" in entity) return 18;
  if (entity.type === "heavySoldier") return 18;
  if (entity.type === "commander") return 17;
  if (entity.type === "scout") return 9;
  if (entity.type) return 12;
  return 95;
}

function eventToWorld(event: MouseEvent) {
  const rect = canvas.getBoundingClientRect();
  return renderer.screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top });
}

function labelBuild(type: BuildType) {
  return ({ generator: "Генератор", wall: "Стена", turret: "Турель", barracks: "Бараки", commandCenter: "Центр" } as const)[type];
}

function labelUnit(type: UnitType) {
  return ({ scout: "Разведчик", soldier: "Солдат", heavySoldier: "Тяжелый", commander: "Командир" } as const)[type];
}

function selectedUnitSummary(snapshot: GameSnapshot) {
  const selected = snapshot.units.filter((unit) => renderer.selectedUnitIds.has(unit.id));
  if (selected.length === 0) return "Юниты не выбраны";
  const hp = selected.reduce((sum, unit) => sum + Math.max(0, unit.hp), 0);
  const counts = new Map<UnitType, number>();
  for (const unit of selected) counts.set(unit.type, (counts.get(unit.type) ?? 0) + 1);
  const parts = [...counts].map(([type, count]) => `${labelUnit(type)} x${count}`);
  return `${parts.join(", ")} · HP ${Math.ceil(hp)}`;
}
