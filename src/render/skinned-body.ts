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
import { cel, CEL_RAMP } from './materials';
export { cel, CEL_RAMP };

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

/**
 * Element silhouettes: how the kit is cut, before any gear is hung on it.
 * hem: how far the tunic falls below the sash. flare: how wide a sleeve opens
 * toward its cuff. yoke: a contrasting shoulder yoke (air nomad style).
 */
const CUT: Record<ElementId, { sleeve: number; pantsEnd: 'ankle' | 'shin'; wraps: number; hem: number; flare: number; yoke: number }> = {
  fire: { sleeve: 0, pantsEnd: 'ankle', wraps: 1, hem: 0.12, flare: 0, yoke: 0 },
  water: { sleeve: 0.36, pantsEnd: 'shin', wraps: 1, hem: 0.16, flare: 0.008, yoke: 0 },
  earth: { sleeve: 0.32, pantsEnd: 'ankle', wraps: 0, hem: 0.18, flare: 0.012, yoke: 0 },
  air: { sleeve: 0.8, pantsEnd: 'ankle', wraps: 0, hem: 0.13, flare: 0.03, yoke: 1 },
};

/**
 * Painted-series palette: dyed cloth, never neon. Saturation is pulled down and
 * lightness held in a band; trousers share the tunic's hue but sit lighter and
 * greyer than before, so legs read as cloth instead of a black void.
 */
const muteLook = (look: SkinLook): SkinLook => {
  const hsl = { h: 0, s: 0, l: 0 };
  const tone = (hex: number, sat: number, lMin: number, lMax: number, lSet?: number) => {
    new THREE.Color(hex).getHSL(hsl);
    return new THREE.Color().setHSL(hsl.h, hsl.s * sat, lSet ?? THREE.MathUtils.clamp(hsl.l, lMin, lMax)).getHex();
  };
  return {
    ...look,
    shirt: tone(look.shirt, 0.85, 0.24, 0.5),
    pants: new THREE.Color(tone(look.shirt, 0.3, 0, 1, 0.24)).lerp(new THREE.Color(0x3e3730), 0.6).getHex(),
    elementColor: tone(look.elementColor, 0.82, 0.3, 0.6),
  };
};

/** Tunic skirt length below the sash, as a share of the waist-to-knee drop. */
const SKIRT: Record<ElementId, number> = { fire: 0.58, water: 0.85, earth: 0.68, air: 0.78 };

interface Landmarks {
  waist: number; chest: number; neck: number; emblem: number; knee: number; ankle: number;
  armX: number; elbowX: number; wristX: number; armY: number; hipX: number; side: number;
}


/** Ink line colour and thickness (bind-space metres) of the inverted-hull outline. */
const INK = 0x1b1320;
const LINE = 0.0075;
/** Slightly larger heads read as stylised, animated-series proportions. */
const HEAD_SCALE = 1.07;
/** The base meshes have long, realistic necks; these pull the head down onto the shoulders. */
const NECK_SHRINK: Record<string, number> = { neck_01: 0.85, Head: 0.78 };

/**
 * Shared by the kit and its outline: which part of the costume a bind-pose
 * point falls in, and how far the cloth stands off the body there. Pushing the
 * cloth out along the normal turns painted-on spandex into a loose tunic that
 * flares below the sash and baggy trousers gathered at the shin.
 */
