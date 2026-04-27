import type { Vec2 } from "./types";

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const distSq = (a: Vec2, b: Vec2) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};
export const distance = (a: Vec2, b: Vec2) => Math.sqrt(distSq(a, b));
export const normalize = (v: Vec2): Vec2 => {
  const len = Math.hypot(v.x, v.y);
  return len > 0.0001 ? { x: v.x / len, y: v.y / len } : { x: 0, y: 0 };
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lerpVec = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
