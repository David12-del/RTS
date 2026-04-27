import type { PlayerInput, Vec2 } from "../shared/types";

export class InputController {
  private seq = 0;
  private keys = { up: false, down: false, left: false, right: false };
  private aim: Vec2 = { x: 0, y: 0 };
  private shooting = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly screenToWorld: (point: Vec2) => Vec2) {
    window.addEventListener("keydown", (event) => this.setKey(event.code, true));
    window.addEventListener("keyup", (event) => this.setKey(event.code, false));
    canvas.addEventListener("mousemove", (event) => {
      const rect = canvas.getBoundingClientRect();
      this.aim = screenToWorld({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    });
    canvas.addEventListener("mousedown", () => (this.shooting = true));
    window.addEventListener("mouseup", () => (this.shooting = false));
  }

  snapshot(): PlayerInput {
    return {
      seq: ++this.seq,
      keys: { ...this.keys },
      aim: { ...this.aim },
      shooting: this.shooting
    };
  }

  private setKey(code: string, pressed: boolean) {
    if (code === "KeyW") this.keys.up = pressed;
    if (code === "KeyS") this.keys.down = pressed;
    if (code === "KeyA") this.keys.left = pressed;
    if (code === "KeyD") this.keys.right = pressed;
  }
}