const KIT_GLSL = /* glsl */ `
uniform vec3 uSkin, uMean, uShirt, uPants, uTrim, uAccent, uWrap, uShoe, uRim;
uniform float uScalpInk;
uniform float uSleeve, uWraps, uWaist, uNeck, uEmblem, uPantsEnd, uAnkle, uArmX, uWristX, uArmY, uHipX, uSide, uHem, uFlare, uYoke;
// A stand collar wraps the base of the neck, like a wrap tunic's.
float kitCollar() { return uNeck + 0.03; }
// 0 skin, 1 tunic, 2 trousers, 3 arm wraps, 4 shin wraps, 5 shoes
int kitZone(vec3 bp, out float along, out bool arm) {
  float ax = abs(bp.x);
  arm = ax > uArmX && bp.y > uArmY - 0.2;
  along = arm ? (ax - uArmX) / max(uWristX - uArmX, 0.05) : 0.0;
  if (bp.y < uAnkle) return 5;
  if (arm) {
    if (along < uSleeve) return 1;
    if (uWraps > 0.5 && along > 0.7 && along < 1.04) return 3;
    return 0;
  }
  if (bp.y > uWaist - uHem && bp.y < kitCollar()) return 1;
  if (bp.y <= uWaist && bp.y > uPantsEnd) return 2;
  if (bp.y <= uPantsEnd && uWraps > 0.5) return 4;
  return 0;
}
// Angle around the nearest limb or the trunk, for fold placement.
float kitAround(vec3 bp, bool leg) {
  float cx = leg ? sign(bp.x) * uHipX : 0.0;
  return atan(bp.z, bp.x - cx);
}
float kitPuff(vec3 bp) {
  float along; bool arm;
  int z = kitZone(bp, along, arm);
  float sash = (!arm && z != 0 && abs(bp.y - uWaist) < 0.03) ? 0.02 : 0.0;
  if (z == 1) {
    if (arm) return 0.01 + uFlare * smoothstep(0.0, max(uSleeve, 0.01), along);
    if (bp.y > uNeck - 0.02) return 0.008;
    float hem = smoothstep(uWaist, uWaist - uHem, bp.y);
    // Loose over the chest, blousing just above the sash (filling in the
    // stomach, so the cloth hangs off the chest instead of clinging), flaring below it.
    float blouse = (0.008 + 0.014 * step(0.0, bp.z)) * smoothstep(uWaist + 0.24, uWaist + 0.05, bp.y);
    return max(sash, 0.012 + blouse + 0.026 * hem);
  }
  if (z == 2) {
    float t = clamp((uWaist - bp.y) / max(uWaist - uPantsEnd, 0.05), 0.0, 1.0);
    float bag = 0.04 * smoothstep(0.05, 0.55, t) * (1.0 - smoothstep(0.84, 1.0, t));
    return max(sash, 0.02 + bag);
  }
  if (z == 3 || z == 4) return 0.007;
  if (z == 5) return 0.006;
  return 0.0;
}
// Which way the cloth stands off. On the trunk it leans toward a smooth
// capsule around the spine, so the tunic drapes over the chest and belly
// instead of following every curve of the sculpt.
vec3 kitDir(vec3 bp, vec3 n) {
  float along; bool arm;
  int z = kitZone(bp, along, arm);
  if (arm || (z != 1 && z != 2) || bp.y > uNeck - 0.02) return n;
  float cx = z == 2 && bp.y < uWaist - 0.06 ? sign(bp.x) * uHipX : 0.0;
  vec3 radial = vec3(bp.x - cx, 0.0, bp.z);
  if (dot(radial, radial) < 1e-6) return n;
  return normalize(mix(n, normalize(radial), z == 2 ? 0.0 : 0.6));
}
// Shading normal for cloth: a smooth tube around the trunk or each leg, so the
// cel bands fall in broad painted shapes instead of tracing the muscles under it.
vec3 kitShade(vec3 bp, vec3 n) {
  float along; bool arm;
  int z = kitZone(bp, along, arm);
  if (arm || (z != 1 && z != 2) || bp.y > uNeck - 0.02) return n;
  vec3 c = z == 2 && bp.y < uWaist - 0.06 ? vec3(sign(bp.x) * uHipX, 0.0, 0.0) : vec3(0.0);
  vec3 radial = vec3(bp.x - c.x, 0.0, bp.z);
  if (dot(radial, radial) < 1e-6) return n;
  return normalize(mix(n, normalize(radial) + vec3(0.0, n.y * 0.5, 0.0), z == 2 ? 0.7 : 0.55));
}
`;

