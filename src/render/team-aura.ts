import * as THREE from 'three';
import { loadSettings, type TeamHighlight } from '@/league/save';

/**
 * Who a fighter is to the person watching: you, someone on your side, or a
 * rival. Kits clash all the time (two red clubs, a red sash on a blue kit), so
 * the read never relies on shirt colour: every fighter gets a rim of the
 * relation's colour around the silhouette, a ring under the feet, and the HUD
 * colours name plates and the kill feed to match.
 *
 * Always relative to the local player's team (`MatchView.opts.mine`), so it
 * holds in online matches and while spectating after a knockout.
 */
export type Relation = 'self' | 'ally' | 'enemy' | 'none';

/** Relation colours per palette. Colour-blind: orange against blue, which every common deficiency keeps apart. */
const PALETTES: Record<Exclude<TeamHighlight, 'off'>, Record<Exclude<Relation, 'none'>, number>> = {
  standard: { self: 0xffd23f, ally: 0x38b6ff, enemy: 0xff3b4a },
  colorblind: { self: 0xf4f4f4, ally: 0x2f6bff, enemy: 0xff9116 },
};

let cached: TeamHighlight | null = null;
/** The player's choice from Settings. Re-read on demand so a change applies from the next match. */
export const teamHighlight = (fresh = false): TeamHighlight => {
  if (fresh || cached === null) cached = loadSettings().teamHighlight ?? 'standard';
  return cached;
};

/** The relation colour as a number, or null when highlights are off or the relation is unknown. */
export const relationHex = (rel: Relation, mode = teamHighlight()): number | null =>
  mode === 'off' || rel === 'none' ? null : PALETTES[mode][rel];

/** The relation colour as CSS, with a fallback for when highlights are off. */
export const relationCss = (rel: Relation, fallback: string, mode = teamHighlight()): string => {
  const n = relationHex(rel, mode);
  return n === null ? fallback : `#${n.toString(16).padStart(6, '0')}`;
};

/** The palette as CSS custom properties for the HUD root (`--rel-self`, `--rel-ally`, `--rel-enemy`). */
export const relationVars = (mode = teamHighlight(true)): string => {
  const p = PALETTES[mode === 'off' ? 'standard' : mode];
  const css = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  return `--rel-self:${css(p.self)};--rel-ally:${css(p.ally)};--rel-enemy:${css(p.enemy)}`;
};

/** Whether fighters get a coloured outline as well as the foot ring. */
const BODY_RIM = false;

/** Rim width. Skinned bodies push in bind-space metres; the procedural rig's parts in their own units. */
const SKINNED_RIM = 0.026;
const RIGID_RIM = 0.03;

const rimMaterial = (color: number, width: number, key: string): THREE.MeshBasicMaterial => {
  const mat = new THREE.MeshBasicMaterial({
    color, side: THREE.BackSide, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false, fog: false,
  });
  // Inverted hull: the back faces, pushed out along the normal before skinning, peek out around the silhouette.
  mat.onBeforeCompile = (shader) => {
    // Wider with distance, so a fighter across the deck keeps a readable outline (roughly constant on screen).
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
float auraDist = -(modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z;
transformed += normal * ${width.toFixed(4)} * clamp(auraDist / 7.0, 1.0, 2.6);`);
  };
  mat.customProgramCacheKey = () => `chi-team-rim-${key}`;
  return mat;
};

/**
 * The relation look on one fighter. Owned by `FighterView`; the match view
 * only calls `setRelation`. The body can be swapped for the skinned character
 * after assets load, so new meshes are picked up on a slow rescan.
 */
export class TeamAura {
  private relation: Relation = 'none';
  private readonly ring: THREE.Group;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly discMat: THREE.MeshBasicMaterial;
  private skinnedMat: THREE.MeshBasicMaterial | null = null;
  private rigidMat: THREE.MeshBasicMaterial | null = null;
  private readonly rims: THREE.Mesh[] = [];
  private readonly done = new WeakSet<THREE.Object3D>();
  private scanIn = 0;

  constructor(group: THREE.Group, private readonly body: THREE.Object3D) {
    this.ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false });
    this.discMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.06, depthWrite: false, toneMapped: false });
    const ringGeo = new THREE.RingGeometry(0.52, 0.58, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const discGeo = new THREE.CircleGeometry(0.5, 48);
    discGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Group();
    this.ring.add(new THREE.Mesh(discGeo, this.discMat), new THREE.Mesh(ringGeo, this.ringMat));
    this.ring.renderOrder = 1;
    this.ring.visible = false;
    this.ring.userData.teamAura = true;
    group.add(this.ring);
  }

  /** Sets who this fighter is to the viewer, in the palette from Settings. */
  setRelation(rel: Relation, mode = teamHighlight()): void {
    this.relation = rel;
    const color = relationHex(rel, mode);
    this.ring.visible = color !== null;
    for (const r of this.rims) r.visible = color !== null;
    if (color === null) return;
    this.ringMat.color.setHex(color);
    this.discMat.color.setHex(color);
    this.ring.scale.setScalar(rel === 'self' ? 1.12 : 1);
    this.skinnedMat?.color.setHex(color);
    this.rigidMat?.color.setHex(color);
    this.scanIn = 0;
  }

  /** Per frame: keeps the ring on the deck and outlines any body part that appeared since the last scan. */
  update(y: number): void {
    if (!this.ring.visible) return;
    this.ring.position.y = y + 0.025;
    // The body outline is off: an inverted hull on every part (hair, sashes,
    // inner layers) poked through the clothes as odd coloured patches and
    // swamped the art. The foot ring and the name plates carry the read.
    if (!BODY_RIM) return;
    if (--this.scanIn > 0) return;
    this.scanIn = 30;
    this.scan();
  }

  private scan(): void {
    const color = relationHex(this.relation) ?? 0xffffff;
    const found: THREE.Mesh[] = [];
    this.body.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.teamAura || this.done.has(o)) return;
      const mat = o.material as THREE.Material;
      // Ink lines and other inverted hulls are already outlines; tiny parts (eyes) would only add noise.
      if (Array.isArray(o.material) || mat.side === THREE.BackSide || mat.transparent) return;
      found.push(o);
    });
    for (const m of found) {
      this.done.add(m);
      let rim: THREE.Mesh;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
        const s = m as THREE.SkinnedMesh;
        this.skinnedMat ??= rimMaterial(color, SKINNED_RIM, 'skinned');
        const sk = new THREE.SkinnedMesh(s.geometry, this.skinnedMat);
        sk.bind(s.skeleton, s.bindMatrix);
        sk.position.copy(s.position); sk.quaternion.copy(s.quaternion); sk.scale.copy(s.scale);
        s.parent?.add(sk);
        rim = sk;
      } else {
        this.rigidMat ??= rimMaterial(color, RIGID_RIM, 'rigid');
        rim = new THREE.Mesh(m.geometry, this.rigidMat);
        m.add(rim);
      }
      rim.frustumCulled = false;
      rim.castShadow = false;
      rim.receiveShadow = false;
      rim.userData.teamAura = true;
      rim.userData.shared = true;
      this.rims.push(rim);
    }
  }

  dispose(): void {
    for (const r of this.rims) r.parent?.remove(r);
    this.rims.length = 0;
    this.ring.parent?.remove(this.ring);
    this.ring.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.ringMat.dispose();
    this.discMat.dispose();
    this.skinnedMat?.dispose();
    this.rigidMat?.dispose();
  }
}
