/** Dev page (skin.html): the skinned benders, one per element, lit like the arena, for close-up review. */
import * as THREE from 'three';
import { buildRig } from '@/render/rig';
import { requestSkinnedAssets, skinnedReady, SkinnedBody, flushSkins, type SkinDrive } from '@/render/skinned-body';
import type { ElementId } from '@/data/elements';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1528);
scene.add(new THREE.HemisphereLight(0x6a78a0, 0x2a1a0c, 0.9));
const key = new THREE.DirectionalLight(0xfff1d6, 3.4);
key.position.set(3, 30, -6);
scene.add(key);
const rim = new THREE.DirectionalLight(0x6f9dff, 0.9);
rim.position.set(-16, 10, 22);
scene.add(rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.MeshStandardMaterial({ color: 0x5d574e, roughness: 0.8 }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);

const ROSTER: { element: ElementId; color: number; skin: number; hair: number; style: number; female: boolean; beard?: boolean; shirt: number; trim: number }[] = [
  { element: 'fire', color: 0xff6a3d, skin: 0xf1c27d, hair: 0x1c1410, style: 1, female: false, shirt: 0xb3261e, trim: 0xffd166 },
  { element: 'water', color: 0x3fb6ff, skin: 0x8d5524, hair: 0x120d0b, style: 2, female: true, shirt: 0x1f5fa8, trim: 0xe8f1ff },
  { element: 'earth', color: 0x8fd35a, skin: 0xc68642, hair: 0x2a1b12, style: 3, female: false, beard: true, shirt: 0x3d6b2a, trim: 0xe0c88a },
  { element: 'air', color: 0xffc35a, skin: 0xe0ac69, hair: 0x3b2618, style: 5, female: true, shirt: 0xd98c1f, trim: 0xf4e3c1 },
];

// ?hair: every hair style (0-5) on both bodies, men in front, women behind.
if (new URLSearchParams(location.search).has('hair')) {
  ROSTER.length = 0;
  for (const female of [false, true]) for (let style = 0; style < 6; style++)
    ROSTER.push({ element: 'fire', color: 0xff6a3d, skin: 0xe0ac69, hair: 0x3b2618, style, female, beard: style === 3, shirt: 0x8a8a8a, trim: 0xdddddd });
}
const pick = new URLSearchParams(location.search).get('pick');
if (pick !== null) ROSTER.splice(0, ROSTER.length, ROSTER[Number(pick)]);
const perRow = ROSTER.length > 4 ? 6 : ROSTER.length;

const bodies: SkinnedBody[] = [];
requestSkinnedAssets();
const build = () => {
  ROSTER.forEach((r, i) => {
    const rig = buildRig(r.shirt, 0x555555, r.color);
    rig.root.traverse((o) => { if (o instanceof THREE.Mesh) o.visible = false; });
    rig.root.position.set((i % perRow - (perRow - 1) / 2) * 0.85, 0, Math.floor(i / perRow) * 1.2);
    rig.root.rotation.y = Math.PI;
    scene.add(rig.root);
    bodies.push(new SkinnedBody(rig, {
      female: r.female, build: i / 4, skin: r.skin, hair: r.hair, style: r.style, beard: !!r.beard,
      shirt: r.shirt, pants: new THREE.Color(r.shirt).multiplyScalar(0.09).getHex(), trim: r.trim, wrap: 0xd9d0bd,
      element: r.element, elementColor: r.color,
    }, rig.hips.position.clone()));
  });
};
const drive = (dt: number): SkinDrive => ({
  dt, state: 'idle', grounded: true, falling: false, vy: 0, vx: 0, vz: 0, hitWeight: 0,
  upper: 0, lower: 0, snap: false, ground: 0, flinchForward: 0, flinchSide: 0,
});

const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize);
resize();
const params = new URLSearchParams(location.search);
let last = 0;
renderer.setAnimationLoop((t) => {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (!bodies.length && skinnedReady()) build();
  for (const b of bodies) b.update(drive(params.has('still') ? 0 : dt));
  flushSkins();
  const a = Number(params.get('a') ?? 0) + (params.has('spin') ? t / 3000 : 0);
  const zoom = Number(params.get('z') ?? 1);
  const x = Number(params.get('x') ?? 0), y = Number(params.get('y') ?? 1);
  camera.position.set(x + Math.sin(a) * 6 / zoom, y + 0.3 / zoom, Math.cos(a) * 6 / zoom);
  camera.lookAt(x, y, 0);
  renderer.render(scene, camera);
});