const kitUniforms = (look: SkinLook, mark: Landmarks, mean: THREE.Color) => {
  const cut = CUT[look.element];
  return {
    uSkin: { value: new THREE.Color(look.skin) },
    uMean: { value: mean.clone() },
    uShirt: { value: new THREE.Color(look.shirt) },
    uPants: { value: new THREE.Color(look.pants) },
    uTrim: { value: new THREE.Color(look.trim) },
    uAccent: { value: new THREE.Color(look.elementColor) },
    uWrap: { value: new THREE.Color(look.wrap) },
    uShoe: { value: new THREE.Color(0x2a2226) },
    uRim: { value: new THREE.Color(look.elementColor).lerp(new THREE.Color(0xffffff), 0.6).multiplyScalar(0.14) },
    uSleeve: { value: cut.sleeve },
    uWraps: { value: cut.wraps },
    uHem: { value: cut.hem },
    uFlare: { value: cut.flare },
    uYoke: { value: cut.yoke },
    uWaist: { value: mark.waist },
    uNeck: { value: mark.neck },
    uEmblem: { value: mark.emblem },
    uPantsEnd: { value: cut.pantsEnd === 'ankle' ? mark.ankle + 0.04 : mark.knee * 0.5 + mark.ankle * 0.5 },
    uAnkle: { value: mark.ankle },
    uArmX: { value: mark.armX },
    uWristX: { value: mark.wristX },
    uArmY: { value: mark.armY },
    uHipX: { value: mark.hipX },
    uSide: { value: mark.side },
    // The head's ink hull under hair poked through it as jagged black patches
    // at the hairline and nape; the hair carries its own line instead. Bald
    // heads and flush buzz cuts keep the head's line.
    uScalpInk: { value: look.style === 4 || look.style === 0 ? 1 : 0.1 },
  };
};
type KitUniforms = ReturnType<typeof kitUniforms>;

/** Vertex hook shared by the kit and its outline: bind-space position, cloth pushed off the body. */
const puffVertex = (shader: THREE.WebGLProgramParametersWithUniforms, uniforms: KitUniforms, line: string) => {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${KIT_GLSL}\nvarying vec3 vBind;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBind = position;\ntransformed += kitDir(position, normal) * kitPuff(position) + normal * ${line} * mix(1.0, uScalpInk, smoothstep(uNeck + 0.05, uNeck + 0.1, position.y));`);
};

/**
 * The body in the style of a hand-painted animated series: flat skin with
 * only a whisper of the sculpt's detail, soft cel bands, and a costume of
 * flat colour blocks (wrap tunic with a crossover seam, stand collar and hem
 * band, a sash in the element's colour, baggy trousers, wraps and slippers),
 * with painted fold shadows where cloth gathers.
 */
const kitMaterial = (map: THREE.Texture, uniforms: KitUniforms): THREE.MeshToonMaterial => {
  const mat = cel({ map });
  mat.userData.kit = uniforms;
  mat.onBeforeCompile = (shader) => {
    puffVertex(shader, uniforms, '0.0');
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = kitShade(position, objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${KIT_GLSL}\nvarying vec3 vBind;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float kitSkinMask = 0.0;
{
  vec3 bp = vBind;
  float ax = abs(bp.x);
  float along; bool arm;
  int z = kitZone(bp, along, arm);
  float rel = luminance(diffuseColor.rgb) / max(luminance(uMean), 0.02);
  bool head = !arm && bp.y > uNeck + 0.03;
  vec3 col = uSkin * mix(1.0, clamp(rel, 0.62, 1.25), head ? 0.4 : 0.12);
  float fold = 0.0;
  if (z == 0) kitSkinMask = 1.0;
  if (z == 1) {
    col = uShirt;
    if (arm) {
      if (uSleeve - along < 0.07) col = uTrim;
      // Creases bunching toward the cuff.
      float a = atan(bp.z, bp.y - uArmY);
      fold = smoothstep(0.82, 1.0, sin(a * 4.0 + along * 7.0)) * smoothstep(0.2, 0.9, along / max(uSleeve, 0.01));
    } else {
      if (bp.y > uNeck - 0.012) col = uTrim;
      if (uYoke > 0.5 && bp.y > uNeck - 0.12) col = uTrim;
      if (bp.y < uWaist - uHem + 0.028) col = uTrim;
      // Crossover wrap seam from the right collar down to the left of the sash.
      if (bp.z > 0.0 && bp.y > uWaist && bp.y < uNeck) {
        float s = clamp((bp.y - uWaist) / max(uNeck - uWaist, 0.05), 0.0, 1.0);
        if (abs(bp.x - mix(-0.1, 0.045, s)) < 0.013) col = uTrim;
      }
      // Folds radiate out from under the sash, above and below it.
      float a = kitAround(bp, false);
      float near = 1.0 - smoothstep(0.0, 0.13, abs(bp.y - uWaist));
      fold = smoothstep(0.78, 1.0, sin(a * 9.0 + sin(bp.y * 20.0) * 0.6)) * near;
    }
  }
  if (z == 2) {
    col = uPants;
    float t = clamp((uWaist - bp.y) / max(uWaist - uPantsEnd, 0.05), 0.0, 1.0);
    float a = kitAround(bp, true);
    // Long drape folds down the leg, gathered tight into the cuff.
    float drape = smoothstep(0.8, 1.0, sin(a * 5.0 + bp.y * 6.0));
    float gather = smoothstep(0.7, 1.0, sin(a * 11.0 + bp.y * 25.0)) * smoothstep(0.7, 0.95, t);
    fold = max(drape * 0.7 * smoothstep(0.1, 0.4, t), gather);
    if (bp.y < uPantsEnd + 0.022) { col = uTrim; fold = 0.0; }
  }
  if (z == 3) col = uWrap * (0.9 + 0.1 * step(0.5, fract(along * 16.0)));
  if (z == 4) col = uWrap * (0.9 + 0.1 * step(0.5, fract(bp.y * 30.0 + ax * 6.0)));
  if (z == 5) col = uShoe;
  if (!arm && z != 0 && abs(bp.y - uWaist) < 0.03) { col = uAccent * (abs(bp.y - uWaist) > 0.021 ? 0.78 : 1.0); fold = 0.0; }
  diffuseColor.rgb = col * (1.0 - 0.2 * fold);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float rim = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  // Element-tinted rim on the cloth only; on bare skin it would read as a pink glow.
  totalEmissiveRadiance += uRim * smoothstep(0.6, 0.85, rim) * (1.0 - 0.85 * kitSkinMask);
  // Warm light through the skin lifts its shadows, so faces never go muddy.
  totalEmissiveRadiance += kitSkinMask * uSkin * vec3(0.16, 0.1, 0.08);
}`);
  };
  mat.customProgramCacheKey = () => 'chi-kit-cel';
  return mat;
};

