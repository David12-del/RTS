import type { BuildType, UnitType } from "./types";

export const MAP_SIZE = { width: 10000, height: 6400 };
export const TICK_RATE = 30;
export const SNAPSHOT_RATE = 20;
export const PLAYER_SPEED = 255;
export const PLAYER_RANGE = 680;
export const PLAYER_DAMAGE = 14;
export const PLAYER_FIRE_RATE = 5;
export const PROJECTILE_SPEED = 1150;
export const PROJECTILE_RADIUS = 14;
export const BUILD_BLOCK_SIZE = 80;
export const BUILD_LINK_RANGE = BUILD_BLOCK_SIZE * 4;
export const HIGH_PING_THRESHOLD = 300;

export const BUILDINGS: Record<BuildType, { cost: number; hp: number; radius: number; range: number; damage: number; fireRate: number }> = {
  generator: { cost: 80, hp: 160, radius: 34, range: 0, damage: 0, fireRate: 0 },
  wall: { cost: 25, hp: 260, radius: 30, range: 0, damage: 0, fireRate: 0 },
  turret: { cost: 120, hp: 210, radius: 38, range: 560, damage: 18, fireRate: 1.3 },
  barracks: { cost: 180, hp: 300, radius: 48, range: 0, damage: 0, fireRate: 0 },
  commandCenter: { cost: 260, hp: 520, radius: 62, range: 610, damage: 22, fireRate: 1 }
};

export const UNITS: Record<UnitType, { cost: number; hp: number; speed: number; range: number; damage: number; fireRate: number }> = {
  scout: { cost: 25, hp: 45, speed: 190, range: 360, damage: 5, fireRate: 1.8 },
  soldier: { cost: 35, hp: 70, speed: 125, range: 430, damage: 8, fireRate: 1.2 },
  heavySoldier: { cost: 85, hp: 135, speed: 85, range: 470, damage: 18, fireRate: 0.75 },
  commander: { cost: 180, hp: 180, speed: 105, range: 160, damage: 12, fireRate: 0.7 }
};

export const BASE_INCOME_PER_MINUTE = 15;
export const GENERATOR_INCOME_PER_MINUTE = 20;
export const STARTING_MONEY = 240;
