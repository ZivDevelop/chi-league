/**
 * SKINNED CHARACTERS.
 *
 * Each fighter is a skinned body (Quaternius Universal Base Characters, CC0)
 * on a 65-bone humanoid skeleton. The motion comes from two sources:
 *
 * 1. CLIP mode. Motion-captured clips (Quaternius Universal Animation Library
 *    1 and 2, CC0) play through an AnimationMixer: idle, walk, jog and sprint
 *    are blended by speed and phase-locked to the distance actually travelled,
 *    so the feet do not skate. Air, landing, hit reactions, knockdowns and
 *    get-ups are clips too.
 *
 * 2. POSE mode. Every bending move is authored as poses on the 11-joint
 *    procedural rig (./poses), and the hitboxes are timed to those poses. The
 *    procedural rig still runs, invisibly, as a driver skeleton. Its joints are
 *    retargeted onto the humanoid bones: torso by rotation delta, limbs with a
 *    one-off swing calibration (a T-pose arm onto a hanging arm).
 *
 * The two are blended per bone: legs can keep jogging under a cast while the
 * arms throw the move. A short crossfade hides every switch.
 *
 * The final pose is solved in `finalize`, which runs once per frame just
 * before rendering (see `flushSkins`), after any cinematic has bent the driver.
 */
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { ElementId } from '@/data/elements';
import type { Rig } from './rig';

const MODEL_URL = `${import.meta.env.BASE_URL}models/`;
const HAIR_FILES = ['hair_buzzed', 'hair_buzzedfemale', 'hair_long', 'hair_simpleparted', 'hair_buns', 'hair_beard', 'eyebrows_regular', 'eyebrows_female'] as const;
type HairFile = (typeof HAIR_FILES)[number];

interface Assets {
  body: Record<'m' | 'f', GLTF>;
  hair: Record<HairFile, GLTF>;
  clips: Map<string, THREE.AnimationClip>;
  tex: Record<'m' | 'f' | 'eye', THREE.Texture>;
  /** Mean skin colour of each body texture (linear), so a skin tone can replace it. */
  texMean: Record<'m' | 'f', THREE.Color>;
}

let assets: Assets | null = null;
let loading: Promise<void> | null = null;

/** The classic procedural rig stays available as a fallback: localStorage chi.classicRig = '1'. */
export const skinnedEnabled = (): boolean => {
  try { return localStorage.getItem('chi.classicRig') !== '1'; } catch { return true; }
};

/** Mean colour of the lit skin in a body texture, read once from a small canvas. */
const meanSkin = (image: CanvasImageSource & { width: number; height: number }): THREE.Color => {
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return new THREE.Color(0.5, 0.25, 0.15);
  ctx.drawImage(image, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255;
    if (lum < 0.3) continue; // underwear bands and shadowed seams
    r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
  }
  n = Math.max(1, n);
  return new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace);
};

/** Starts loading the bodies, hair and clips once. Fighters use them as soon as they arrive. */
export function requestSkinnedAssets(): void {
  if (loading || !skinnedEnabled()) return;
  const loader = new GLTFLoader();
  const textures = new THREE.TextureLoader();
  const glb = (name: string) => loader.loadAsync(`${MODEL_URL}${name}.glb`);
  const tex = (name: string) => textures.loadAsync(`${MODEL_URL}${name}`).then((t) => {
    t.flipY = false; // glTF UV convention
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
  loading = Promise.all([glb('male'), glb('female'), glb('anims'), Promise.all(HAIR_FILES.map(glb)),
    tex('male_base.jpg'), tex('female_base.jpg'), tex('eye.jpg')])
    .then(([m, f, anims, hairs, tm, tf, te]) => {
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of anims.animations) clips.set(c.name, c);
      const hair = {} as Record<HairFile, GLTF>;
      HAIR_FILES.forEach((name, i) => { hair[name] = hairs[i]; });
      assets = {
        body: { m, f }, hair, clips, tex: { m: tm, f: tf, eye: te },
        texMean: { m: meanSkin(tm.image as HTMLImageElement), f: meanSkin(tf.image as HTMLImageElement) },
      };
    })
    .catch((e) => { console.warn('Skinned characters unavailable; using the classic rig.', e); });
}

export const skinnedReady = (): boolean => assets !== null;

/** Every live skinned body, solved together right before the frame renders. */
const live = new Set<SkinnedBody>();
export const flushSkins = (): void => { for (const s of live) s.finalize(); };

// ------------------------------------------------------------------ look --

export interface SkinLook {
  female: boolean;
  /** 0..1 height variation seed. */
  build: number;
  skin: number;
  hair: number;
  /** Portrait hair style: 0 none, 1 topknot, 2 long, 3 short, 4 bald, 5 bun. */
  style: number;
  beard: boolean;
  shirt: number;
  pants: number;
  trim: number;
  wrap: number;
  element: ElementId;
  elementColor: number;
}

/** Element silhouettes: how the kit is cut, before any gear is hung on it. */
const CUT: Record<ElementId, { sleeve: number; pantsEnd: 'ankle' | 'shin'; wraps: number }> = {
  fire: { sleeve: 0, pantsEnd: 'ankle', wraps: 1 },
  water: { sleeve: 0.34, pantsEnd: 'shin', wraps: 1 },
  earth: { sleeve: 0.3, pantsEnd: 'ankle', wraps: 0 },
  air: { sleeve: 0.78, pantsEnd: 'ankle', wraps: 0 },
};

interface Landmarks {
  waist: number; chest: number; neck: number; emblem: number; knee: number; ankle: number;
  armX: number; elbowX: number; wristX: number; armY: number; hipX: number; side: number;
}

/**
 * The kit is painted onto the skin in the body's bind pose (a T-pose, metres,
 * y up), so every cut follows real anatomy: a jersey with side panels in the
 * trim colour, an element emblem on the chest, a belt, trousers with a side
 * stripe, wraps and shoes. The texture's own shading (muscle, folds) carries
 * through the cloth so it reads as a fitted league kit, not flat paint.
 */
const kitMaterial = (map: THREE.Texture, mean: THREE.Color, look: SkinLook, mark: Landmarks): THREE.MeshStandardMaterial => {
  const cut = CUT[look.element];
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.72, metalness: 0 });
  const uniforms = {
    uSkin: { value: new THREE.Color(look.skin) },
    uMean: { value: mean.clone() },
    uShirt: { value: new THREE.Color(look.shirt) },
    uPants: { value: new THREE.Color(look.pants) },
    uTrim: { value: new THREE.Color(look.trim) },
    uAccent: { value: new THREE.Color(look.elementColor) },
    uWrap: { value: new THREE.Color(look.wrap) },
    uShoe: { value: new THREE.Color(0x17161c) },
    uRim: { value: new THREE.Color(look.elementColor).lerp(new THREE.Color(0xffffff), 0.5).multiplyScalar(0.16) },
    uSleeve: { value: cut.sleeve },
    uWraps: { value: cut.wraps },
    uWaist: { value: mark.waist },
    uNeck: { value: mark.neck },
    uEmblem: { value: mark.emblem },
    uPantsEnd: { value: cut.pantsEnd === 'ankle' ? mark.ankle + 0.03 : mark.knee * 0.55 + mark.ankle * 0.45 },
    uAnkle: { value: mark.ankle },
    uArmX: { value: mark.armX },
    uWristX: { value: mark.wristX },
    uArmY: { value: mark.armY },
    uHipX: { value: mark.hipX },
    uSide: { value: mark.side },
  };
  mat.userData.kit = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBind;
