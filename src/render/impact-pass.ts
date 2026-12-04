/**
 * The anime impact pass: full-screen punctuation for the biggest moments.
 *
 *  - IMPACT FRAME: for 1–2 frames on a heavy hit, a KO or an ultimate release
 *    the picture snaps to a flat two-tone frame — either a flat flash in the
 *    element's colour, or the scene's own silhouette, posterised and inverted
 *    (dark shapes on a bright field). Then it snaps straight back. It's a cut,
 *    not a fade.
 *  - RADIAL SPEED LINES: ink streaks rushing in toward a focus point, for
 *    dashes and ultimate casts. They crawl every frame and thin out as they die.
 *  - CHROMATIC PUNCH: a brief radial RGB split that kicks with the hit and
 *    eases off in ~0.15 s.
 *
 * Standalone: nothing here knows about the engine. To wire it in (engine.ts,
 * done by the main session):
 *
 *   import { ImpactPass } from '@/render/impact-pass';
 *   // after the bloom pass and the OutputPass, before (or after) the grade pass:
 *   this.impact = new ImpactPass();
 *   this.composer.addPass(this.impact);
 *
 *   // each frame, with the events the vfx layer consumed (match-view already
 *   // has both); `project` maps a world point to 0..1 screen UV:
 *   engine.impact.consume(world, events, (x, y, z) => engine.toScreen(x, y, z));
 *   // or trigger directly:
 *   engine.impact.trigger('heavy', 0.8, { x: 0.5, y: 0.5 }, 0xff8030);
 *
 * It renders after the composer's readBuffer like any ShaderPass, so it needs
 * no resize handling. With every effect idle it costs one copy pass; set
 * `enabled = false` on low quality tiers to skip even that.
 *
 * Trigger kinds:
 *   'heavy'    — heavy hit: impact frame (flat flash) + chroma, both scaled by the hit
 *   'mid'      — a solid mid-weight hit: a faint one-frame tint, a little chroma
 *   'ko'       — knockout / ring-out: two-frame inverted silhouette + chroma + lines
 *   'ultimate' — ultimate release: two-frame inverted silhouette + lines + chroma
 *   'cast'     — ultimate windup: speed lines only, held a little longer
 *   'dash'     — dash/burst movement: light speed lines
 *   'chroma'   — chromatic punch only
 *   'finale'   — the round's last knockout: the frame drops to two tones for about a second
 */
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import type { SimEvent, WorldState } from '@/sim/types';
import { activeAbilityOf, getKit } from '@/data/elements';

export type ImpactKind = 'heavy' | 'mid' | 'ko' | 'ultimate' | 'cast' | 'dash' | 'chroma' | 'finale';

const SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uFlash: { value: 0 },
    uFlashAmt: { value: 1 },
    uFlashMode: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uLines: { value: 0 },
    uLineSeed: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uChroma: { value: 0 },
    uAspect: { value: 1 },
    uDuo: { value: 0 },
    uDuoColor: { value: new THREE.Color(1, 0.6, 0.3) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uFlash;
    uniform float uFlashAmt;
    uniform float uFlashMode;
    uniform vec3 uFlashColor;
    uniform float uLines;
    uniform float uLineSeed;
    uniform vec2 uCenter;
    uniform float uChroma;
    uniform float uAspect;
    uniform float uDuo;
    uniform vec3 uDuoColor;
    varying vec2 vUv;

    float hash(float n) { return fract(sin(n) * 43758.5453); }

    void main() {
      vec2 d = vUv - uCenter;
      vec2 da = vec2(d.x * uAspect, d.y);
      float r = length(da);

      // Chromatic punch: split red out and blue in along the radius.
      vec3 col;
      if (uChroma > 0.001) {
        vec2 off = d * uChroma * 0.028;
        col.r = texture2D(tDiffuse, vUv + off).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, vUv - off).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Radial speed lines: angular cells, each a thin wedge with its own
      // length, re-rolled every frame by the seed so they crackle.
      if (uLines > 0.001) {
        float ang = atan(da.y, da.x);
        float cells = 150.0;
        float cell = floor((ang / 6.28318 + 0.5) * cells);
        float f = fract((ang / 6.28318 + 0.5) * cells);
        float h = hash(cell * 1.7 + uLineSeed);
        float on = step(0.55, h);
        float width = 0.12 + 0.3 * hash(cell + uLineSeed * 3.1);
        float wedge = step(abs(f - 0.5), width * 0.5);
        // Lines start some way from the focus and run off-screen; stronger
        // lines reach further in.
        float inner = mix(0.62, 0.26, hash(cell * 2.3 + uLineSeed) * uLines);
        float radial = smoothstep(inner, inner + 0.08, r);
        float line = on * wedge * radial * uLines;
        // Ink-dark over bright areas, white over dark ones, like hand-drawn lines.
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 ink = lum > 0.45 ? vec3(0.05, 0.04, 0.06) : vec3(1.0);
        col = mix(col, ink, clamp(line, 0.0, 1.0) * 0.85);
      }

      // Finale: two flat tones, ink shapes on a pale field tinted by the winner.
      if (uDuo > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 light = mix(vec3(1.0, 0.95, 0.86), uDuoColor, 0.3);
        vec3 dark = uDuoColor * 0.16 + vec3(0.03, 0.02, 0.05);
        col = mix(col, lum > 0.3 ? light : dark, uDuo);
      }

      // Impact frame.
      if (uFlash > 0.001) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 frame;
        if (uFlashMode < 0.5) {
          // Flat flash: the element colour, the brightest shapes knocked to white.
          frame = mix(uFlashColor, vec3(1.0), step(0.6, lum));
        } else {
          // Inverted silhouette: bright field, everything lit becomes ink.
          float shape = step(0.22, lum);
          vec3 field = mix(vec3(1.0), uFlashColor, 0.25);
          frame = mix(field, vec3(0.04, 0.03, 0.06), shape);
          // A hot rim where the silhouette meets the field.
          frame = mix(frame, uFlashColor, step(0.22, lum) * (1.0 - step(0.3, lum)));
        }
        col = mix(col, frame, uFlash * uFlashAmt);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class ImpactPass extends Pass {
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  /** Frames left on the current impact frame. */
  private flashFrames = 0;
  private flashMode = 0;
  private lines = 0;
  private linesHold = 0;
  private chroma = 0;
  private duo = 0;
  private duoHold = 0;
  /** Heavy hits above this normalised weight get an impact frame. */
  heavyWeight = 0.85;
  /** Hits from here to heavyWeight get the low-intensity 'mid' punctuation. */
  midWeight = 0.45;
  /** How strongly the current impact frame shows, 0..1. */
  private flashAmt = 1;
  /** Last time a hit flashed the screen: at most one hit flash per window keeps busy fights readable. */
  private lastHitFlash = -1e9;

  constructor() {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SHADER.uniforms),
      vertexShader: SHADER.vertexShader,
      fragmentShader: SHADER.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  /**
   * Fires an effect. `strength` is 0..1; `center` is the focus in screen UV
   * (0..1, origin bottom-left), defaulting to the middle; `color` tints the
   * flash.
   */
  trigger(kind: ImpactKind, strength = 1, center?: { x: number; y: number }, color = 0xffffff): void {
    const s = THREE.MathUtils.clamp(strength, 0, 1);
    const u = this.material.uniforms;
    if (center) (u.uCenter.value as THREE.Vector2).set(center.x, center.y);
    switch (kind) {
      case 'heavy':
        this.flash(1, 0, color, 0.75 + 0.25 * s);
        this.chroma = Math.max(this.chroma, 0.3 + s * 0.45);
        break;
      case 'mid':
        // Never interrupts a stronger frame already showing.
        if (this.flashFrames <= 0) this.flash(1, 0, color, 0.12 + 0.2 * s);
        this.chroma = Math.max(this.chroma, 0.12 + s * 0.25);
        break;
      case 'ko':
        this.flash(2, 1, color);
        this.chroma = Math.max(this.chroma, 1.2);
        this.lines = Math.max(this.lines, 0.9);
        this.linesHold = Math.max(this.linesHold, 0.12);
        break;
      case 'ultimate':
        this.flash(2, 1, color);
        this.chroma = Math.max(this.chroma, 1 + s * 0.4);
        this.lines = Math.max(this.lines, 1);
        this.linesHold = Math.max(this.linesHold, 0.2);
        break;
      case 'cast':
        this.lines = Math.max(this.lines, 0.55 + s * 0.4);
        this.linesHold = Math.max(this.linesHold, 0.25 + s * 0.35);
        break;
      case 'dash':
        this.lines = Math.max(this.lines, 0.35 + s * 0.35);
        this.linesHold = Math.max(this.linesHold, 0.05);
        break;
      case 'chroma':
        this.chroma = Math.max(this.chroma, s * 1.4);
        break;
      case 'finale':
        this.duo = 1;
        this.duoHold = Math.max(0.3, s);
        (u.uDuoColor.value as THREE.Color).setHex(color);
        this.lines = Math.max(this.lines, 0.7);
        this.linesHold = Math.max(this.linesHold, 0.3);
        break;
    }
  }

  private flash(frames: number, mode: number, color: number, amount = 1): void {
    // An inverted frame outranks a flat one if both land together.
    if (this.flashFrames > 0 && this.flashMode > mode) return;
    this.flashAmt = this.flashFrames > 0 ? Math.max(this.flashAmt, amount) : amount;
    this.flashFrames = Math.max(this.flashFrames, frames);
    this.flashMode = mode;
    (this.material.uniforms.uFlashColor.value as THREE.Color).setHex(color);
  }

  /**
   * Reads a tick's sim events and fires the matching effects. `project` maps a
   * world point to screen UV (0..1, origin bottom-left) so the lines and the
   * split centre on the action; omit it to centre on the screen.
   */
  consume(world: WorldState, events: SimEvent[], project?: (x: number, y: number, z: number) => { x: number; y: number }): void {
    const at = (x: number, y: number, z: number) => project?.(x, y, z);
    for (const e of events) {
      switch (e.type) {
        case 'hit':
          if (e.weight >= this.heavyWeight && performance.now() - this.lastHitFlash > 900) {
            this.lastHitFlash = performance.now();
            // Strength from the damage itself, so a 40-damage heavy outshines a 20.
            this.trigger('heavy', Math.min(1, e.damage / 40), at(e.pos.x, 1.1, e.pos.z), getKit(e.element).color);
          } else if (e.weight >= this.midWeight && performance.now() - this.lastHitFlash > 350) {
            this.lastHitFlash = performance.now();
            this.trigger('mid', (e.weight - this.midWeight) / (this.heavyWeight - this.midWeight), at(e.pos.x, 1.1, e.pos.z), getKit(e.element).color);
          }
          break;
        case 'ringOut':
        case 'fall': {
          const f = world.fighters[e.fighter];
          if (f) this.trigger('ko', 1, at(f.pos.x, f.y + 1, f.pos.z), getKit(f.element).color);
          break;
        }
        case 'cast': {
          const f = world.fighters[e.fighter];
          const def = f && activeAbilityOf(f, e.ability);
          if (!f || !def) break;
          if (def.slot === 'ultimate') this.trigger('cast', Math.min(1, (def.castTime ?? 0.6) / 1.2), at(f.pos.x, f.y + 1.2, f.pos.z));
          else if (def.kind === 'dash') this.trigger('dash', 0.3, at(f.pos.x, f.y + 1, f.pos.z));
          break;
        }
        case 'release': {
          const f = world.fighters[e.fighter];
          const def = f && activeAbilityOf(f, e.ability);
          if (f && def?.slot === 'ultimate') this.trigger('ultimate', 1, at(f.pos.x, f.y + 1.2, f.pos.z), getKit(f.element).color);
          break;
        }
        case "dodge":
          break;
        default:
          break;
      }
    }
  }

  /** True while any effect is on screen. */
  get active(): boolean {
    return this.flashFrames > 0 || this.lines > 0.001 || this.chroma > 0.001 || this.duo > 0.001;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime = 1 / 60,
  ): void {
    const dt = Math.min(0.1, deltaTime || 1 / 60);
    const u = this.material.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.uAspect.value = readBuffer.width / Math.max(1, readBuffer.height);

    u.uFlash.value = this.flashFrames > 0 ? 1 : 0;
    u.uFlashAmt.value = this.flashAmt;
    u.uFlashMode.value = this.flashMode;
    if (this.flashFrames > 0) this.flashFrames--;

    u.uLines.value = this.lines;
    u.uLineSeed.value = Math.floor(performance.now() / 33) % 997;
    if (this.linesHold > 0) this.linesHold -= dt;
    else this.lines = Math.max(0, this.lines - dt * 5);

    u.uDuo.value = this.duo;
    if (this.duoHold > 0) this.duoHold -= dt;
    else this.duo = Math.max(0, this.duo - dt * 3.5);

    u.uChroma.value = this.chroma;
    this.chroma = Math.max(0, this.chroma - dt * 8);

    if (this.renderToScreen) {
      renderer.setRenderTarget(null);
    } else {
      renderer.setRenderTarget(writeBuffer);
      if (this.clear) renderer.clear();
    }
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
