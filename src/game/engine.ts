/**
 * The shared 3D layer: one renderer, one arena stage, one camera and one VFX
 * pool for the whole session. The title screen orbits the empty arena, and a
 * match view takes the frame loop over while it runs.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { PlayerInput } from '@/input/keyboard';
import { Sfx } from '@/render/audio';
import { ArenaCamera } from '@/render/camera';
import { energyClock } from '@/render/energy';
import { PARTICLE_LAYER, particleMaterial, particleSettings } from '@/render/particles';
import { createStage, type Stage } from '@/render/scene';
import { Vfx } from '@/render/vfx';
import { flushSkins } from '@/render/skinned-body';

/** Something that owns the frame while it is active (a live match). */
export interface FrameOwner {
  frame(dt: number, elapsed: number): void;
}

const QUALITY = [
  { ratio: () => Math.min(window.devicePixelRatio, 1.5), bloom: true, shadows: true, particles: 1, haze: true },
  { ratio: () => 1, bloom: true, shadows: true, particles: 1, haze: true },
  { ratio: () => 0.85, bloom: false, shadows: true, particles: 0.7, haze: false },
  { ratio: () => 0.7, bloom: false, shadows: false, particles: 0.5, haze: false },
];

/**
 * Draws the particle layer over the finished scene, before bloom. It needs the
 * scene's resolved colour and depth as textures: depth fades sprites out where
 * they would slice into the floor or a fighter (soft particles, which also
 * stands in for the depth test), and colour is what heat haze bends. Reading
 * a target while drawing into it is a feedback loop on some GPUs, so the scene
 * is copied into the other buffer first and the particles land on the copy.
 */
class ParticlePass extends Pass {
  haze = true;
  private readonly copyMaterial = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
    vertexShader: CopyShader.vertexShader,
    fragmentShader: CopyShader.fragmentShader,
    depthTest: false,
    depthWrite: false,
  });
  private readonly copy = new FullScreenQuad(this.copyMaterial);
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.copyMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.copy.render(renderer);

    const material = particleMaterial();
    const u = material.uniforms;
    const depth = readBuffer.depthTexture;
    if (depth) u.uDepth.value = depth;
    u.uScene.value = readBuffer.texture;
    u.uSoft.value = depth ? 1 : 0;
    u.uHaze.value = this.haze ? 1 : 0;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    u.uRes.value.set(writeBuffer.width, writeBuffer.height);
    material.depthTest = !depth;

    const background = this.scene.background;
    const autoClear = renderer.autoClear;
    const shadows = renderer.shadowMap.autoUpdate;
    const mask = this.camera.layers.mask;
    this.scene.background = null;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    this.camera.layers.set(PARTICLE_LAYER);
    renderer.render(this.scene, this.camera);
    this.camera.layers.mask = mask;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.autoClear = autoClear;
    this.scene.background = background;
  }

  override dispose(): void {
    this.copyMaterial.dispose();
    this.copy.dispose();
  }
}

