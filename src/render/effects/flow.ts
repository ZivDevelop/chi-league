import * as THREE from 'three';
import type { SimEvent } from '@/sim/types';
import type { EffectContext } from './types';
import { fire, paletteOf } from '../materials';

/** Continuous swept ribbons with tapered ends and a travelling wave. */
export function flowingAttack(ctx: EffectContext, e: SimEvent): void {
  if (e.type !== 'arc' && e.type !== 'vortex' && e.type !== 'aoe' && e.type !== 'beam') return;
  // Air draws itself from particles (streaks, dust, tornado) in ./air: a glowing
  // ribbon over it is exactly what made wind look like a coloured light.
  if (e.element === 'air') return;
  const p = paletteOf(e.element);
  const directed = e.type === 'arc' || e.type === 'beam';
  const origin = directed ? e.from : e.pos;
  const radius = directed ? e.range : e.radius;
  const group = new THREE.Group();
  group.position.set(origin.x, directed ? e.height + 0.7 : 0.15, origin.z);
  if (directed) group.rotation.y = -e.yaw;
  const count = e.type === 'vortex' ? 5 : e.type === 'aoe' ? 4 : 3;
  const ribbons: THREE.Mesh[] = [];
  const segments = 72;
  for (let j = 0; j < count; j++) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((segments + 1) * 6), 3));
    const indices: number[] = [];
    for (let i = 0; i < segments; i++) {
      const n = i * 2;
      indices.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    }
    geo.setIndex(indices);
    const material = e.element === 'earth'
      ? new THREE.MeshBasicMaterial({ color: p.mid, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide })
      : fire(j === 0 ? p.core : p.mid, j === 0 ? 0.5 : 0.25);
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    group.add(mesh); ribbons.push(mesh);
  }
  const life = e.type === 'arc' ? 0.13 : e.type === 'vortex' ? 1.15 : e.type === 'aoe' ? 0.85 : 0.48;
  const animate = (_obj: THREE.Object3D, _dt: number, k: number) => {
    const reach = e.type === 'arc' ? 1 : Math.min(1, k * 5);
    ribbons.forEach((mesh, j) => {
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i <= segments; i++) {
        const u = i / segments;
        let x: number, y: number, z: number;
        if (e.type === 'beam') {
          x = Math.sin(u * 22 - k * 18 + j * 2) * 0.18;
          y = Math.cos(u * 20 - k * 16 + j * 2) * 0.22;
          z = -u * radius * reach;
        } else if (e.type === 'arc') {
          const a = (u * 2 - 1) * e.halfAngle;
          const r = radius * (1 - j * 0.12);
          x = Math.sin(a) * r; z = -Math.cos(a) * r;
          y = Math.sin(u * 7 - k * 12 + j) * 0.22 + j * 0.1;
        } else {
          const a = u * Math.PI * (e.type === 'vortex' ? 3.5 : 2) + j * 1.6 + k * 7;
          const r = radius * (e.type === 'vortex' ? (0.2 + u * 0.65) * (1 - k * 0.3) : reach * (0.75 + j * 0.07));
          x = Math.cos(a) * r; z = Math.sin(a) * r;
          y = e.type === 'vortex' ? u * 3.5 + Math.sin(a) * 0.18 : Math.sin(u * 12 + j - k * 10) * 0.18 + 0.3;
        }
        const width = Math.sin(Math.PI * u) * (e.element === 'water' ? 0.32 : 0.17) * (1 - k * 0.65);
        pos.setXYZ(i * 2, x, y - width, z);
        pos.setXYZ(i * 2 + 1, x, y + width, z);
      }
      pos.needsUpdate = true;
      (mesh.material as THREE.Material).opacity = (j === 0 ? 0.55 : 0.28) * Math.pow(1 - k, 0.7);
    });
  };
  animate(group, 0, 0.01);
  ctx.push(group, life, animate);
}
