import * as THREE from 'three';
import { ARENA } from '@/data/arena';
import { findActive } from '@/sim/abilities';
import type { WorldState } from '@/sim/types';

/** F3 overlay: cyan hurtboxes, orange active volumes, green rails, red drops. */
export class CombatDebug {
  readonly group = new THREE.Group();
  enabled = false;
  private tick = -1;
  private readonly label = document.createElement('pre');

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.label.style.cssText = 'position:fixed;left:16px;top:110px;color:#e6ffff;background:#081018df;padding:12px;pointer-events:none;font:12px monospace;z-index:30';
    document.body.append(this.label);
    window.addEventListener('keydown', e => { if (e.code === 'F3') { e.preventDefault(); this.enabled = !this.enabled; } });
  }

  private line(points: THREE.Vector3[], color: number): void {
    const material = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.8 });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
    line.renderOrder = 100;
    this.group.add(line);
  }

  update(world: WorldState | null): void {
    this.group.visible = this.enabled && !!world;
    this.label.hidden = !this.group.visible;
    if (!this.group.visible || !world || this.tick === world.tick) return;
    this.tick = world.tick;
    for (const child of [...this.group.children]) {
      const object = child as THREE.Line;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
      this.group.remove(object);
    }
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (const side of [-1, 1]) {
      this.line([v(side * ARENA.halfWidth, 0.1, -ARENA.halfLength), v(side * ARENA.halfWidth, 0.1, ARENA.halfLength)], 0x66ffa8);
      this.line([v(-ARENA.halfWidth, 0.1, side * ARENA.halfLength), v(ARENA.halfWidth, 0.1, side * ARENA.halfLength)], 0xff5544);
    }
    this.label.textContent = 'F3 • collision overlay\n' + world.fighters.map(f =>
      `P${f.id + 1} ${f.state} ${f.activeAbility ?? ''}  air dash: ${f.airDashAvailable ? 'READY' : 'USED'}${f.falling ? '  OFFSTAGE' : ''}`).join('\n');
    for (const f of world.fighters) {
      for (const h of [0, f.height]) {
        this.line(Array.from({ length: 33 }, (_, i) => v(f.pos.x + Math.cos(i * Math.PI / 16) * f.radius, f.y + h, f.pos.z + Math.sin(i * Math.PI / 16) * f.radius)), 0x66eeff);
      }
      for (const sign of [-1, 1]) this.line([v(f.pos.x + f.radius * sign, f.y, f.pos.z), v(f.pos.x + f.radius * sign, f.y + f.height, f.pos.z)], 0x66eeff);
      const def = findActive(f);
      const released = world.events.some(e => e.type === 'release' && e.fighter === f.id);
      if (!def || (!['active', 'dash', 'channel'].includes(f.state) && !released)) continue;
      if (def.kind === 'hitscan') {
        this.line([v(f.pos.x, f.y + 1, f.pos.z), v(f.pos.x + Math.sin(f.yaw) * (def.range ?? 30), f.y + 1, f.pos.z - Math.cos(f.yaw) * (def.range ?? 30))], 0xffaa33);
        continue;
      }
      if (def.kind === 'projectile' || def.kind === 'wall' || def.kind === 'selfHeal' || def.kind === 'guard') continue;
      const range = def.kind === 'dash' ? f.radius + (def.range ?? 1) : def.range ?? def.radius ?? 4;
      const angle = def.kind === 'arc' || def.kind === 'channel' ? def.coneHalfAngle ?? 0.9 : Math.PI;
      for (const h of [0.1, 2]) {
        const points = [v(f.pos.x, f.y + h, f.pos.z)];
        for (let i = 0; i <= 32; i++) {
          const yaw = f.yaw - angle + 2 * angle * i / 32;
          points.push(v(f.pos.x + Math.sin(yaw) * range, f.y + h, f.pos.z - Math.cos(yaw) * range));
        }
        points.push(points[0]); this.line(points, 0xffaa33);
      }
      if (def.kind === 'dash') this.line([v(f.previousPos.x, f.y + 1, f.previousPos.z), v(f.pos.x, f.y + 1, f.pos.z)], 0xffaa33);
    }
    for (const p of world.projectiles) {
      for (let axis = 0; axis < 2; axis++) this.line(Array.from({ length: 25 }, (_, i) => {
        const a = i * Math.PI / 12;
        return v(p.pos.x + Math.cos(a) * p.radius, p.height + (axis ? Math.sin(a) * p.radius : 0), p.pos.z + (axis ? 0 : Math.sin(a) * p.radius));
      }), 0xffaa33);
    }
  }
}
