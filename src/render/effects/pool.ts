/**
 * Geometry cache and mesh pool for the effects layer.
 *
 * Every block spark, dodge ring, clash shell and rubble chip used to allocate a
 * fresh geometry AND material, upload both, then throw them away half a second
 * later. Over a match that is thousands of GPU buffer and program-cache churns.
 *
 * - `sharedGeo(key, make)` builds a geometry once and reuses it forever. Its
 *   `dispose` is a no-op, so `disposeTree` on a finished transient can't free
 *   it out from under the next user.
 * - `fxPool.mesh(geoKey, makeGeo, matKey, makeMat)` hands out a mesh whose
 *   MATERIAL is its own (so per-effect opacity fades never bleed between two
 *   effects on screen) but whose geometry is shared. When the transient that
 *   holds it finishes, `fxPool.reclaim(root)` detaches every pooled mesh under
 *   it, restores its material and transform, and keeps it for the next call —
 *   the rest of the tree is then disposed as before.
 *
 * Vfx.ageTransients and the projectile/cone teardown call `reclaim` before
 * `disposeTree`, so effect builders just use `fxPool.mesh` and `ctx.push`.
 */
import * as THREE from 'three';

const noop = (): void => undefined;
const geometries = new Map<string, THREE.BufferGeometry>();

/** A geometry built once per key and never disposed. */
export const sharedGeo = <G extends THREE.BufferGeometry>(key: string, make: () => G): G => {
  let geo = geometries.get(key) as G | undefined;
  if (!geo) {
    geo = make();
    geo.userData.shared = true;
    geo.dispose = noop;
    geometries.set(key, geo);
  }
  return geo;
};

interface PooledState {
  key: string;
  opacity: number;
  color: number;
}

const MAX_FREE = 96;

class EffectPool {
  private readonly free = new Map<string, THREE.Mesh[]>();

  /**
   * A mesh on a shared geometry with a material of its own. Its transform,
   * render order and opacity come back reset on every acquire.
   */
  mesh(geoKey: string, makeGeo: () => THREE.BufferGeometry, matKey: string, makeMat: () => THREE.Material): THREE.Mesh {
    const key = `${geoKey}|${matKey}`;
    const list = this.free.get(key);
    const reused = list?.pop();
    if (reused) return reused;
    const material = makeMat();
    const mesh = new THREE.Mesh(sharedGeo(geoKey, makeGeo), material);
    const state: PooledState = {
      key,
      opacity: (material as THREE.Material & { opacity: number }).opacity,
      color: (material as THREE.MeshBasicMaterial).color?.getHex?.() ?? 0xffffff,
    };
    mesh.userData.pooled = state;
    return mesh;
  }

  /**
   * Pulls every pooled mesh out of `root` (root included) and returns it to the
   * pool. Call before disposing the rest of the tree.
   */
  reclaim(root: THREE.Object3D): void {
    const found: THREE.Mesh[] = [];
    root.traverse((o) => {
      if (o.userData.pooled) found.push(o as THREE.Mesh);
    });
    for (const mesh of found) {
      const state = mesh.userData.pooled as PooledState;
      mesh.removeFromParent();
      mesh.position.set(0, 0, 0);
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(1, 1, 1);
      mesh.visible = true;
      mesh.renderOrder = 0;
      mesh.userData = { pooled: state };
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = state.opacity;
      mat.color?.setHex?.(state.color);
      let list = this.free.get(state.key);
      if (!list) this.free.set(state.key, (list = []));
      if (list.length < MAX_FREE) list.push(mesh);
      else mat.dispose();
    }
  }
}

/** The one pool every effects layer shares. */
export const fxPool = new EffectPool();
