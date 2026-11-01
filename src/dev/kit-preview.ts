/** Dev page (kit.html): two clubs' league kits side by side for close-up review. */
import * as THREE from 'three';
import { buildRig } from '@/render/rig';
import { appearanceFor } from '@/game/match-view';
import type { Bender } from '@/league/types';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(devicePixelRatio);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1528);
scene.add(new THREE.HemisphereLight(0x8a98c0, 0x2a1a0c, 1.2));
const key = new THREE.DirectionalLight(0xffffff, 3);
key.position.set(2, 4, -3);
scene.add(key);
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
const look = (n: number) => ({ skin: ['#f1c27d', '#8d5524', '#e0ac69', '#c68642'][n % 4], hair: '#222', face: n, style: n }) as Bender['look'];
const kits = [
  { primary: '#d9452b', secondary: '#f4e3c1', trim: '#ffd166' },
  { primary: '#2f7de1', secondary: '#e8f1ff', trim: '#173d6e' },
];
const elements = [0xff6a3d, 0x3fb6ff, 0x8fd35a];
const rigs: THREE.Object3D[] = [];
kits.forEach((kit, t) => elements.forEach((el, i) => {
  const rig = buildRig(parseInt(kit.primary.slice(1), 16), 0x555555, el, appearanceFor({ look: look(i + t) } as Bender, kit));
  rig.root.position.set((t * 3 + i - 2.5) * 0.75, 0, 0);
  scene.add(rig.root);
  rigs.push(rig.root);
}));
const resize = () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize);
resize();
const params = new URLSearchParams(location.search);
renderer.setAnimationLoop((t) => {
  const a = Number(params.get('a') ?? 0) + (params.has('spin') ? t / 3000 : 0);
  const zoom = Number(params.get('z') ?? 1);
  camera.position.set(Math.sin(a) * 6 / zoom, 1.3, -Math.cos(a) * 6 / zoom);
  camera.lookAt(Number(params.get('x') ?? 0), Number(params.get('y') ?? 1), 0);
  renderer.render(scene, camera);
});