export class Engine {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly stage: Stage;
  readonly camera: ArenaCamera;
  readonly vfx = new Vfx();
  readonly input: PlayerInput;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly particlePass: ParticlePass;
  /** 0 = best. Steps down on its own when frames run slow, never back up. */
  private quality = 0;
  private frameEma = 1 / 60;
  private slowFor = 0;
  private sfxInstance: Sfx | null = null;
  private volume = 0.5;
  owner: FrameOwner | null = null;
  elapsed = 0;
  private last = performance.now();
  /**
   * The only point lights the renderer ever sees. Effects add and remove their
   * own glows constantly, and three.js rebuilds every lit material's shader
   * each time the number of lights changes: that was the burst of 150ms
   * stalls when the first shots flew. The effects' lights are hidden and the
   * brightest few are copied into this fixed pool every frame instead.
   */
  private readonly lightPool: THREE.PointLight[] = [];
  private readonly effectLights: THREE.PointLight[] = [];
  private readonly lightPos = new THREE.Vector3();
  private readonly shaderKeep = new THREE.Group();
  private readonly keptKeys = new Set<string>();
  /** Hold the last frame while a match's shaders finish compiling in the background. */
  warming = false;
  /** Skip rendering entirely while a full-screen menu hides the canvas. */
  dimmed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    // The composer renders at its own ratio, so the canvas never needs more.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.stage = createStage();
    this.stage.applyEnvironment(this.renderer);
    this.camera = new ArenaCamera(window.innerWidth / window.innerHeight);
    // The depth texture rides along so the particle pass can read the scene's depth.
    const target = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, {
      type: THREE.UnsignedByteType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(window.innerWidth, window.innerHeight),
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.setPixelRatio(QUALITY[0].ratio());
    this.composer.addPass(new RenderPass(this.stage.scene, this.camera.camera));
    this.particlePass = new ParticlePass(this.stage.scene, this.camera.camera);
    this.composer.addPass(this.particlePass);
    // Bloom runs at half resolution: it is a blur, nobody can see the difference.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth / 2, window.innerHeight / 2), 0.48, 0.65, 0.85);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.stage.shakeRoot.add(this.vfx.group);
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2);
      this.lightPool.push(light);
      this.stage.scene.add(light);
    }
    this.input = new PlayerInput(canvas);

    window.addEventListener('resize', () => {
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.composer.setSize(window.innerWidth, window.innerHeight);
      this.bloom.resolution.set(window.innerWidth / 2, window.innerHeight / 2);
      this.camera.resize(window.innerWidth / window.innerHeight);
    });
    requestAnimationFrame(this.loop);
  }

  /** Combat audio needs a user gesture before its AudioContext can start. */
  get sfx(): Sfx {
    if (!this.sfxInstance) this.sfxInstance = new Sfx(this.volume, true);
    this.sfxInstance.resume();
    return this.sfxInstance;
  }

  setVolume(v: number): void {
    this.volume = v;
    this.sfxInstance?.setVolume(v);
  }

  stopAudio(): void {
    this.sfxInstance?.jetStop();
    this.sfxInstance?.stopAmbience();
  }

  /**
   * Compiles every shader `root` (default: the whole scene) needs, so the first
   * frames don't stall. Two things matter: the shaders are built for the
   * composer's target, which is a different program from drawing straight to
   * the screen (compiling for the canvas warms nothing the match actually
   * draws), and hidden objects count too, since pooled effects start hidden.
   * Where the browser compiles in parallel this barely touches the main thread.
   * With `wait`, the promise settles once every program is linked; leave it off
   * for short-lived objects, whose materials may be disposed before then.
   */
  warmUp(): Promise<unknown> {
    const hidden: THREE.Object3D[] = [];
    this.stage.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer.readBuffer);
    const done = Promise.all([
      this.renderer.compileAsync(this.stage.scene, this.camera.camera),
      this.renderer.compileAsync(this.shaderKeep, this.camera.camera, this.stage.scene),
    ]).catch(() => undefined);
    this.renderer.setRenderTarget(prev);
    for (const o of hidden) o.visible = false;
    return done;
  }

  /**
   * Effects build fresh materials and dispose them when they fade, and
   * disposing the last user of a shader throws the compiled program away, so
   * every match paid for them again. This keeps one material per kind of
   * effect alive for the session (from a throwaway effects layer: their
   * dispose is switched off), and `warmUp` compiles them with the scene.
   */
  keepShaders(root: THREE.Object3D): void {
    root.traverse((o) => {
      const r = o as THREE.Mesh;
      if (!r.material) return;
      for (const m of Array.isArray(r.material) ? r.material : [r.material]) {
        const color = r.geometry?.attributes.color;
        const key = [o.type, m.type, m.transparent, m.blending, m.side, m.vertexColors, m.alphaTest > 0, m.toneMapped, m.depthWrite,
          'map' in m && m.map ? 1 : 0, color?.itemSize ?? 0, m.customProgramCacheKey(), JSON.stringify((m as THREE.ShaderMaterial).defines ?? {})].join('|');
        if (this.keptKeys.has(key)) continue;
        this.keptKeys.add(key);
        m.dispose = () => undefined;
        const keep = r.clone(false);
        keep.material = m;
        keep.visible = true;
        this.shaderKeep.add(keep);
      }
    });
  }

  private setQuality(level: number): void {
    this.quality = level;
    const q = QUALITY[level];
    this.composer.setPixelRatio(q.ratio());
    this.bloom.enabled = q.bloom;
    this.renderer.shadowMap.enabled = q.shadows;
    particleSettings.density = q.particles;
    this.particlePass.haze = q.haze;
    this.stage.scene.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m) m.needsUpdate = true; });
  }

  /** Drops a quality level after ~2s of slow frames while something is moving. */
  private watchFrameRate(rawDt: number): void {
    if (rawDt > 0.25 || this.dimmed || this.quality >= QUALITY.length - 1) return; // hidden tab or menu
    this.frameEma += (rawDt - this.frameEma) * 0.05;
    this.slowFor = this.frameEma > 1 / 45 ? this.slowFor + rawDt : 0;
    if (this.slowFor > 2) { this.slowFor = 0; this.frameEma = 1 / 60; this.setQuality(this.quality + 1); }
  }

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    const rawDt = (now - this.last) / 1000;
    const dt = Math.min(rawDt, 0.1);
    this.last = now;
    this.watchFrameRate(rawDt);
    if (this.warming) return;
    this.elapsed += dt;
    if (this.owner) this.owner.frame(dt, this.elapsed);
    else {
      if (this.dimmed) return;
      this.camera.orbit(this.elapsed);
    }
    this.stage.update(dt, this.elapsed);
    energyClock.value = this.elapsed;
    this.syncLights();
    flushSkins();
    this.composer.render();
  };

  /** Copies the brightest effect glows into the fixed light pool; see `lightPool`. */
  private syncLights(): void {
    const found = this.effectLights;
    found.length = 0;
    this.vfx.group.traverse((o) => {
      if (!(o as THREE.PointLight).isPointLight) return;
      o.visible = false;
      for (let p = o.parent; p && p !== this.vfx.group; p = p.parent) if (!p.visible) return;
      found.push(o as THREE.PointLight);
    });
    found.sort((a, b) => b.intensity - a.intensity);
    this.lightPool.forEach((light, i) => {
      const src = found[i];
      light.intensity = src ? src.intensity : 0;
      if (!src) return;
      light.color.copy(src.color);
      light.distance = src.distance;
      light.decay = src.decay;
      light.position.copy(src.getWorldPosition(this.lightPos));
    });
  }
}