uniform vec3 uSkin, uMean, uShirt, uPants, uTrim, uAccent, uWrap, uShoe, uRim;
uniform float uSleeve, uWraps, uWaist, uNeck, uEmblem, uPantsEnd, uAnkle, uArmX, uWristX, uArmY, uHipX, uSide;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 bp = vBind;
  float ax = abs(bp.x);
  vec3 tex = diffuseColor.rgb;
  vec3 skin = uSkin * clamp(tex / max(uMean, vec3(0.02)), vec3(0.45), vec3(1.6));
  float rel = dot(tex, vec3(0.299, 0.587, 0.114)) / max(dot(uMean, vec3(0.299, 0.587, 0.114)), 0.02);
  bool arm = ax > uArmX && bp.y > uArmY - 0.2;
  float along = arm ? (ax - uArmX) / max(uWristX - uArmX, 0.05) : 0.0;
  float cloth = 0.0;
  vec3 kit = uShirt;
  // Jersey: V-neck at the front, trim-coloured side panels.
  float neckline = uNeck - (bp.z > 0.0 ? max(0.0, 0.075 - ax) * 1.4 : 0.0);
  if (!arm && bp.y > uWaist && bp.y < neckline) { cloth = 1.0; kit = ax > uSide ? uTrim : uShirt; }
  if (arm && along < uSleeve) { cloth = 1.0; kit = (uSleeve - along) < 0.07 ? uTrim : uShirt; }
  // Trousers with a stripe down the outside of each leg.
  if (!arm && bp.y <= uWaist && bp.y > uPantsEnd) { cloth = 1.0; kit = ax > uHipX + 0.075 ? uTrim : uPants; }
  if (!arm && bp.y <= uWaist && bp.y > uPantsEnd && bp.y < uPantsEnd + 0.03) { kit = uTrim; }
  // Element belt and chest emblem (a ring with a solid core).
  if (!arm && abs(bp.y - uWaist) < 0.032) { cloth = 1.0; kit = uAccent; }
  float em = length(vec2(bp.x, bp.y - uEmblem));
  if (!arm && bp.z > 0.02 && bp.y > uWaist && (em < 0.022 || abs(em - 0.04) < 0.006)) { cloth = 1.0; kit = uAccent; }
  // Hand wraps and shin wraps.
  if (uWraps > 0.5 && arm && along > 0.8 && along < 1.04) { cloth = 1.0; kit = uWrap; }
  if (uWraps > 0.5 && !arm && bp.y < uPantsEnd && bp.y > uAnkle) { cloth = 1.0; kit = uWrap * (0.85 + 0.15 * step(0.5, fract(bp.y * 38.0))); }
  if (bp.y < uAnkle) { cloth = 1.0; kit = uShoe; }
  float shade = clamp(mix(1.0, rel, 0.55), 0.55, 1.3);
  diffuseColor.rgb = mix(skin, kit * shade, cloth);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  totalEmissiveRadiance += uRim * rim * rim * rim;
}`);
  };
  mat.customProgramCacheKey = () => 'chi-kit';
  return mat;
};

// ------------------------------------------------------------ the body --

type Joint = 'hips' | 'spine' | 'neck' | 'shoulderL' | 'shoulderR' | 'elbowL' | 'elbowR' | 'hipL' | 'hipR' | 'kneeL' | 'kneeR';

interface Drive {
  joint: Joint;
  /** Blend from this joint's delta toward `joint` by `t` (spreads one proc spine over three bones). */
  from?: Joint;
  t?: number;
  /** One-off swing from the T-pose onto the driver's rest direction. */
  swing: THREE.Quaternion;
  upper: boolean;
}

export interface SkinDrive {
  dt: number;
  state: string;
  grounded: boolean;
  falling: boolean;
  vy: number;
  /** Velocity in the body's own frame (x right, z back: the body faces -Z). */
  vx: number;
  vz: number;
  hitWeight: number;
  /** Pose-mode weights wanted for the upper and lower body. */
  upper: number;
  lower: number;
  /** Skip the crossfade into pose mode (cinematics, studio moves). */
  snap: boolean;
  /** Body-frame height of the deck under the feet, or null when the feet should not be planted. */
  ground: number | null;
  flinchForward: number;
  flinchSide: number;
}

const LOCO = ['Idle', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'] as const;
/** Distance covered per cycle of each locomotion clip, in deck units. */
const CYCLE: Record<(typeof LOCO)[number], number> = { Idle: 1, Walk_Loop: 1.9, Jog_Fwd_Loop: 3.3, Sprint_Loop: 4.9 };
const IDLE_CLIP = 'Sword_Idle';
const ONE_SHOT = ['Jump_Loop', 'Jump_Land', 'Hit_Chest', 'Hit_Head', 'Hit_Knockback', 'Death01', 'LayToIdle', 'Roll', 'Dance_Loop', 'Yes', 'Idle_FoldArms_Loop', 'NinjaJump_Idle_Loop'] as const;
type Base = 'loco' | 'air' | 'land' | 'hit' | 'down' | 'getup' | 'celebrate';

const smoothstep = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const UP = new THREE.Vector3(0, 1, 0);

export class SkinnedBody {
  /** Hangs under the driver's body group, so jumps, flips and squash carry over. */
  readonly container = new THREE.Group();
  readonly materials: THREE.MeshStandardMaterial[] = [];
  /** Sockets that sit where the driver's joints sit, in the driver's own frame. */
  readonly anchors: Record<'neck' | 'spine' | 'handL' | 'handR', THREE.Object3D>;

  private readonly scale: number;
  private readonly bones: THREE.Bone[] = [];
  private readonly parent: number[] = [];
  private readonly byName = new Map<string, number>();
  private readonly baseQ: THREE.Quaternion[] = [];
  private readonly basePos: THREE.Vector3[] = [];
  private readonly restBodyQ: THREE.Quaternion[] = [];
  private readonly restBodyPos: THREE.Vector3[] = [];
  private readonly drives: (Drive | undefined)[] = [];
  private readonly clipQ: THREE.Quaternion[] = [];
  private readonly clipPelvis = new THREE.Vector3();
  private readonly wq: THREE.Quaternion[] = [];
  private readonly wp: THREE.Vector3[] = [];
  private readonly pre: (THREE.Quaternion | undefined)[] = [];
  private readonly pelvis: number;
  private readonly root: number;
  private readonly head: number;
  private readonly feet: number[];
  private readonly footRestY: number[];
  private readonly panels: { mesh: THREE.Object3D; thighs: [number, number, number, number]; sign: number }[] = [];
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly hipsRest: THREE.Vector3;

  private drive: SkinDrive | null = null;
  private pendingDt = 0;
  private wUpper = 0;
  private wLower = 0;
  private phase = 0;
  private yaw = 0;
  private speed = 0;
  private base: Base = 'loco';
  private baseSince = 0;
  private lastState = '';
  private wasGrounded = true;
  private hitFlip = false;
  private celebrateClip = '';
  private readonly headPrev = new THREE.Quaternion();
  private headPrevValid = false;
  /** Set for one frame by the view: hides the head (first-person cam) or shrinks it away. */
  headScale = 1;
  /** Set for one frame by the view: a cinematic or studio move owns the whole body. */
  force = false;

  constructor(private readonly rig: Rig, look: SkinLook, hipsRest: THREE.Vector3) {
    const a = assets!;
    this.hipsRest = hipsRest.clone();
    const src = look.female ? a.body.f : a.body.m;
    const model = cloneSkinned(src.scene) as THREE.Group;
    this.container.add(model);
    this.container.rotation.y = Math.PI; // the bodies face +Z, the driver faces -Z
    rig.body.add(this.container);

    // Bones, parent-first, with their fixed (non-bone) frame for roots.
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      if (!(o as THREE.Bone).isBone) return;
      const bone = o as THREE.Bone;
      this.byName.set(bone.name, this.bones.length);
      this.bones.push(bone);
    });
    for (const b of this.bones) this.parent.push(b.parent && this.byName.has(b.parent.name) ? this.byName.get(b.parent.name)! : -1);
    const idx = (name: string) => { const i = this.byName.get(name); if (i === undefined) throw new Error(`missing bone ${name}`); return i; };
    this.pelvis = idx('pelvis');
    this.root = idx('root');
    this.head = idx('Head');

    // Native rest pose: world transforms in the model's own frame (metres, facing +Z).
    const nativeQ = this.bones.map(() => new THREE.Quaternion());
    const nativeP = this.bones.map(() => new THREE.Vector3());
    const fixedQ = this.bones.map(() => new THREE.Quaternion());
    const fixedP = this.bones.map(() => new THREE.Vector3());
    const tmpS = new THREE.Vector3();
    this.bones.forEach((b, i) => {
      const p = this.parent[i];
      if (p < 0) {
        b.parent!.matrixWorld.decompose(fixedP[i], fixedQ[i], tmpS);
        // model.matrixWorld is identity here; keep the generic path anyway.
        nativeQ[i].copy(fixedQ[i]).multiply(b.quaternion);
        nativeP[i].copy(b.position).applyQuaternion(fixedQ[i]).add(fixedP[i]);
      } else {
        nativeQ[i].copy(nativeQ[p]).multiply(b.quaternion);
        nativeP[i].copy(b.position).applyQuaternion(nativeQ[p]).add(nativeP[p]);
      }
    });

    // Scale so the pelvis sits at the driver's hip height, then vary height a little.
    const pelvisY = nativeP[this.pelvis].y;
    this.scale = (hipsRest.y / pelvisY) * (0.97 + look.build * 0.06);
    this.container.scale.setScalar(this.scale);
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);
    this.bones.forEach((_, i) => {
      this.restBodyQ.push(turn.clone().multiply(nativeQ[i]));
      this.restBodyPos.push(nativeP[i].clone().multiplyScalar(this.scale).applyQuaternion(turn));
      this.baseQ.push(turn.clone().multiply(fixedQ[i]));
      this.basePos.push(fixedP[i].clone().multiplyScalar(this.scale).applyQuaternion(turn));
      this.clipQ.push(this.bones[i].quaternion.clone());
      this.wq.push(new THREE.Quaternion());
      this.wp.push(new THREE.Vector3());
      this.pre.push(undefined);
      this.drives.push(undefined);
    });
    this.clipPelvis.copy(this.bones[this.pelvis].position);
    this.restPelvisLocal.copy(this.bones[this.pelvis].position);
    this.restRootLocal.copy(this.bones[this.root].position);

    // Which humanoid side is the driver's L? The driver's L shoulder sits at +X.
    const lIsL = this.restBodyPos[idx('upperarm_l')].x > 0;
    const side = (s: 'L' | 'R') => ((s === 'L') === lIsL ? 'l' : 'r');
    const swing = (bone: string, child: string, to: THREE.Vector3) => {
      const from = this.restBodyPos[idx(child)].clone().sub(this.restBodyPos[idx(bone)]).normalize();
      return new THREE.Quaternion().setFromUnitVectors(from, to.clone().normalize());
    };
    const none = new THREE.Quaternion();
    const down = new THREE.Vector3(0, -1, 0);
    const shin = new THREE.Vector3(0, -0.46, -0.05);
    const set = (bone: string, d: Drive) => { this.drives[idx(bone)] = d; };
    set('pelvis', { joint: 'hips', swing: none, upper: false });
    set('spine_01', { joint: 'spine', from: 'hips', t: 0.34, swing: none, upper: true });
    set('spine_02', { joint: 'spine', from: 'hips', t: 0.67, swing: none, upper: true });
    set('spine_03', { joint: 'spine', swing: none, upper: true });
    set('neck_01', { joint: 'neck', from: 'spine', t: 0.5, swing: none, upper: true });
    set('Head', { joint: 'neck', swing: none, upper: true });
    for (const s of ['L', 'R'] as const) {
      const h = side(s);
      const upperSwing = swing(`upperarm_${h}`, `lowerarm_${h}`, down);
      const lowerSwing = swing(`lowerarm_${h}`, `hand_${h}`, down);
      set(`upperarm_${h}`, { joint: `shoulder${s}`, swing: upperSwing, upper: true });
      set(`lowerarm_${h}`, { joint: `elbow${s}`, swing: lowerSwing, upper: true });
      set(`hand_${h}`, { joint: `elbow${s}`, swing: lowerSwing, upper: true });
      const thighSwing = swing(`thigh_${h}`, `calf_${h}`, down);
      const calfSwing = swing(`calf_${h}`, `foot_${h}`, shin);
      set(`thigh_${h}`, { joint: `hip${s}`, swing: thighSwing, upper: false });
      set(`calf_${h}`, { joint: `knee${s}`, swing: calfSwing, upper: false });
      set(`foot_${h}`, { joint: `knee${s}`, swing: calfSwing, upper: false });
    }
    this.feet = ['foot_l', 'foot_r', 'ball_l', 'ball_r'].map(idx);
    this.footRestY = this.feet.map((i) => this.restBodyPos[i].y);

    // Landmarks for the painted kit, from the native rest skeleton.
    const n = (name: string) => nativeP[idx(name)];
    const mark: Landmarks = {
      waist: n('pelvis').y + 0.075,
      chest: n('spine_03').y,
      neck: n('neck_01').y + 0.005,
      emblem: n('spine_03').y + 0.02,
      knee: n('calf_l').y,
      ankle: n('foot_l').y + 0.01,
      armX: Math.abs(n('upperarm_l').x) + 0.02,
      elbowX: Math.abs(n('lowerarm_l').x),
      wristX: Math.abs(n('hand_l').x),
      armY: n('upperarm_l').y,
      hipX: Math.abs(n('thigh_l').x),
      side: Math.abs(n('upperarm_l').x) * 0.72,
    };

    // Materials: painted kit on the body, real eyes, tinted hair.
    const kit = kitMaterial(look.female ? a.tex.f : a.tex.m, look.female ? a.texMean.f : a.texMean.m, look, mark);
    const eyes = new THREE.MeshStandardMaterial({ map: a.tex.eye, roughness: 0.25 });
    const hairColor = new THREE.Color(look.hair);
    const hair = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.85, side: THREE.DoubleSide });
    const brows = new THREE.MeshStandardMaterial({ color: hairColor.clone().multiplyScalar(0.6), roughness: 0.9, side: THREE.DoubleSide });
    this.materials.push(kit, eyes, hair, brows);
    let bodyMesh: THREE.SkinnedMesh | null = null;
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      const name = (m.material as THREE.Material).name;
      m.material = /eye/i.test(name) ? eyes : /hair/i.test(name) ? brows : kit;
      if (m.material === kit) bodyMesh = m;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.userData.shared = true;
    });
    const bindHair = (file: HairFile, material: THREE.Material) => {
      let srcMesh: THREE.SkinnedMesh | null = null;
      a.hair[file].scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !srcMesh) srcMesh = o as THREE.SkinnedMesh; });
      const from = srcMesh as THREE.SkinnedMesh | null;
      if (!from || !bodyMesh) return;
      const bones = from.skeleton.bones.map((b) => this.bones[this.byName.get(b.name) ?? -1]);
      if (bones.some((b) => !b)) return;
      const mesh = new THREE.SkinnedMesh(from.geometry, material);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.shared = true;
      (bodyMesh as THREE.SkinnedMesh).parent!.add(mesh);
      mesh.bind(new THREE.Skeleton(bones, from.skeleton.boneInverses), from.bindMatrix);
    };
    bindHair(look.female ? 'eyebrows_female' : 'eyebrows_regular', brows);
    const style = look.style;
    const hairFile: HairFile | null = style === 4 ? null
      : style === 2 ? 'hair_long'
        : style === 5 || style === 1 ? 'hair_buns'
          : style === 3 ? 'hair_simpleparted'
            : look.female ? 'hair_buzzedfemale' : 'hair_buzzed';
    if (hairFile) bindHair(hairFile, hair);
    if (look.beard && !look.female) bindHair('hair_beard', hair);

    // Element gear: hard silhouettes the painted kit cannot give.
    this.buildGear(look, mark, idx, side);

    // Sockets for effects, flair and cameras, placed where the driver's joints are.
    const socket = (bone: string, bodyPos: THREE.Vector3) => {
      const i = idx(bone);
      const holder = new THREE.Object3D();
      // In the bone's frame: undo the bone's rest rotation, so the socket's axes match the driver's.
      holder.quaternion.copy(this.restBodyQ[i]).invert();
      holder.position.copy(bodyPos).sub(this.restBodyPos[i]).applyQuaternion(holder.quaternion).divideScalar(this.scale);
      holder.scale.setScalar(1 / this.scale);
      this.bones[i].add(holder);
      return holder;
    };
    const neckRest = this.restBodyPos[this.head].clone();
    const palm = (s: 'L' | 'R') => {
      const h = side(s);
      const p = this.restBodyPos[idx(`hand_${h}`)].clone();
      const out = p.clone().sub(this.restBodyPos[idx(`lowerarm_${h}`)]).normalize();
      return socket(`hand_${h}`, p.addScaledVector(out, 0.08 * this.scale));
    };
    this.anchors = {
      neck: socket('Head', neckRest),
      spine: socket('spine_03', new THREE.Vector3(0, hipsRest.y, 0)),
      handL: palm('L'),
      handR: palm('R'),
    };

    // Clips.
    this.mixer = new THREE.AnimationMixer(model);
    const clip = (name: string) => a.clips.get(name === 'Idle' ? IDLE_CLIP : name);
    for (const name of [...LOCO, ...ONE_SHOT]) {
      const c = clip(name);
      if (!c) continue;
      const action = this.mixer.clipAction(c);
      if (!LOCO.includes(name as (typeof LOCO)[number]) || name === 'Idle') {
        const looping = name === 'Idle' || /_Loop$/.test(name);
        action.setLoop(looping ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        action.clampWhenFinished = !looping;
      } else action.timeScale = 0; // driven by distance travelled
      action.enabled = true;
      action.setEffectiveWeight(name === 'Idle' ? 1 : 0);
      action.play();
      this.actions.set(name, action);
    }
    live.add(this);
  }

  /** Hard gear per element, hung on bones and authored in the model's own rest frame. */
  private buildGear(look: SkinLook, mark: Landmarks, idx: (n: string) => number, side: (s: 'L' | 'R') => 'l' | 'r'): void {
    const accent = new THREE.MeshStandardMaterial({ color: look.elementColor, roughness: 0.55, side: THREE.DoubleSide });
    const trim = new THREE.MeshStandardMaterial({ color: look.trim, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide });
    const shirt = new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.8, side: THREE.DoubleSide });
    const plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.elementColor).lerp(new THREE.Color(0x6b6156), 0.6), roughness: 0.7, metalness: 0.15, side: THREE.DoubleSide });
    this.materials.push(accent, trim, shirt, plate);
    // A holder whose frame is the model's native rest frame, riding a bone.
    const hang = (bone: string) => {
      const i = idx(bone);
      const holder = new THREE.Group();
      const inv = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI).invert().multiply(this.restBodyQ[i]).invert();
      holder.quaternion.copy(inv);
      const nativePos = this.restBodyPos[i].clone().applyAxisAngle(UP, -Math.PI).divideScalar(this.scale);
      holder.position.copy(nativePos).negate().applyQuaternion(inv);
      this.bones[i].add(holder);
      return holder;
    };
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; };
    const waist = mark.waist;
    const pelvisHolder = hang('pelvis');
    // Every element wears a cinched belt; its colour is the element's.
    const belt = mesh(new THREE.TorusGeometry(1, 0.16, 6, 28), accent);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(0.158, 0.118, 0.17);
    belt.position.set(0, waist, -0.008);
    pelvisHolder.add(belt);
    const knot = mesh(new THREE.SphereGeometry(0.03, 10, 8), accent);
    knot.position.set(0.07, waist, 0.11);
    knot.scale.set(1.2, 0.9, 0.7);
    pelvisHolder.add(knot);
    // Sash tails (fire, water) and tabard panels (air) swing with the thighs.
    const panel = (w: number, len: number, x: number, z: number, mat: THREE.Material, sign: number, tilt = 0) => {
      const g = new THREE.PlaneGeometry(w, len, 1, 4);
      g.translate(0, -len / 2, 0);
      const pivot = new THREE.Group();
      pivot.position.set(x, waist - 0.01, z);
      pivot.rotation.z = tilt;
      const m = mesh(g, mat);
      pivot.add(m);
      pelvisHolder.add(pivot);
      const l = side('L'), r = side('R');
      this.panels.push({ mesh: m, thighs: [idx(`thigh_${l}`), idx(`calf_${l}`), idx(`thigh_${r}`), idx(`calf_${r}`)], sign });
    };
    if (look.element === 'fire') {
      panel(0.05, 0.3, 0.09, 0.1, accent, 1, 0.12);
      panel(0.045, 0.24, 0.115, 0.085, accent, 1, 0.22);
    } else if (look.element === 'water') {
      panel(0.06, 0.48, 0.12, 0.05, accent, 1, 0.05);
      panel(0.05, 0.42, 0.135, 0.0, trim, 1, 0.1);
    } else if (look.element === 'air') {
      panel(0.2, 0.42, 0, 0.125, shirt, 1);
      panel(0.2, 0.42, 0, -0.12, shirt, -1);
      const mantle = mesh(new THREE.TorusGeometry(1, 0.22, 6, 24), trim);
      const neckHolder = hang('spine_03');
      mantle.rotation.x = Math.PI / 2;
      mantle.scale.set(0.12, 0.1, 0.16);
      mantle.position.set(0, mark.neck - 0.035, -0.01);
      neckHolder.add(mantle);
    } else if (look.element === 'earth') {
      for (const s of ['L', 'R'] as const) {
        const h = side(s);
        const fore = hang(`lowerarm_${h}`);
        const wx = this.restBodyPos[idx(`hand_${h}`)].clone().applyAxisAngle(UP, -Math.PI).x / this.scale;
        const bracer = mesh(new THREE.CylinderGeometry(0.046, 0.04, 0.13, 12, 1, true), plate);
        bracer.rotation.z = Math.PI / 2;
        bracer.position.set(wx - Math.sign(wx) * 0.1, mark.armY, 0);
        fore.add(bracer);
      }
    }
  }

  /** Per-frame drive from the view: picks clips, advances the mixer and remembers the clip pose. */
  update(drive: SkinDrive): void {
    this.drive = drive;
    const dt = drive.dt;
    this.pendingDt += dt;
    const rate = (r: number) => 1 - Math.exp(-dt * r);
    const upTarget = drive.upper, lowTarget = drive.lower;
    if (drive.snap) { this.wUpper = upTarget; this.wLower = lowTarget; }
    else {
      // Into a move fast (the windup must read at once), out of it a touch slower.
      this.wUpper += (upTarget - this.wUpper) * rate(upTarget > this.wUpper ? 30 : 12);
      this.wLower += (lowTarget - this.wLower) * rate(lowTarget > this.wLower ? 30 : 12);
    }

    // Base layer.
    const st = drive.state;
    const planar = Math.hypot(drive.vx, drive.vz);
    this.speed += (planar - this.speed) * rate(14);
    let base: Base = 'loco';
    if (st === 'down') base = 'down';
    else if (st === 'stagger') base = 'hit';
    else if (this.celebrateClip) base = 'celebrate';
    else if (!drive.grounded) base = 'air';
    else if (this.base === 'down' || (this.base === 'getup' && this.baseSince < 0.9)) base = 'getup';
    else if (!this.wasGrounded || (this.base === 'land' && this.baseSince < 0.32)) base = this.speed < 3 ? 'land' : 'loco';
    this.wasGrounded = drive.grounded;
    if (base !== this.base || (st === 'stagger' && this.lastState !== 'stagger')) {
      this.enter(base, drive);
      this.base = base;
      this.baseSince = 0;
    }
    this.baseSince += dt;
    this.lastState = st;

    // Locomotion phase follows the ground actually covered.
    const fwd = -drive.vz, side = drive.vx;
    const moving = this.speed > 0.4;
    const heading = Math.atan2(side, fwd);
    const back = moving && Math.abs(heading) > 1.95;
    let yawTarget = moving ? -(back ? wrapAngle(heading - Math.PI) : heading) : 0;
    yawTarget = THREE.MathUtils.clamp(yawTarget, -1.15, 1.15);
    this.yaw += (yawTarget - this.yaw) * rate(10);
    const s = this.speed;
    const idle = 1 - smoothstep(0.25, 1.4, s);
    const walk = (1 - idle) * (1 - smoothstep(2.2, 3.6, s));
    const sprint = (1 - idle) * smoothstep(5.6, 7.4, s);
    const jog = Math.max(0, 1 - idle - walk - sprint);
    const cycle = walk * CYCLE.Walk_Loop + jog * CYCLE.Jog_Fwd_Loop + sprint * CYCLE.Sprint_Loop + idle * 3;
    this.phase += ((back ? -1 : 1) * s * dt) / cycle;
    this.phase -= Math.floor(this.phase);

    const weights: Record<string, number> = {};
    const loco = base === 'loco' ? 1 : base === 'land' ? 0.35 : 0;
    weights.Idle = loco * idle;
    weights.Walk_Loop = loco * walk;
    weights.Jog_Fwd_Loop = loco * jog;
    weights.Sprint_Loop = loco * sprint;
    const rest = 1 - loco;
    if (base === 'air') weights.Jump_Loop = rest;
    if (base === 'land') weights.Jump_Land = rest;
    if (base === 'hit') weights[this.hitClip(drive)] = rest;
    if (base === 'down') weights.Death01 = rest;
    if (base === 'getup') weights.LayToIdle = rest;
    if (base === 'celebrate') weights[this.celebrateClip] = rest;
    const k = rate(base === 'hit' || base === 'down' ? 22 : 11);
    for (const [name, action] of this.actions) {
      const w = action.getEffectiveWeight();
      action.setEffectiveWeight(w + ((weights[name] ?? 0) - w) * k);
      if (name !== 'Idle' && (LOCO as readonly string[]).includes(name)) action.time = this.phase * action.getClip().duration;
    }
    this.mixer.update(dt);

    // No root motion: the sim owns position. Keep the clip's height only.
    this.bones[this.root].position.copy(this.restRootLocal);
    const pelvis = this.bones[this.pelvis];
    // Pelvis local z is height (the root turns z-up into y-up); x and y are ground drift.
    pelvis.position.x = this.restPelvisLocal.x;
    pelvis.position.y = this.restPelvisLocal.y;
    this.clipPelvis.copy(pelvis.position);
    for (let i = 0; i < this.bones.length; i++) this.clipQ[i].copy(this.bones[i].quaternion);
  }

  private readonly restPelvisLocal = new THREE.Vector3();
  private readonly restRootLocal = new THREE.Vector3();

  private hitClip(drive: SkinDrive): string {
    if (drive.hitWeight > 0.62 || drive.falling) return 'Hit_Knockback';
    return this.hitFlip ? 'Hit_Head' : 'Hit_Chest';
  }

  private enter(base: Base, drive: SkinDrive): void {
    const restart = (name: string, timeScale = 1, at = 0) => {
      const a = this.actions.get(name);
      if (!a) return;
      a.reset();
      a.time = at;
      a.timeScale = timeScale;
      a.setEffectiveWeight(a.getEffectiveWeight());
      a.play();
    };
    if (base === 'hit') { this.hitFlip = !this.hitFlip; restart(this.hitClip(drive), 1.15); }
    if (base === 'down') restart('Death01', 1.35, 0.15);
    if (base === 'getup') restart('LayToIdle', 1.7, 0.1);
    if (base === 'land') restart('Jump_Land', 1.6, 0.12);
  }

  /** Victory and walk-out moments. Empty string returns to normal play. */
  celebrate(clip: '' | 'Dance_Loop' | 'Yes' | 'Idle_FoldArms_Loop'): void {
    if (clip === this.celebrateClip) return;
    this.celebrateClip = clip;
    if (clip) { const a = this.actions.get(clip); a?.reset(); a?.play(); }
  }

  /** Solves the final pose: clip pose, blended per bone toward the retargeted driver pose. */
  finalize(): void {
    const drive = this.drive;
    if (!drive) return;
    const rig = this.rig;
    const q = (o: THREE.Object3D) => o.quaternion;
    // Driver joint rotations in the body frame. At rest every joint is unrotated.
    const D: Record<Joint, THREE.Quaternion> = this.D;
    D.hips.copy(q(rig.hips));
    D.spine.copy(D.hips).multiply(q(rig.spine));
    D.neck.copy(D.spine).multiply(q(rig.neck));
    D.shoulderL.copy(D.spine).multiply(q(rig.shoulderL));
    D.shoulderR.copy(D.spine).multiply(q(rig.shoulderR));
    D.elbowL.copy(D.shoulderL).multiply(q(rig.elbowL));
    D.elbowR.copy(D.shoulderR).multiply(q(rig.elbowR));
    D.hipL.copy(D.hips).multiply(q(rig.hipL));
    D.hipR.copy(D.hips).multiply(q(rig.hipR));
    D.kneeL.copy(D.hipL).multiply(q(rig.kneeL));
    D.kneeR.copy(D.hipR).multiply(q(rig.kneeR));

    // Strafing: legs turn toward travel, the chest stays on the target.
    const yaw = this.force || this.wLower > 0.98 ? 0 : this.yaw * (1 - this.wLower);
    const pelvisPre = this.prePelvis.setFromAxisAngle(UP, yaw);
    this.pre[this.pelvis] = Math.abs(yaw) > 1e-3 ? pelvisPre : undefined;
    const counter = [0.4, 0.35, 0.25];
    ['spine_01', 'spine_02', 'spine_03'].forEach((name, k) => {
      const i = this.byName.get(name)!;
      this.preSpine[k].setFromAxisAngle(UP, -yaw * counter[k]);
      // Hit flinch: lean away from the blow, mostly through the upper back.
      if (drive.flinchForward || drive.flinchSide) {
        const share = [0.25, 0.4, 0.35][k];
        this.tmpQ2.setFromEuler(this.tmpE.set(-drive.flinchForward * share, 0, -drive.flinchSide * share));
        this.preSpine[k].multiply(this.tmpQ2);
      }
      this.pre[i] = Math.abs(yaw) > 1e-3 || drive.flinchForward || drive.flinchSide ? this.preSpine[k] : undefined;
    });

    const s = this.scale;
    const snapHead = this.force || drive.snap;
    const target = this.tmpQ, local = this.tmpQ3, inv = this.tmpQ4, lp = this.tmpV;
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i];
      const p = this.parent[i];
      const pq = p >= 0 ? this.wq[p] : this.baseQ[i];
      const pp = p >= 0 ? this.wp[p] : this.basePos[i];
      local.copy(this.clipQ[i]);
      const d = this.drives[i];
      const w = d ? (this.force ? 1 : d.upper ? this.wUpper : this.wLower) : 0;
      if (d && w > 1e-3) {
        if (d.from) target.copy(D[d.from]).slerp(D[d.joint], d.t ?? 1); else target.copy(D[d.joint]);
        target.multiply(d.swing).multiply(this.restBodyQ[i]);
        inv.copy(pq).invert();
        local.slerp(inv.multiply(target), w);
      }
      const pre = this.pre[i];
      if (pre) {
        // A body-frame rotation applied about this bone: local' = pq^-1 * pre * pq * local
        inv.copy(pq).invert();
        target.copy(pq).premultiply(pre);
        local.premultiply(inv.multiply(target));
      }
      if (i === this.head) {
        // Secondary motion: the head trails the body a few frames, so hits and turns snap the neck.
        const dt = this.pendingDt;
        if (this.headPrevValid && !snapHead) {
          if (dt > 0) this.headPrev.slerp(local, 1 - Math.exp(-dt * 16));
          local.copy(this.headPrev);
        } else this.headPrev.copy(local);
        this.headPrevValid = true;
      }
      b.quaternion.copy(local);
      if (i === this.pelvis) {
        lp.copy(this.clipPelvis);
        if (this.force || this.wLower > 1e-3) {
          // Driver hips offset from rest, in the parent's frame.
          this.tmpV2.copy(rig.hips.position).sub(this.hipsRest).add(this.restBodyPos[i]).sub(pp);
          this.tmpV2.applyQuaternion(inv.copy(pq).invert()).divideScalar(s);
          lp.lerp(this.tmpV2, this.force ? 1 : this.wLower);
        }
        b.position.copy(lp);
      }
      this.wq[i].copy(pq).multiply(local);
      this.wp[i].copy(b.position).multiplyScalar(s).applyQuaternion(pq).add(pp);
    }
    this.pendingDt = 0;
    const headBone = this.bones[this.head];
    headBone.scale.setScalar(Math.max(0.001, this.headScale));

    // Plant the feet: the lowest sole goes to the deck.
    let lift = 0;
    if (drive.ground !== null) {
      let sole = Infinity;
      this.feet.forEach((f, k) => { sole = Math.min(sole, this.wp[f].y - this.footRestY[k]); });
      lift = drive.ground - sole;
    }
    this.container.position.y = lift;

    // Tabard and sash panels follow the thighs so they never vanish into a leg.
    for (const panel of this.panels) {
      const [tl, cl, tr, cr] = panel.thighs;
      const reach = (t: number, c: number) => {
        const dir = this.tmpV.copy(this.wp[c]).sub(this.wp[t]);
        return Math.atan2(-dir.z, -dir.y); // forward is -Z in the body frame
      };
      const fwd = Math.max(reach(tl, cl), reach(tr, cr));
      const backward = Math.min(reach(tl, cl), reach(tr, cr));
      const swing = panel.sign > 0 ? Math.max(0, fwd) : Math.min(0, backward);
      panel.mesh.rotation.x = -swing * 0.9;
    }
  }

  private readonly D: Record<Joint, THREE.Quaternion> = {
    hips: new THREE.Quaternion(), spine: new THREE.Quaternion(), neck: new THREE.Quaternion(),
    shoulderL: new THREE.Quaternion(), shoulderR: new THREE.Quaternion(), elbowL: new THREE.Quaternion(), elbowR: new THREE.Quaternion(),
    hipL: new THREE.Quaternion(), hipR: new THREE.Quaternion(), kneeL: new THREE.Quaternion(), kneeR: new THREE.Quaternion(),
  };
  private readonly prePelvis = new THREE.Quaternion();
  private readonly preSpine = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpQ2 = new THREE.Quaternion();
  private readonly tmpQ3 = new THREE.Quaternion();
  private readonly tmpQ4 = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpE = new THREE.Euler();

  dispose(): void {
    live.delete(this);
    this.mixer.stopAllAction();
    this.container.parent?.remove(this.container);
    this.container.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !m.userData.shared) m.geometry.dispose();
    });
    this.materials.forEach((m) => m.dispose());
  }
}