/** Inverted-hull ink line that follows the same cloth as the kit. */
const kitOutline = (uniforms: KitUniforms): THREE.MeshBasicMaterial => {
  const mat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => puffVertex(shader, uniforms, LINE.toFixed(4));
  mat.customProgramCacheKey = () => 'chi-kit-ink';
  return mat;
};

/** A plain inverted-hull ink line for hair and gear. */
const inkMaterial = (width: number): THREE.MeshBasicMaterial => {
  const mat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normal * ${width.toFixed(4)};`);
  };
  mat.customProgramCacheKey = () => `chi-ink-${width}`;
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
/** An upright, hands-ready bender's stance (the sword idle crouched too low). */
const IDLE_CLIP = 'Spell_Simple_Idle_Loop';
const ONE_SHOT = ['Jump_Loop', 'Jump_Land', 'Hit_Chest', 'Hit_Head', 'Hit_Knockback', 'Death01', 'LayToIdle', 'Roll', 'Dance_Loop', 'Yes', 'Idle_FoldArms_Loop', 'NinjaJump_Idle_Loop'] as const;
type Base = 'loco' | 'air' | 'land' | 'hit' | 'down' | 'getup' | 'celebrate';

const smoothstep = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const UP = new THREE.Vector3(0, 1, 0);

export class SkinnedBody {
  /** Hangs under the driver's body group, so jumps, flips and squash carry over. */
  readonly container = new THREE.Group();
  /** Lit materials (they take the execution glow). */
  readonly materials: (THREE.MeshStandardMaterial | THREE.MeshToonMaterial)[] = [];
  /** Ink lines and other unlit materials, disposed with the body. */
  private readonly unlit: THREE.Material[] = [];
  /** Sockets that sit where the driver's joints sit, in the driver's own frame. */
  readonly anchors: Record<'neck' | 'spine' | 'handL' | 'handR' | 'footL' | 'footR', THREE.Object3D>;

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
  /** Shortened local offsets for the neck and head bones. */
  private readonly neckRest = new Map<number, THREE.Vector3>();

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
  private hitName = 'Hit_Chest';
  private backpedal = false;
  private lift = 0;
  private celebrateClip = '';
  private readonly headPrev = new THREE.Quaternion();
  private headPrevValid = false;
  /** Set for one frame by the view: hides the head (first-person cam) or shrinks it away. */
  headScale = 1;
  /** Set for one frame by the view: a cinematic or studio move owns the whole body. */
  force = false;

  constructor(private readonly rig: Rig, look: SkinLook, hipsRest: THREE.Vector3) {
    const a = assets!;
    look = muteLook(look);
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
    for (const [name, k] of Object.entries(NECK_SHRINK)) {
      const i = this.byName.get(name);
      if (i !== undefined) this.neckRest.set(i, this.bones[i].position.clone().multiplyScalar(k));
    }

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

    // Materials: cel-shaded kit with an ink line, real eyes, flat-shaded hair.
    const uniforms = kitUniforms(look, mark, look.female ? a.texMean.f : a.texMean.m);
    const kit = kitMaterial(look.female ? a.tex.f : a.tex.m, uniforms);
    const ink = kitOutline(uniforms);
    const hairInk = inkMaterial(LINE * 0.8);
    const eyes = new THREE.MeshStandardMaterial({ map: a.tex.eye, roughness: 0.2 });
    const hairColor = new THREE.Color(look.hair);
    const hair = cel({ color: hairColor, side: THREE.DoubleSide });
    const brows = cel({ color: hairColor.clone().multiplyScalar(0.6), side: THREE.DoubleSide });
    this.materials.push(kit, eyes, hair, brows);
    this.unlit.push(ink, hairInk);
    let bodyMesh: THREE.SkinnedMesh | null = null;
    const skinned: THREE.SkinnedMesh[] = [];
    model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh); });
    for (const m of skinned) {
      const name = (m.material as THREE.Material).name;
      m.material = /eye/i.test(name) ? eyes : /hair/i.test(name) ? brows : kit;
      if (m.material === kit) {
        bodyMesh = m;
        const line = new THREE.SkinnedMesh(m.geometry, ink);
        line.frustumCulled = false;
        line.userData.shared = true;
        m.parent!.add(line);
        line.bind(m.skeleton, m.bindMatrix);
      }
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.userData.shared = true;
    }
    const bindHair = (file: HairFile, material: THREE.Material, outline = false) => {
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
      const skeleton = new THREE.Skeleton(bones, from.skeleton.boneInverses);
      mesh.bind(skeleton, from.bindMatrix);
      if (outline) {
        const line = new THREE.SkinnedMesh(from.geometry, hairInk);
        line.frustumCulled = false;
        line.userData.shared = true;
        mesh.parent!.add(line);
        line.bind(skeleton, from.bindMatrix);
      }
    };
    bindHair(look.female ? 'eyebrows_female' : 'eyebrows_regular', brows);
    const style = look.style;
    const hairFile: HairFile | null = style === 4 ? null
      : style === 2 ? 'hair_long'
        : style === 5 || style === 1 ? 'hair_buns'
          : style === 3 ? 'hair_simpleparted'
            : look.female ? 'hair_buzzedfemale' : 'hair_buzzed';
    // A buzz cut hugs the scalp, so its own hull only sawtoothed along the hairline.
    if (hairFile) bindHair(hairFile, hair, style !== 0);
    if (look.beard && !look.female) bindHair('hair_beard', hair, true);

    // Element gear: hard silhouettes the painted kit cannot give.
    this.buildGear(look, mark, idx, side, bodyMesh);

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
      footL: socket(`foot_${side('L')}`, this.restBodyPos[idx(`foot_${side('L')}`)].clone()),
      footR: socket(`foot_${side('R')}`, this.restBodyPos[idx(`foot_${side('R')}`)].clone()),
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
  private buildGear(look: SkinLook, mark: Landmarks, idx: (n: string) => number, side: (s: 'L' | 'R') => 'l' | 'r', body: THREE.SkinnedMesh | null): void {
    const accent = cel({ color: look.elementColor, side: THREE.DoubleSide });
    const trim = cel({ color: look.trim, side: THREE.DoubleSide });
    const plate = cel({ color: new THREE.Color(look.elementColor).lerp(new THREE.Color(0x6b6156), 0.55), side: THREE.DoubleSide });
    const cloth = cel({ vertexColors: true, side: THREE.DoubleSide });
    const ink = inkMaterial(0.006);
    this.materials.push(accent, trim, plate, cloth);
    this.unlit.push(ink);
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
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, outline = false) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      if (outline) m.add(new THREE.Mesh(geo, ink));
      return m;
    };
    const waist = mark.waist;
    const pelvisHolder = hang('pelvis');

    // The waist as an ellipse, measured off the sculpt itself (bind space).
    let rx = 0.15, rz = 0.11, cz = 0;
    if (body) {
      const pos = body.geometry.attributes.position;
      let xMax = 0, zMin = Infinity, zMax = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i), x = pos.getX(i), z = pos.getZ(i);
        if (Math.abs(y - waist) > 0.02 || Math.abs(x) > mark.hipX * 2.6) continue;
        xMax = Math.max(xMax, Math.abs(x)); zMin = Math.min(zMin, z); zMax = Math.max(zMax, z);
      }
      if (xMax > 0.05 && zMax > zMin) { rx = xMax; rz = (zMax - zMin) / 2; cz = (zMin + zMax) / 2; }
    }
    // Stand the cloth off the painted tunic (which already puffs out ~2cm at the sash).
    rx += 0.03; rz += 0.03;

    // A real sash: a band of cloth around the waist with an ink line, tied on the hip.
    const band = new THREE.CylinderGeometry(1, 1, 0.07, 32, 1, true);
    band.scale(rx, 1, rz);
    band.translate(0, waist, cz);
    pelvisHolder.add(mesh(band, accent, true));
    const knot = mesh(new THREE.SphereGeometry(0.032, 12, 10), accent, true);
    knot.position.set(rx * 0.55, waist, cz + rz * 0.86);
    knot.scale.set(1.25, 0.85, 0.7);
    pelvisHolder.add(knot);

    // Tunic skirt: a front and a back flap split at the hips, flaring as they
    // fall, trimmed at the hem. They swing with the thighs, so a kick lifts the front.
    const drop = (waist - mark.knee) * SKIRT[look.element];
    const shirtC = new THREE.Color(look.shirt), trimC = new THREE.Color(look.trim);
    const flap = (front: boolean) => {
      const seg = 14, rows = 6, half = 1.05;
      const g = new THREE.PlaneGeometry(1, 1, seg, rows);
      const p = g.attributes.position;
      const colors: number[] = [];
      const zEdge = front ? rz : -rz;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) + 0.5, v = 0.5 - p.getY(i); // u across, v down (0 at the sash)
        const ang = (u - 0.5) * 2 * half;
        const flare = 1 + 0.32 * v * v + 0.08 * v;
        const x = Math.sin(ang) * rx * flare;
        const z = (Math.cos(ang) * rz * flare - rz) * (front ? 1 : -1);
        // Relative to the pivot on the sash's front (or back) edge.
        p.setXYZ(i, front ? x : -x, -0.02 - v * drop, z);
        const c = v > 0.86 ? trimC : shirtC;
        colors.push(c.r, c.g, c.b);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      const pivot = new THREE.Group();
      pivot.position.set(0, waist, cz + zEdge);
      const m = mesh(g, cloth);
      pivot.add(m);
      pelvisHolder.add(pivot);
      const l = side('L'), r = side('R');
      this.panels.push({ mesh: m, thighs: [idx(`thigh_${l}`), idx(`calf_${l}`), idx(`thigh_${r}`), idx(`calf_${r}`)], sign: front ? 1 : -1 });
    };
    flap(true);
    flap(false);

    // Something along a forearm, from the elbow toward the wrist, in the native rest frame.
    const forearm = (s: 'L' | 'R', from: number, to: number, geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const h = side(s);
      const native = (bone: string) => this.restBodyPos[idx(bone)].clone().applyAxisAngle(UP, -Math.PI).divideScalar(this.scale);
      const e = native(`lowerarm_${h}`), w = native(`hand_${h}`);
      const dir = w.clone().sub(e);
      const len = dir.length();
      dir.normalize();
      const m = mesh(geo, mat, true);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      m.position.copy(e).addScaledVector(dir, len * (from + to) / 2);
      m.scale.set(1, len * (to - from), 1);
      hang(`lowerarm_${h}`).add(m);
    };
    if (look.element === 'air') {
      // Wide nomad sleeves that bell out past the elbow.
      for (const s of ['L', 'R'] as const) {
        const g = new THREE.CylinderGeometry(0.095, 0.05, 1, 16, 1, true);
        forearm(s, 0.0, 0.72, g, cloth);
        const c = new THREE.Color(look.shirt), t = new THREE.Color(look.trim);
        const col: number[] = [];
        const pp = g.attributes.position;
        for (let i = 0; i < pp.count; i++) { const cc = pp.getY(i) > 0.38 ? t : c; col.push(cc.r, cc.g, cc.b); }
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      }
    }
    // Sash tails (fire, water, earth) and a front/back apron (air) swing with the thighs.
    const panel = (w: number, len: number, x: number, z: number, mat: THREE.Material, sign: number, tilt = 0) => {
      const g = new THREE.PlaneGeometry(w, len, 1, 6);
      g.translate(0, -len / 2, 0);
      // Taper toward the tail, so it reads as cloth and not as a card.
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (1 - 0.4 * (-pos.getY(i) / len)));
      g.computeVertexNormals();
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
      panel(0.05, 0.3, 0.085, 0.135, accent, 1, 0.12);
      panel(0.045, 0.24, 0.11, 0.12, accent, 1, 0.22);
    } else if (look.element === 'water') {
      panel(0.06, 0.42, 0.125, 0.09, accent, 1, 0.05);
      panel(0.05, 0.36, 0.14, 0.06, trim, 1, 0.1);
    } else if (look.element === 'earth') {
      panel(0.055, 0.26, 0.09, 0.135, accent, 1, 0.1);
    }
    // Pro-bending wrist guards: a slim leather cuff with a trim band, not a bucket.
    if (look.element === 'earth' || look.element === 'fire') {
      for (const s of ['L', 'R'] as const) {
        forearm(s, 0.62, 0.9, new THREE.CylinderGeometry(0.058, 0.052, 1, 14, 1, true), plate);
        forearm(s, 0.86, 0.92, new THREE.CylinderGeometry(0.061, 0.061, 1, 14, 1, true), trim);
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
    // Hysteresis, so a diagonal backpedal never flips the legs back and forth.
    const back = moving && Math.abs(heading) > (this.backpedal ? 1.6 : 2.15);
    this.backpedal = back;
    let yawTarget = moving ? -(back ? wrapAngle(heading - Math.PI) : heading) : 0;
    yawTarget = THREE.MathUtils.clamp(yawTarget, -1.45, 1.45);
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
    if (base === 'hit') weights[this.hitName] = rest;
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
    if (base === 'hit') {
      // Latch the reaction for the whole stagger, and fit the knockback into it,
      // so it never swaps clips mid-hit or pops back up before it lands.
      this.hitFlip = !this.hitFlip;
      this.hitName = this.hitClip(drive);
      restart(this.hitName, this.hitName === 'Hit_Knockback' ? 1.6 : 1.15);
    }
    if (base === 'air') restart('Jump_Loop');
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
      // A cast aims the chest itself, so the strafe counter-twist fades out under it.
      this.preSpine[k].setFromAxisAngle(UP, -yaw * counter[k] * (1 - this.wUpper));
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
      const short = this.neckRest.get(i);
      if (short) b.position.copy(short);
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
    headBone.scale.setScalar(Math.max(0.001, this.headScale) * HEAD_SCALE);

    // Plant the feet: the lowest sole goes to the deck.
    // Eased rather than snapped, so leaving or touching the deck never pops the body.
    let lift = 0;
    if (drive.ground !== null) {
      let sole = Infinity;
      this.feet.forEach((f, k) => { sole = Math.min(sole, this.wp[f].y - this.footRestY[k]); });
      lift = drive.ground - sole;
    }
    // Planted feet track the deck exactly; a fighter leaving it eases the offset out.
    this.lift = snapHead || drive.ground !== null ? lift : this.lift + (lift - this.lift) * (1 - Math.exp(-drive.dt * 12));
    this.container.position.y = this.lift;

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
    this.unlit.forEach((m) => m.dispose());
  }
}
