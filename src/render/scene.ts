import * as THREE from 'three';
import { ARENA } from '@/data/arena';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft } from './geometry';
import {
  PALETTE,
  fire,
  getSparkTexture,
  glow,
  makeCourtTexture,
  makeSkyTexture,
  makeSkylineTexture,
  makeSunburstTexture,
  cel,
  toon,
} from './materials';

interface Lamp {
  housing: THREE.Mesh;
  /** Per-lamp phase so the bank never flickers in lockstep. */
  phase: number;
  /** The soft light cone this lamp throws onto the deck. */
  beam: THREE.ShaderMaterial;
}

const W = ARENA.halfWidth;
const L = ARENA.halfLength;

/** Stand geometry, shared by the stands, the corner towers and the bridges. */
const STAND = {
  rows: 12,
  run: 1.35,
  rise: 0.95,
  base: -2.4,
  /** Inner edge of the side (X) stands and the end (Z) stands. */
  innerX: W + 9.5,
  innerZ: L + 12.5,
  /** Half-span of each block along its own length. */
  spanX: L + 11,
  spanZ: W + 8,
} as const;

/**
 * The element each corner of the hall belongs to. Cool elements sit behind the
 * -Z (cool rope) half and warm ones behind +Z, so the corners agree with the
 * ropes about whose end is whose. Index i maps to x = i % 2 ? + : -, z = i < 2 ? - : +.
 */
const CORNER_ELEMENTS: { color: number; glyph: 'water' | 'air' | 'earth' | 'fire' }[] = [
  { color: 0x40cfff, glyph: 'water' },
  { color: 0x9dffe4, glyph: 'air' },
  { color: 0xc9ad69, glyph: 'earth' },
  { color: 0xff713a, glyph: 'fire' },
];

/** A white element glyph inside a ring, on transparent canvas, for tinting. */
const makeGlyphTexture = (glyph: 'water' | 'air' | 'earth' | 'fire'): THREE.Texture => {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d')!;
  g.strokeStyle = g.fillStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  g.lineWidth = 10;
  g.beginPath(); g.arc(128, 128, 118, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 4;
  g.beginPath(); g.arc(128, 128, 102, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 14;
  g.beginPath();
  if (glyph === 'fire') {
    g.moveTo(128, 46);
    g.bezierCurveTo(176, 100, 190, 150, 160, 190);
    g.bezierCurveTo(140, 214, 116, 214, 96, 190);
    g.bezierCurveTo(70, 160, 86, 120, 108, 104);
    g.bezierCurveTo(108, 130, 120, 146, 134, 150);
    g.bezierCurveTo(146, 120, 140, 84, 128, 46);
    g.fill();
  } else if (glyph === 'water') {
    for (const y of [92, 128, 164]) {
      g.moveTo(58, y);
      g.bezierCurveTo(84, y - 26, 104, y - 26, 128, y);
      g.bezierCurveTo(152, y + 26, 172, y + 26, 198, y);
    }
    g.stroke();
  } else if (glyph === 'earth') {
    g.moveTo(70, 160); g.lineTo(186, 160); g.lineTo(186, 96); g.lineTo(70, 96); g.closePath();
    g.moveTo(98, 128); g.lineTo(158, 128);
    g.moveTo(128, 96); g.lineTo(128, 160);
    g.stroke();
  } else {
    // Air: an opening spiral.
    for (let a = 0; a < Math.PI * 4.2; a += 0.08) {
      const r = 8 + a * 6.2;
      const x = 128 + Math.cos(a) * r;
      const y = 128 + Math.sin(a) * r;
      if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

/** Places a merged-able geometry along a world segment (local +Y → a..b). */
const alongSegment = (geo: THREE.BufferGeometry, a: THREE.Vector3, b: THREE.Vector3): THREE.BufferGeometry => {
  const dir = new THREE.Vector3().subVectors(b, a);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const m = new THREE.Matrix4().compose(a.clone().addScaledVector(dir, 0.5), q, new THREE.Vector3(1, 1, 1));
  return geo.applyMatrix4(m);
};

/**
 * The arena: a raised rectangular court in a dark industrial hall.
 *
 * Built entirely from procedural geometry and canvas-generated textures — no
 * external assets, so the whole look is version-controlled as text and carries
 * no licensing risk.
 *
 * The play surface is at y = 0 and everything structural hangs below it. That
 * is load-bearing: the simulation assumes the ground plane is y = 0, so the
 * deck is raised by building the world DOWN from the court, never by lifting
 * the court up.
 */
export class Stage {
  readonly scene = new THREE.Scene();
  /** Everything that should shake on impact. */
  readonly shakeRoot = new THREE.Group();

  private readonly lamps: Lamp[] = [];
  private readonly towerLanterns: THREE.MeshBasicMaterial[] = [];
  private readonly embers: THREE.Points;
  private readonly emberVelocities: Float32Array;
  private readonly warningMaterial: THREE.MeshBasicMaterial;
  private readonly centreStrip: THREE.Mesh;
  private readonly crowd: THREE.InstancedMesh;
  private readonly crowdUniforms = { uTime: { value: 0 }, uHype: { value: 0.25 } };
  private hype = 0;
  private readonly poolUniforms = { uTime: { value: 0 } };

  constructor() {
    // Denser than the old disc arena: the hall should swallow the far end of
    // the deck, which is what sells the scale of a long rectangle.
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.012);
    this.scene.add(this.shakeRoot);

    this.scene.add(this.buildSky());

    const deck = this.buildDeck();
    this.warningMaterial = deck.warningMaterial;
    this.centreStrip = deck.centreStrip;
    this.shakeRoot.add(deck.group);

    this.shakeRoot.add(this.buildRopes());
    this.shakeRoot.add(this.buildUnderstructure());
    // League cameras roam the whole hall (sky, crane, broadcast), so nothing
    // spans the court overhead: the lamps stand at the corners instead.
    this.shakeRoot.add(this.buildLamps());
    const stands = this.buildStands();
    this.crowd = stands.crowd;
    this.shakeRoot.add(stands.group);
    this.buildPool();

    const { points, velocities } = this.buildEmbers();
    this.embers = points;
    this.emberVelocities = velocities;
    this.scene.add(points);

    this.shakeRoot.add(this.buildGround());
    this.shakeRoot.add(this.buildCornerTowers());
    this.shakeRoot.add(this.buildBridges());

    // Four floating elemental seals frame the court without blocking the fight.
    // Same corner order as the towers, so each seal floats in front of its own.
    CORNER_ELEMENTS.forEach(({ color }, i) => {
      const seal = new THREE.Group();
      seal.position.set((i % 2 ? 1 : -1) * (W + 5), 6.5, (i < 2 ? -1 : 1) * (L + 4));
      for (let j = 0; j < 3; j++) {
        const arc = new THREE.Mesh(new THREE.TorusGeometry(2.2 + j * 0.25, 0.025, 8, 96, Math.PI * 1.65), fire(color, 0.4));
        arc.rotation.z = j * 2.1;
        seal.add(arc);
      }
      seal.lookAt(0, 3, 0);
      this.shakeRoot.add(seal);
    });
    this.addLights();
  }

  /** Animated arena elements: lamp flicker, dust drift, edge pulse. */
  update(dt: number, elapsed: number): void {
    for (const l of this.lamps) {
      // Arc lamps hum and wobble rather than dance. Two octaves is plenty —
      // any more and they read as torches, which is the wrong century.
      const f =
        Math.sin(elapsed * 8.3 + l.phase) * 0.6 + Math.sin(elapsed * 21.1 + l.phase * 2.3) * 0.4;
      (l.housing.material as THREE.MeshBasicMaterial).opacity = 0.9 + f * 0.08;
      l.beam.uniforms.uOpacity.value = 0.075 + f * 0.01;
    }
    // Tower lanterns breathe slowly, each on its own beat.
    this.towerLanterns.forEach((m, i) => {
      m.opacity = 0.82 + Math.sin(elapsed * 1.3 + i * 1.7) * 0.12;
    });

    this.updateEmbers(dt);

    // The crowd bounces harder after big moments, then settles back to a murmur.
    this.hype = Math.max(0, this.hype - dt * 0.35);
    this.crowdUniforms.uTime.value = elapsed;
    this.crowdUniforms.uHype.value = 0.22 + this.hype;
    this.poolUniforms.uTime.value = elapsed;

    // The edge warning pulses because falling off is a loss condition. It only
    // paints the two short ends now — the rails are safe.
    const pulse = 0.55 + Math.sin(elapsed * 1.5) * 0.12;
    this.warningMaterial.opacity = pulse * 0.65;
    (this.centreStrip.material as THREE.MeshBasicMaterial).opacity =
      0.7 + Math.sin(elapsed * 2.1) * 0.08;
  }

  /** A big moment: the crowd jumps. Amount stacks up to a cap. */
  cheer(amount = 1): void {
    this.hype = Math.min(1.2, this.hype + amount);
  }

  /** Share of seats filled — the Mudpit is sparse, the Grand Arena packed. */
  setCrowd(fill: number): void {
    this.crowd.count = Math.round(this.crowd.instanceMatrix.count * Math.max(0, Math.min(1, fill)));
  }

  // ------------------------------------------------------------------ //

  private buildSky(): THREE.Group {
    // Painted dusk dome: deep indigo overhead, a warm amber band at the
    // horizon where the harbour city sits. The hall is open to the evening.
    const group = new THREE.Group();
    const geo = new THREE.SphereGeometry(160, 32, 16);
    const mat = new THREE.MeshBasicMaterial({
      map: makeSkyTexture('#120f24', '#3a2a4a', '#2a1a22', 'rgba(255,160,90,0.55)'),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.position.y = 20;
    group.add(sky);

    // The skyline: three silhouette rings at different radii, so it slides
    // with real parallax as the cameras move. Far ring first so the nearer
    // ones draw over it.
    const rings: [0 | 1 | 2, number, number, number][] = [[0, 150, 34, 2], [1, 128, 26, 3], [2, 108, 16, 4]];
    rings.forEach(([layer, radius, height, repeat], i) => {
      const tex = makeSkylineTexture(layer);
      tex.repeat.set(repeat, 1);
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, height, 64, 1, true),
        new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, toneMapped: false }),
      );
      // Bottom edge sits just under the pool so no gap shows at low angles.
      ring.position.y = -6 + height / 2;
      ring.rotation.y = i * 1.3;
      ring.renderOrder = -10 + i;
      group.add(ring);
    });
    return group;
  }

  /**
   * The court: painted deck, glowing centre line, kerb, and the pulsing edge
   * warning. The last two are handed back so they can animate.
   */
  private buildDeck(): {
    group: THREE.Group;
    warningMaterial: THREE.MeshBasicMaterial;
    centreStrip: THREE.Mesh;
  } {
    const group = new THREE.Group();

    const geo = new THREE.PlaneGeometry(W * 2, L * 2);
    geo.rotateX(-Math.PI / 2);
    const court = new THREE.Mesh(geo, toon(0xffffff, { map: makeCourtTexture() }));
    court.receiveShadow = true;
    group.add(court);

    // The lit centre line. A real emissive strip rather than paint, so it
    // carries into the dark the way the reference does.
    const stripGeo = new THREE.PlaneGeometry(W * 2, 0.34);
    stripGeo.rotateX(-Math.PI / 2);
    const centreStrip = new THREE.Mesh(stripGeo, glow(PALETTE.centreLine, 0.72));
    centreStrip.position.y = 0.02;
    group.add(centreStrip);

    // Edge warning across the SHORT ENDS ONLY. The long sides are roped and
    // bounce you back, so painting them with the same lethal-edge tell was
    // teaching the exact opposite of how the arena now behaves. Two bands, one
    // behind each fighter, marking the ground that actually drops away.
    const warningMaterial = glow(PALETTE.edge, 0.2);
    warningMaterial.depthWrite = false;
    for (const side of [-1, 1]) {
      const bandGeo = new THREE.PlaneGeometry(W * 2, ARENA.edgeMargin);
      bandGeo.rotateX(-Math.PI / 2);
      const band = new THREE.Mesh(bandGeo, warningMaterial);
      band.position.set(0, 0.015, side * (L - ARENA.edgeMargin / 2));
      group.add(band);
      // Chevrons make the open drop legible even without bloom or colour cues.
      for (let x = -W + 2; x < W; x += 3) {
        const triangle = new THREE.Shape();
        triangle.moveTo(-0.35, 0); triangle.lineTo(0.35, 0); triangle.lineTo(0, 0.65); triangle.closePath();
        const marker = new THREE.Mesh(new THREE.ShapeGeometry(triangle), new THREE.MeshBasicMaterial({ color: 0xf2cf86, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }));
        marker.rotation.x = -Math.PI / 2; marker.rotation.z = side > 0 ? Math.PI : 0;
        marker.position.set(x, 0.04, side * (L - 1.1)); group.add(marker);
      }
    }

    // Glowing kerb along the two lethal ends. The rails get their own lit
    // treatment in buildRopes — a boundary you can lean on should not look
    // like a boundary you can die to.
    for (const side of [-1, 1]) {
      const kerbGeo = new THREE.PlaneGeometry(W * 2 + 0.36, 0.34);
      kerbGeo.rotateX(-Math.PI / 2);
      const kerb = new THREE.Mesh(kerbGeo, glow(PALETTE.brass));
      kerb.position.set(0, 0.03, side * (L + 0.01));
      group.add(kerb);
    }

    return { group, warningMaterial, centreStrip };
  }

  /**
   * Rope rails down the two LONG sides only.
   *
   * The short ends are deliberately left open: the camera looks straight down
   * the long axis, and a rope across the far end would sit right through the
   * middle of the frame at the exact moment you are trying to read an incoming
   * shot. Readability beats symmetry — and it now matches the rules, because
   * the open ends are exactly the edges you can fall off.
   *
   * The ropes are lit from within so they read as something to be thrown into
   * rather than something to avoid.
   */
  private buildRopes(): THREE.Group {
    const group = new THREE.Group();
    const postMat = toon(PALETTE.brass);
    const capMat = toon(PALETTE.brassDark);
    const lensMat = glow(PALETTE.cream, 0.95);
    const heights = [0.62, 1.24, 1.86];
    // A stepped deco cap: three shrinking tiers and a lit finial, so each
    // post reads as fitted metalwork rather than a stick.
    const capGeo = mergeGeometries([
      new THREE.BoxGeometry(0.34, 0.1, 0.34).translate(0, 2.0, 0),
      new THREE.BoxGeometry(0.27, 0.1, 0.27).translate(0, 2.1, 0),
      new THREE.BoxGeometry(0.2, 0.1, 0.2).translate(0, 2.2, 0),
      new THREE.BoxGeometry(0.36, 0.08, 0.36).translate(0, 0.04, 0),
    ])!;
    const finialGeo = new THREE.OctahedronGeometry(0.1, 0).scale(1, 1.6, 1).translate(0, 2.38, 0);

    for (const side of [-1, 1]) {
      const x = side * (W + 0.35);

      // Five posts a side, at the corners, the centre line and the quarters.
      for (const t of [-1, -0.5, 0, 0.5, 1]) {
        const post = new THREE.Mesh(
          loft(
            [
              { y: 0, w: 0.22, d: 0.22 },
              { y: 1.95, w: 0.17, d: 0.17 },
            ],
            8,
          ),
          postMat,
        );
        post.position.set(x, 0, t * L);
        post.castShadow = true;
        group.add(post);
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.copy(post.position);
        group.add(cap);
        const finial = new THREE.Mesh(finialGeo, lensMat);
        finial.position.copy(post.position);
        group.add(finial);
      }

      // Ropes run in two spans, one per half, tinted to that half's team — so
      // the rail itself tells you whose ground you are backed onto.
      for (const half of [-1, 1]) {
        const colour = half < 0 ? PALETTE.ropeCool : PALETTE.ropeWarm;
        for (const y of heights) {
          const rope = new THREE.Mesh(
            new THREE.CylinderGeometry(0.1, 0.1, L, 8, 1),
            toon(colour),
          );
          rope.rotation.x = Math.PI / 2;
          rope.position.set(x, y, (half * L) / 2);
          group.add(rope);

          // A dim sheath around each rope. Cheap, and it is what separates a
          // live rail from a piece of scenery at the far end of the deck.
          const sheath = new THREE.Mesh(
            new THREE.CylinderGeometry(0.17, 0.17, L, 6, 1),
            fire(colour, 0.08),
          );
          sheath.rotation.x = Math.PI / 2;
          sheath.position.copy(rope.position);
          group.add(sheath);
        }
      }
    }

    return group;
  }

  /**
   * Everything below the court: a lacquered deco-green plinth with a gold
   * band under the deck lip and gold pilasters down its faces.
   */
  private buildUnderstructure(): THREE.Group {
    const group = new THREE.Group();
    const gold = toon(PALETTE.brass);

    // The lip immediately under the deck: the bright band that separates the
    // lit court from the dark body of the structure.
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(W * 2 + 0.9, 0.85, L * 2 + 0.9),
      toon(PALETTE.decoGreen),
    );
    apron.position.y = -0.44;
    apron.receiveShadow = true;
    group.add(apron);
    const band = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + 0.96, 0.12, L * 2 + 0.96), gold);
    band.position.y = -0.14;
    group.add(band);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(W * 2 + 0.2, 2.6, L * 2 + 0.2),
      toon(PALETTE.decoGreenDark),
    );
    body.position.y = -2.1;
    group.add(body);

    // Gold pilasters: vertical ribs on the long faces, a few on the ends.
    const ribs: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      for (let z = -L; z <= L + 0.01; z += L / 4) {
        ribs.push(new THREE.BoxGeometry(0.12, 2.5, 0.3).translate(side * (W + 0.14), -2.1, z));
      }
      for (const x of [-W * 0.6, 0, W * 0.6]) {
        ribs.push(new THREE.BoxGeometry(0.3, 2.5, 0.12).translate(x, -2.1, side * (L + 0.14)));
      }
    }
    group.add(new THREE.Mesh(mergeGeometries(ribs)!, gold));

    return group;
  }

  /**
   * The pool the deck stands in. Ring-outs land here (the sim scores them at
   * y = -2.5), so the surface sits just below that.
   *
   * Painted toon water rather than a glossy plane: flat teal bands that drift,
   * scrolling foam lines, and a white foam lip wherever the water meets the
   * deck plinth or the stands. One unlit shader, no reflections.
   */
  private buildPool(): void {
    const deep = new THREE.Color(0x0e2f3a);
    const mid = new THREE.Color(0x1b5662);
    const light = new THREE.Color(0x3f8f8e);
    const foam = new THREE.Color(0xd8efe4);
    const halfX = W + 9.5;
    const halfZ = L + 12.5;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.poolUniforms.uTime,
        uDeep: { value: deep }, uMid: { value: mid }, uLight: { value: light }, uFoam: { value: foam },
        uInner: { value: new THREE.Vector2(W + 0.12, L + 0.12) },
        uOuter: { value: new THREE.Vector2(halfX, halfZ) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uDeep, uMid, uLight, uFoam;
        uniform vec2 uInner, uOuter;
        varying vec2 vWorld;
        float boxDist(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
        void main() {
          vec2 p = vWorld;
          float t = uTime;
          // Two slow wave fields, posterised into flat bands.
          float w = sin(p.x * 0.45 + t * 0.6 + sin(p.y * 0.3 + t * 0.4) * 1.6)
                  + sin(p.y * 0.38 - t * 0.5 + sin(p.x * 0.25 - t * 0.3) * 1.4);
          w = w * 0.25 + 0.5;
          vec3 col = w < 0.38 ? uDeep : (w < 0.7 ? uMid : uLight);
          // Scrolling foam strokes: thin broken lines riding the wave crests.
          float crest = sin(p.x * 1.3 + p.y * 0.6 + t * 1.1 + sin(p.y * 0.9 + t) * 1.2);
          float broken = step(0.2, sin(p.x * 0.7 - p.y * 1.1 + t * 0.7));
          col = mix(col, uFoam, step(0.965, crest) * broken * 0.85);
          // Edge foam where the water meets the plinth and the stands, with a
          // wobbling lip so it reads as a painted line, not a hard border.
          float lip = 0.16 * sin(p.x * 2.1 + p.y * 1.7 + t * 2.0);
          float inner = boxDist(p, uInner);
          float outer = -boxDist(p, uOuter);
          float edge = min(inner, outer);
          col = mix(col, uFoam, 1.0 - step(0.55 + lip, edge));
          col = mix(col, uLight, (1.0 - step(1.25 + lip, edge)) * step(0.55 + lip, edge) * 0.7);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const geo = new THREE.PlaneGeometry(halfX * 2, halfZ * 2);
    geo.rotateX(-Math.PI / 2);
    const pool = new THREE.Mesh(geo, mat);
    pool.position.y = -2.6;
    this.shakeRoot.add(pool);
  }

  /**
   * Deco lamp standards at the four corners of the hall, outside the court.
   *
   * Tall gold-trimmed green columns, each carrying a stepped lantern. Nothing
   * spans the court, so the high league cameras keep a clean view of the deck.
   */
  private buildLamps(): THREE.Group {
    const group = new THREE.Group();
    const green = toon(PALETTE.decoGreen);
    const gold = toon(PALETTE.brass);
    const goldDark = toon(PALETTE.brassDark);

    const column = mergeGeometries([
      new THREE.BoxGeometry(1.2, 0.5, 1.2).translate(0, -2.35, 0),
      new THREE.BoxGeometry(0.9, 0.4, 0.9).translate(0, -1.9, 0),
      new THREE.CylinderGeometry(0.32, 0.4, 11, 8).translate(0, 3.8, 0),
    ])!;
    const rings = mergeGeometries([
      new THREE.CylinderGeometry(0.46, 0.46, 0.18, 8).translate(0, 0.5, 0),
      new THREE.CylinderGeometry(0.42, 0.42, 0.14, 8).translate(0, 6.5, 0),
      new THREE.BoxGeometry(1.0, 0.2, 1.0).translate(0, 9.4, 0),
      new THREE.BoxGeometry(0.7, 0.2, 0.7).translate(0, 12.9, 0),
      new THREE.BoxGeometry(0.5, 0.2, 0.5).translate(0, 13.1, 0),
      new THREE.ConeGeometry(0.12, 1.0, 6).translate(0, 13.7, 0),
    ])!;
    // The lantern: a tall lit glass box framed by gold fins.
    const lanternGeo = new THREE.BoxGeometry(0.8, 3.2, 0.8).translate(0, 11.1, 0);
    const finGeo = mergeGeometries(
      [0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return new THREE.BoxGeometry(0.1, 3.4, 0.1).translate(Math.cos(a) * 0.56, 11.1, Math.sin(a) * 0.56);
      }),
    )!;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const base = new THREE.Vector3(sx * (W + 6.5), 0, sz * (L + 7.5));
        const col = new THREE.Mesh(column, green);
        col.position.copy(base);
        col.castShadow = true;
        group.add(col);
        const trim = new THREE.Mesh(rings, gold);
        trim.position.copy(base);
        group.add(trim);
        const fins = new THREE.Mesh(finGeo, goldDark);
        fins.position.copy(base);
        group.add(fins);
        const housing = new THREE.Mesh(lanternGeo, glow(0xffe2a8, 0.92));
        housing.position.copy(base);
        group.add(housing);

        // A faint additive cone from the lantern down onto that corner's
        // quarter of the deck. Fades toward the floor and at grazing angles,
        // so it reads as haze in the air, not as a solid cone. The cameras
        // can fly through it without anything popping.
        const from = new THREE.Vector3(base.x, 10.4, base.z);
        const to = new THREE.Vector3(sx * 4.5, -0.2, sz * 7.5);
        const beamMat = new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color(0xffe2a8) }, uOpacity: { value: 0.075 } },
          vertexShader: /* glsl */ `
            varying float vAlong;
            varying float vFacing;
            void main() {
              vAlong = uv.y;
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vec3 n = normalize(normalMatrix * normal);
              vFacing = abs(dot(n, normalize(-mv.xyz)));
              gl_Position = projectionMatrix * mv;
            }`,
          fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            uniform float uOpacity;
            varying float vAlong;
            varying float vFacing;
            void main() {
              float a = uOpacity * pow(vAlong, 1.4) * smoothstep(0.05, 0.6, vFacing);
              gl_FragColor = vec4(uColor * a, 1.0);
            }`,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        });
        const beam = new THREE.Mesh(
          alongSegment(new THREE.CylinderGeometry(0.45, 6.5, from.distanceTo(to), 32, 1, true), to, from),
          beamMat,
        );
        beam.renderOrder = 5;
        group.add(beam);
        this.lamps.push({ housing, phase: Math.random() * Math.PI * 2, beam: beamMat });
      }
    }
    return group;
  }

  /**
   * The bowl: stepped stands on all four sides rising away from the pool, and
   * an instanced crowd that bounces in a vertex shader (one draw call, no
   * per-frame CPU work). Corners stay open and dark so the long-lens shots
   * have somewhere to look through.
   */
  private buildStands(): { group: THREE.Group; crowd: THREE.InstancedMesh } {
    const group = new THREE.Group();
    const ROWS = STAND.rows;
    const RUN = STAND.run; // depth of each step
    const RISE = STAND.rise;
    const BASE = STAND.base;
    // Detail geometry, merged per material so the extra structure costs a
    // handful of draw calls rather than hundreds.
    const stairGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    const parapetGeos: THREE.BufferGeometry[] = [];
    const copingGeos: THREE.BufferGeometry[] = [];
    const bulbGeos: THREE.BufferGeometry[] = [];
    /** Half-width of the tunnel mouth cut into the foot of each side stand. */
    const TUNNEL = 1.6;
    const TUNNEL_ROWS = 4;
    const stepMats = [toon(0x3a2e2a), toon(0x46372f)];
    const trimMat = toon(PALETTE.brass);
    // Back-wall light bands in the four element colours, so the bowl reads as a venue.
    const bandColors = [0xff713a, 0x40a8ff, 0x8fd14f, 0xffd166];
    const seats: { x: number; y: number; z: number; face: number }[] = [];
    const pillarMat = toon(PALETTE.brass);
    const sunburst = new THREE.MeshBasicMaterial({ map: makeSunburstTexture(), toneMapped: false });
    // A swallowtail banner: a tall strip with a notched hem and a gold rod.
    const bannerShape = new THREE.Shape();
    bannerShape.moveTo(-0.9, 1.6); bannerShape.lineTo(0.9, 1.6); bannerShape.lineTo(0.9, -1.4);
    bannerShape.lineTo(0, -0.8); bannerShape.lineTo(-0.9, -1.4); bannerShape.closePath();
    const bannerGeo = new THREE.ShapeGeometry(bannerShape);
    const bannerMats = [toon(PALETTE.ropeWarm, { side: THREE.DoubleSide }), toon(PALETTE.ropeCool, { side: THREE.DoubleSide })];

    // [inner distance, half-span, axis]: 'x' stands flank the long sides.
    const sides: [number, number, 'x' | 'z'][] = [[STAND.innerX, STAND.spanX, 'x'], [STAND.innerZ, STAND.spanZ, 'z']];
    let bandIndex = 0;
    for (const [inner, span, axis] of sides) {
      const place = (o: THREE.Object3D, sign: number, d: number, y: number) => {
        if (axis === 'x') o.position.set(sign * d, y, 0); else o.position.set(0, y, sign * d);
      };
      const box = (across: number, height: number, along: number) =>
        axis === 'x' ? new THREE.BoxGeometry(across, height, along) : new THREE.BoxGeometry(along, height, across);
      /** World point from (distance out from centre, height, position along the block). */
      const at = (sign: number, d: number, y: number, along: number) =>
        axis === 'x' ? new THREE.Vector3(sign * d, y, along) : new THREE.Vector3(along, y, sign * d);
      /** A box placed in world space, ready to merge. */
      const boxAt = (across: number, height: number, alongLen: number, p: THREE.Vector3) =>
        box(across, height, alongLen).translate(p.x, p.y, p.z);
      // Aisles line up with the pillars on the back wall, so the bowl reads as
      // bays: a stair runs up between every pair of pillars' worth of seats.
      const bays = Math.max(3, Math.round((span * 2) / 9));
      const bay = (span * 2) / bays;
      const aisles = Array.from({ length: bays - 1 }, (_, i) => -span + (i + 1) * bay);
      // Side stands have a players' tunnel at the centre line, under the stair.
      const hasTunnel = axis === 'x';
      for (const sign of [-1, 1]) {
        for (let r = 0; r < ROWS; r++) {
          const d = inner + r * RUN + RUN / 2;
          const top = BASE + (r + 1) * RISE;
          const height = top + 8;
          const step = new THREE.Mesh(box(RUN, height, span * 2), stepMats[r % 2]);
          place(step, sign, d, top - height / 2);
          group.add(step);
          if (r % 3 === 0) {
            const trim = new THREE.Mesh(box(0.08, 0.08, span * 2), trimMat);
            place(trim, sign, d - RUN / 2, top + 0.02);
            group.add(trim);
          }
          for (const aisle of aisles) {
            if (hasTunnel && Math.abs(aisle) < TUNNEL && r < TUNNEL_ROWS) continue;
            // A pale tread, plus a half-step on the back of the row below, the
            // way real stadium stairs split one tall seating row into two
            // climbable steps.
            stairGeos.push(boxAt(RUN, 0.07, 1.1, at(sign, d, top + 0.035, aisle)));
            if (r > 0 && !(hasTunnel && Math.abs(aisle) < TUNNEL && r === TUNNEL_ROWS)) {
              stairGeos.push(boxAt(RUN / 2, RISE / 2 + 0.07, 1.1, at(sign, d - RUN * 0.75, top - RISE * 0.75 + 0.035, aisle)));
            }
          }
          for (let a = -span + 0.5; a <= span - 0.5; a += 0.78) {
            if (aisles.some((x) => Math.abs(a - x) < 0.75)) continue;
            if (hasTunnel && Math.abs(a) < TUNNEL + 0.4 && r < TUNNEL_ROWS) continue;
            const along = a + (Math.random() - 0.5) * 0.18;
            const across = sign * (d + 0.15);
            seats.push(axis === 'x'
              ? { x: across, y: top, z: along, face: sign > 0 ? -Math.PI / 2 : Math.PI / 2 }
              : { x: along, y: top, z: across, face: sign > 0 ? Math.PI : 0 });
          }
        }
        // A gold handrail up the middle of every stair.
        for (const aisle of aisles) {
          const r0 = hasTunnel && Math.abs(aisle) < TUNNEL ? TUNNEL_ROWS : 0;
          const a = at(sign, inner + r0 * RUN + 0.3, BASE + (r0 + 1) * RISE + 0.85, aisle);
          const b = at(sign, inner + ROWS * RUN - 0.3, BASE + ROWS * RISE + 0.85, aisle);
          railGeos.push(alongSegment(new THREE.CylinderGeometry(0.035, 0.035, a.distanceTo(b), 6), a, b));
          for (let r = r0; r < ROWS; r += 3) {
            const y = BASE + (r + 1) * RISE;
            railGeos.push(boxAt(0.05, 0.85, 0.05, at(sign, inner + r * RUN + RUN / 2, y + 0.42, aisle)));
          }
        }

        // The parapet between the pool and the front row: lacquered green
        // with a gold coping, broken on the side stands for the tunnel bridge.
        const pd = inner - 0.25;
        const segs: [number, number][] = hasTunnel ? [[-span, -TUNNEL - 0.1], [TUNNEL + 0.1, span]] : [[-span, span]];
        for (const [s0, s1] of segs) {
          const mid = (s0 + s1) / 2;
          const len = s1 - s0;
          parapetGeos.push(boxAt(0.5, 2.4, len, at(sign, pd, -1.6, mid)));
          copingGeos.push(boxAt(0.66, 0.14, len, at(sign, pd, -0.36, mid)));
        }

        if (hasTunnel) {
          // The players' tunnel: a dark mouth in the foot of the stand, framed
          // in gold, with a lit lintel the bridge from the deck runs into.
          const mouth = new THREE.Mesh(box(1.7, 2.6, TUNNEL * 2 - 0.1), glow(0x060508));
          place(mouth, sign, inner + 0.75, 0.8);
          group.add(mouth);
          const roof = new THREE.Mesh(box(2.0, 0.28, TUNNEL * 2 + 0.7), toon(PALETTE.decoGreen));
          place(roof, sign, inner + 0.85, 2.25);
          group.add(roof);
          for (const e of [-1, 1]) {
            copingGeos.push(boxAt(0.5, 3.4, 0.4, at(sign, inner - 0.1, 0.55, e * (TUNNEL + 0.1))));
          }
          copingGeos.push(boxAt(0.55, 0.45, TUNNEL * 2 + 0.6, at(sign, inner - 0.12, 2.0, 0)));
          const lintel = new THREE.Mesh(box(0.06, 0.16, TUNNEL * 2 - 0.2), glow(PALETTE.centreLine, 0.95));
          place(lintel, sign, inner - 0.42, 2.0);
          group.add(lintel);
        }

        // Back wall with a band of light, closing the bowl off from the void.
        const backD = inner + ROWS * RUN + 0.5;
        const wallY = BASE + ROWS * RISE + 2;
        // Cornice along the wall top with a row of marquee bulbs on its lip.
        copingGeos.push(boxAt(1.6, 0.4, span * 2, at(sign, backD - 0.2, wallY + 5.1, 0)));
        for (let a = -span + 0.6; a < span; a += 1.2) {
          bulbGeos.push(new THREE.SphereGeometry(0.11, 6, 4).translate(...at(sign, backD - 1.02, wallY + 4.85, a).toArray()));
        }
        const wall = new THREE.Mesh(box(1, 10, span * 2), toon(PALETTE.decoGreen));
        place(wall, sign, backD, wallY);
        group.add(wall);
        const band = new THREE.Mesh(box(0.1, 0.35, span * 2), glow(bandColors[bandIndex++], 0.85));
        place(band, sign, backD - 0.55, BASE + ROWS * RISE + 6.4);
        group.add(band);
        // Deco bays along the wall: gold pillars between sunburst panels, and a
        // hanging banner in alternating team tones under every other panel.
        const bays = Math.max(3, Math.round((span * 2) / 9));
        const bay = (span * 2) / bays;
        for (let b = 0; b <= bays; b++) {
          const a = -span + b * bay;
          const pillar = new THREE.Mesh(box(0.5, 9, 0.7), pillarMat);
          pillar.position.set(0, wallY - 0.5, 0);
          if (axis === "x") pillar.position.set(sign * (backD - 0.6), wallY - 0.5, a); else pillar.position.set(a, wallY - 0.5, sign * (backD - 0.6));
          group.add(pillar);
          const capital = new THREE.Mesh(box(0.7, 0.35, 1.0), pillarMat);
          if (axis === "x") capital.position.set(sign * (backD - 0.65), wallY + 4.1, a); else capital.position.set(a, wallY + 4.1, sign * (backD - 0.65));
          group.add(capital);
          if (b === bays) break;
          const mid = a + bay / 2;
          const panel = new THREE.Mesh(new THREE.PlaneGeometry(bay * 0.8, bay * 0.4), sunburst);
          const py = BASE + ROWS * RISE + 4.4;
          if (axis === "x") { panel.position.set(sign * (backD - 0.52), py, mid); panel.rotation.y = -sign * Math.PI / 2; }
          else { panel.position.set(mid, py, sign * (backD - 0.52)); panel.rotation.y = sign > 0 ? Math.PI : 0; }
          group.add(panel);
          if (b % 2 === 0) {
            const banner = new THREE.Mesh(bannerGeo, bannerMats[(b / 2 + (sign > 0 ? 1 : 0)) % 2]);
            const by = BASE + ROWS * RISE + 0.6;
            if (axis === "x") { banner.position.set(sign * (backD - 0.56), by, mid); banner.rotation.y = -sign * Math.PI / 2; }
            else { banner.position.set(mid, by, sign * (backD - 0.56)); banner.rotation.y = sign > 0 ? Math.PI : 0; }
            group.add(banner);
          }
        }
      }
    }

    group.add(new THREE.Mesh(mergeGeometries(stairGeos)!, toon(0x7a6656)));
    group.add(new THREE.Mesh(mergeGeometries(railGeos)!, trimMat));
    const parapet = new THREE.Mesh(mergeGeometries(parapetGeos)!, toon(PALETTE.decoGreen));
    parapet.receiveShadow = true;
    group.add(parapet);
    group.add(new THREE.Mesh(mergeGeometries(copingGeos)!, trimMat));
    group.add(new THREE.Mesh(mergeGeometries(bulbGeos)!, glow(0xfff0c8, 0.95)));

    // One low-poly person, origin at the feet: legs, torso, two arms and a
    // head. Each vertex carries which PART it is (shirt, skin, trousers, hair)
    // so one instance colour becomes a whole outfit in the shader, and which
    // ARM it belongs to so arms can go up when the crowd cheers.
    const piece = (geo: THREE.BufferGeometry, part: (y: number) => number, arm = 0): THREE.BufferGeometry => {
      const g = geo.toNonIndexed();
      const pos = g.getAttribute('position');
      const parts = new Float32Array(pos.count);
      const arms = new Float32Array(pos.count).fill(arm);
      for (let i = 0; i < pos.count; i++) parts[i] = part(pos.getY(i));
      g.setAttribute('aPart', new THREE.BufferAttribute(parts, 1));
      g.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
      return g;
    };
    const SHIRT = 0, SKIN = 1, PANTS = 2, HAIR = 3;
    const pieces: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const leg = new THREE.BoxGeometry(0.13, 0.52, 0.15);
      leg.translate(side * 0.09, 0.26, 0);
      pieces.push(piece(leg, () => PANTS));
      const arm = new THREE.BoxGeometry(0.085, 0.46, 0.1, 1, 3, 1);
      arm.translate(side * 0.25, 0.99 - 0.23, 0);
      pieces.push(piece(arm, (y) => (y < 0.62 ? SKIN : SHIRT), side));
    }
    const torso = new THREE.CylinderGeometry(0.21, 0.16, 0.5, 7, 1);
    torso.translate(0, 0.77, 0);
    pieces.push(piece(torso, () => SHIRT));
    const head = new THREE.SphereGeometry(0.12, 8, 6);
    head.scale(1, 1.12, 1);
    head.translate(0, 1.17, 0);
    pieces.push(piece(head, (y) => (y > 1.2 ? HAIR : SKIN)));
    const fan = mergeGeometries(pieces)!;
    const mat = cel({ color: 0xffffff });
    const uniforms = this.crowdUniforms;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uHype = uniforms.uHype;
      const armRotate = (v: string) => `
          if (aArm != 0.0) {
            // Arms swing up and out from the shoulder: a little fidget at
            // rest, both arms in the air when the hall erupts.
            float cheer = smoothstep(0.45, 0.95, uHype * (0.55 + fract(sin(seed * 3.1) * 91.7)));
            float raise = aArm * (0.12 + cheer * (2.5 + 0.35 * sin(uTime * speed * 0.9 + phase)));
            float cr = cos(raise), sr = sin(raise);
            vec3 d = ${v} - pivot;
            ${v} = pivot + vec3(d.x * cr - d.y * sr, d.x * sr + d.y * cr, d.z);
          }`;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime;
          uniform float uHype;
          attribute float aPart;
          attribute float aArm;`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          float seed = float(gl_InstanceID) * 12.9898;
          float phase = fract(sin(seed) * 43758.5453) * 6.2831;
          float speed = 5.0 + fract(sin(seed * 1.7) * 1000.0) * 3.0;
          vec3 pivot = vec3(0.0);
          ${armRotate('objectNormal')}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          pivot = vec3(aArm * 0.25, 0.99, 0.0);
          ${armRotate('transformed')}
          transformed.y += max(0.0, sin(uTime * speed + phase)) * 0.3 * uHype;`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          float tone = fract(sin(float(gl_InstanceID) * 9.4887) * 4375.85);
          vec3 skin = mix(vec3(0.82, 0.55, 0.4), vec3(0.2, 0.11, 0.07), tone * tone);
          vec3 hair = mix(vec3(0.03, 0.025, 0.02), vec3(0.4, 0.24, 0.1), step(0.75, fract(tone * 17.0)));
          vec3 pants = vec3(0.06, 0.06, 0.09) * (0.8 + fract(tone * 31.0) * 1.6);
          if (aPart > 0.5) vColor = aPart < 1.5 ? skin : (aPart < 2.5 ? pants : hair);`);
    };
    // Shuffle so trimming .count for a small crowd empties seats at random.
    for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
    const crowd = new THREE.InstancedMesh(fan, mat, seats.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    // 1920s crowd: muted wool and linen tones, a few team-coloured scarves.
    const shirts = [0x8a3b32, 0x2f5f6a, 0x6b6a3a, 0xb08a4a, 0xd8ccb0, 0x4a3a52, 0x7a5236, 0x3a4a5e, 0x9a9488];
    seats.forEach((seat, i) => {
      q.setFromAxisAngle(up, seat.face);
      const k = 0.82 + Math.random() * 0.2;
      m.compose(pos.set(seat.x, seat.y, seat.z), q, scale.set(k, k, k));
      crowd.setMatrixAt(i, m);
      color.setHex(shirts[Math.floor(Math.random() * shirts.length)]).multiplyScalar(0.8 + Math.random() * 0.3);
      crowd.setColorAt(i, color);
    });
    crowd.frustumCulled = false;
    group.add(crowd);
    return { group, crowd };
  }

  /**
   * The ground the hall stands on. Without it, any high camera looked past the
   * stands into an empty purple void. A dark plaza fades into the fog, with a
   * ring of harbour water beyond it under the skyline.
   */
  private buildGround(): THREE.Group {
    const group = new THREE.Group();
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(78, 64).rotateX(-Math.PI / 2), toon(0x1a1620));
    plaza.position.y = -3.1;
    plaza.receiveShadow = true;
    group.add(plaza);
    // A gold kerb where the plaza meets the harbour.
    const kerb = new THREE.Mesh(new THREE.RingGeometry(77.6, 78.4, 96).rotateX(-Math.PI / 2), toon(PALETTE.brassDark));
    kerb.position.y = -3.08;
    group.add(kerb);
    // Stops short of the skyline rings: they draw without depth, so anything
    // past them would paint over the city.
    const harbour = new THREE.Mesh(new THREE.RingGeometry(78, 106, 96).rotateX(-Math.PI / 2), toon(0x0d2730));
    harbour.position.y = -3.6;
    group.add(harbour);
    // Paving: radial lines and rings, as one line set, faint enough to just
    // give the plaza scale from the sky cam.
    const pts: number[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push(Math.cos(a) * 50, 0, Math.sin(a) * 50, Math.cos(a) * 77, 0, Math.sin(a) * 77);
    }
    for (const r of [52, 60, 68, 76]) {
      for (let i = 0; i < 96; i++) {
        const a0 = (i / 96) * Math.PI * 2;
        const a1 = ((i + 1) / 96) * Math.PI * 2;
        pts.push(Math.cos(a0) * r, 0, Math.sin(a0) * r, Math.cos(a1) * r, 0, Math.sin(a1) * r);
      }
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x2c2633 }));
    lines.position.y = -3.08;
    group.add(lines);
    return group;
  }

  /**
   * Four elemental towers that close the corners of the bowl.
   *
   * The stands are four separate blocks, and their raw ends used to leave the
   * corners open onto nothing. Each corner now gets a solid deco base that
   * fills the gap between two blocks, and a stepped tower above it carrying its
   * element's glyph and a lit lantern — so the hall has a skyline of its own,
   * and every camera angle has one of the four elements somewhere in frame.
   *
   * All four sit well outside every scripted camera path (the crane orbits at
   * ~20u, the towers stand at ~48u) so nothing here can block a shot.
   */
  private buildCornerTowers(): THREE.Group {
    const group = new THREE.Group();
    const green = toon(PALETTE.decoGreen);
    const greenDark = toon(PALETTE.decoGreenDark);
    const gold = toon(PALETTE.brass);
    const goldDark = toon(PALETTE.brassDark);

    const x0 = STAND.spanZ; // where the end stands stop along X
    const z0 = STAND.spanX; // where the side stands stop along Z
    const xOut = STAND.innerX + STAND.rows * STAND.run + 1;
    const zOut = STAND.innerZ + STAND.rows * STAND.run + 1;
    // The pool's own corner; the chamfer passes just inside it so no gap shows.
    const cx = STAND.innerX;
    const cz = STAND.innerZ;
    const baseTop = 10;
    const bottom = -3.1;

    CORNER_ELEMENTS.forEach(({ color, glyph }, i) => {
      const sx = i % 2 ? 1 : -1;
      const sz = i < 2 ? -1 : 1;

      // The base: a block filling the corner, its inner corner chamfered to
      // face the court. Extruded straight up from the plaza.
      const outline: [number, number][] = [
        [x0 - 0.2, zOut],
        [x0 - 0.2, cz + 1.2],
        [cx + 1.2, z0 - 0.2],
        [xOut, z0 - 0.2],
        [xOut, zOut],
      ];
      // Extrude groups: [caps, sides]. Trim bands are gold only on their
      // sides, so the roof stays dark and the gold reads as a rim.
      const trim = [greenDark, gold];
      const extrude = (pad: number, height: number, y: number, mat: THREE.Material | THREE.Material[]) => {
        const shape = new THREE.Shape();
        // Pad the outline outward from its centre for trim bands.
        const mx = (x0 + xOut) / 2;
        const mz = (z0 + zOut) / 2;
        outline.forEach(([x, z], k) => {
          const px = x + Math.sign(x - mx) * pad;
          const pz = z + Math.sign(z - mz) * pad;
          // Shape lives in XY; rotating -90° about X sends shape-Y to -Z.
          if (k === 0) shape.moveTo(sx * px, -sz * pz); else shape.lineTo(sx * px, -sz * pz);
        });
        shape.closePath();
        const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.y = y;
        group.add(mesh);
        return mesh;
      };
      extrude(0, baseTop - bottom, bottom, greenDark).receiveShadow = true;
      extrude(0.15, 0.35, baseTop - 0.35, trim);
      extrude(0.1, 0.25, 4.2, [greenDark, goldDark]);
      // A lit element gate on the chamfer, facing the court.
      const ga = new THREE.Vector3(sx * (x0 - 0.2), 0, sz * (cz + 1.2));
      const gb = new THREE.Vector3(sx * (cx + 1.2), 0, sz * (z0 - 0.2));
      const gMid = ga.clone().add(gb).multiplyScalar(0.5);
      const gLen = ga.distanceTo(gb);
      const gate = new THREE.Group();
      gate.position.copy(gMid);
      // Face square-on to the chamfer (not to the centre), so the trim sits flush.
      const normal = new THREE.Vector3(-(gb.z - ga.z), 0, gb.x - ga.x).normalize();
      if (normal.dot(gMid) > 0) normal.negate();
      gate.lookAt(gMid.clone().add(normal));
      for (let k = -1; k <= 1; k++) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.2, 0.08), glow(color, 0.85));
        slit.position.set(k * gLen * 0.26, 5.2, 0.05);
        gate.add(slit);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.7, 5.8, 0.12), gold);
        frame.position.set(k * gLen * 0.26, 5.2, 0.01);
        gate.add(frame);
      }
      const arch = new THREE.Mesh(new THREE.BoxGeometry(gLen * 0.8, 0.4, 0.16), gold);
      arch.position.set(0, 8.4, 0.02);
      gate.add(arch);
      group.add(gate);

      // The tower, turned to face the court, so its glyph looks at the deck.
      const tower = new THREE.Group();
      tower.position.set(sx * (xOut - 9), 0, sz * (zOut - 9));
      tower.lookAt(0, 0, 0);
      const T = 8; // shaft width
      const shaftH = 12;
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(T, shaftH, T), green);
      shaft.position.y = baseTop + shaftH / 2;
      shaft.castShadow = true;
      tower.add(shaft);
      const piers: THREE.BufferGeometry[] = [];
      const ribs: THREE.BufferGeometry[] = [];
      for (const px of [-1, 1]) {
        for (const pz of [-1, 1]) {
          piers.push(new THREE.BoxGeometry(0.7, shaftH + 0.6, 0.7).translate(px * T / 2, baseTop + shaftH / 2, pz * T / 2));
        }
      }
      // Vertical ribs on all four faces, stopping short of the glyph panel.
      for (const f of [0, 1, 2, 3]) {
        for (const o of [-2.4, 2.4]) {
          const rib = new THREE.BoxGeometry(0.22, shaftH - 1, 0.2).translate(o, baseTop + shaftH / 2, T / 2 + 0.08);
          rib.rotateY((f * Math.PI) / 2);
          ribs.push(rib);
        }
      }
      // Stepped crown.
      piers.push(new THREE.BoxGeometry(T + 1, 0.5, T + 1).translate(0, baseTop + shaftH + 0.25, 0));
      piers.push(new THREE.BoxGeometry(T - 1.2, 0.3, T - 1.2).translate(0, baseTop + shaftH + 2.55, 0));
      piers.push(new THREE.BoxGeometry(T - 3.1, 0.3, T - 3.1).translate(0, baseTop + shaftH + 4.45, 0));
      tower.add(new THREE.Mesh(mergeGeometries(piers)!, gold));
      tower.add(new THREE.Mesh(mergeGeometries(ribs)!, goldDark));
      const tier1 = new THREE.Mesh(new THREE.BoxGeometry(T - 1.6, 2, T - 1.6), green);
      tier1.position.y = baseTop + shaftH + 1.5;
      tower.add(tier1);
      const tier2 = new THREE.Mesh(new THREE.BoxGeometry(T - 3.5, 1.6, T - 3.5), green);
      tier2.position.y = baseTop + shaftH + 3.4;
      tower.add(tier2);

      // Lantern room in the element's colour, caged by gold fins.
      const lanternMat = glow(color, 0.9);
      this.towerLanterns.push(lanternMat);
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 2.2), lanternMat);
      lantern.position.y = baseTop + shaftH + 5.9;
      tower.add(lantern);
      const fins: THREE.BufferGeometry[] = [];
      for (const px of [-1, 0, 1]) {
        for (const f of [0, 1, 2, 3]) {
          fins.push(new THREE.BoxGeometry(0.12, 2.8, 0.12).translate(px * 0.75, baseTop + shaftH + 5.9, 1.15).rotateY((f * Math.PI) / 2));
        }
      }
      fins.push(new THREE.BoxGeometry(2.8, 0.3, 2.8).translate(0, baseTop + shaftH + 7.3, 0));
      fins.push(new THREE.ConeGeometry(1.0, 3.4, 4).rotateY(Math.PI / 4).translate(0, baseTop + shaftH + 9.1, 0));
      fins.push(new THREE.SphereGeometry(0.22, 8, 6).translate(0, baseTop + shaftH + 11, 0));
      tower.add(new THREE.Mesh(mergeGeometries(fins)!, gold));

      // The element glyph, on a dark disc inside a gold ring, on the face
      // looking at the court.
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.7, 48), toon(0x0d1a17));
      disc.position.set(0, baseTop + shaftH * 0.55, T / 2 + 0.06);
      tower.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.75, 0.16, 8, 64), gold);
      ring.position.copy(disc.position);
      tower.add(ring);
      const sigil = new THREE.Mesh(
        new THREE.PlaneGeometry(5, 5),
        new THREE.MeshBasicMaterial({ map: makeGlyphTexture(glyph), color, transparent: true, toneMapped: false, depthWrite: false }),
      );
      sigil.position.set(0, disc.position.y, T / 2 + 0.1);
      tower.add(sigil);
      // Tall lit slits on the two side faces.
      for (const side of [-1, 1]) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.08, 7, 0.5), glow(color, 0.7));
        slit.position.set(side * (T / 2 + 0.05), baseTop + shaftH / 2, 0);
        tower.add(slit);
      }
      group.add(tower);
    });
    return group;
  }

  /**
   * A bridge on each long side, from the players' tunnel to the deck. Pure
   * scenery — the rope rail still bounces anyone who reaches it — but it ties
   * the deck to the hall instead of leaving it marooned in the pool, and it
   * gives the benders somewhere to have walked in from.
   */
  private buildBridges(): THREE.Group {
    const group = new THREE.Group();
    const deckMat = toon(PALETTE.timberLight);
    const green = toon(PALETTE.decoGreen);
    const gold = toon(PALETTE.brass);
    const x0 = W + 0.45;
    const x1 = STAND.innerX - 0.1;
    const len = x1 - x0;
    const mid = (x0 + x1) / 2;
    const half = 1.45;
    for (const sign of [-1, 1]) {
      const planks = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, half * 2), deckMat);
      planks.position.set(sign * mid, -0.36, 0);
      planks.receiveShadow = true;
      group.add(planks);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(len, 0.4, half * 2 + 0.2), green);
      beam.position.set(sign * mid, -0.67, 0);
      group.add(beam);
      const goldGeos: THREE.BufferGeometry[] = [];
      for (const e of [-1, 1]) {
        // Edge trim, a top rail, and posts every metre and a half.
        goldGeos.push(new THREE.BoxGeometry(len, 0.1, 0.12).translate(sign * mid, -0.25, e * half));
        goldGeos.push(new THREE.BoxGeometry(len, 0.08, 0.08).translate(sign * mid, 0.62, e * (half - 0.06)));
        for (let x = x0 + 0.6; x < x1; x += 1.5) {
          goldGeos.push(new THREE.BoxGeometry(0.08, 0.86, 0.08).translate(sign * x, 0.2, e * (half - 0.06)));
        }
      }
      group.add(new THREE.Mesh(mergeGeometries(goldGeos)!, gold));
      // Two piers standing in the pool.
      for (const t of [0.33, 0.72]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.4, half * 2 - 0.4), green);
        pier.position.set(sign * (x0 + len * t), -2.0, 0);
        group.add(pier);
        const band = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, half * 2 - 0.3), gold);
        band.position.set(sign * (x0 + len * t), -1.2, 0);
        group.add(band);
      }
    }
    return group;
  }

  /** Dust drifting up through the lamp beams — atmosphere on one draw call. */
  private buildEmbers(): { points: THREE.Points; velocities: Float32Array } {
    const count = 420;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      this.seedEmber(positions, velocities, i, true);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.12,
        map: getSparkTexture(),
        color: 0xffe6b8,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    return { points, velocities };
  }

  private seedEmber(
    positions: Float32Array,
    velocities: Float32Array,
    i: number,
    scatter: boolean,
  ): void {
    positions[i * 3 + 0] = (Math.random() - 0.5) * (W * 2 + 14);
    positions[i * 3 + 1] = scatter ? Math.random() * 16 : -0.5;
    positions[i * 3 + 2] = (Math.random() - 0.5) * (L * 2 + 10);

    velocities[i * 3 + 0] = (Math.random() - 0.5) * 0.3;
    velocities[i * 3 + 1] = 0.35 + Math.random() * 1.0;
    velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.3;
  }

  private updateEmbers(dt: number): void {
    const attr = this.embers.geometry.getAttribute('position') as THREE.BufferAttribute;
    const positions = attr.array as Float32Array;

    for (let i = 0; i < positions.length / 3; i++) {
      positions[i * 3 + 0] += this.emberVelocities[i * 3 + 0] * dt;
      positions[i * 3 + 1] += this.emberVelocities[i * 3 + 1] * dt;
      positions[i * 3 + 2] += this.emberVelocities[i * 3 + 2] * dt;

      // Recycle from the bottom rather than allocating.
      if (positions[i * 3 + 1] > 17) {
        this.seedEmber(positions, this.emberVelocities, i, false);
      }
    }

    attr.needsUpdate = true;
  }

  /**
   * Image-based lighting for every lit material: a small procedural copy of
   * this hall (dark stands, the bright rig overhead, warm light off the deck)
   * prefiltered with PMREM. Without it, metal and wet/icy surfaces had nothing
   * to reflect and read as flat plastic. Built once; costs one texture.
   */
  applyEnvironment(renderer: THREE.WebGLRenderer): void {
    const env = new THREE.Scene();
    // The hall: a gradient dome, near-black at the stands, cool up high.
    const domeGeo = new THREE.SphereGeometry(50, 32, 16);
    const colors: number[] = [];
    const pos = domeGeo.getAttribute('position');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 50;
      if (h < -0.05) c.setRGB(0.32, 0.2, 0.12).multiplyScalar(0.6 + -h * 0.6); // deck bounce
      else c.setRGB(0.03, 0.035, 0.06).lerp(new THREE.Color(0.1, 0.13, 0.22), Math.min(1, h * 1.4));
      colors.push(c.r, c.g, c.b);
    }
    domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    env.add(new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    // The rig: bright panels straight overhead, the source of the key light.
    const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.lamp).multiplyScalar(6) });
    for (let i = -1; i <= 1; i++) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(10, 3), panel);
      p.position.set(i * 12, 30, 0);
      p.rotation.x = Math.PI / 2;
      env.add(p);
    }
    // A cool strip behind, matching the rim light, and warm crowd glow low down.
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(40, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6f9dff).multiplyScalar(1.5), side: THREE.DoubleSide }));
    strip.position.set(-10, 14, -40);
    env.add(strip);
    const crowd = new THREE.Mesh(new THREE.CylinderGeometry(44, 44, 8, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb070).multiplyScalar(0.25), side: THREE.BackSide }));
    crowd.position.y = 6;
    env.add(crowd);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(env, 0.02);
    pmrem.dispose();
    env.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    });
    this.scene.environment = target.texture;
    this.scene.environmentIntensity = 0.55;
  }

  private addLights(): void {
    // Very little ambient: the rig is the story, and a dark hall is what makes
    // the lit deck read.
    this.scene.add(new THREE.HemisphereLight(0x8a94b8, 0x3a2a1c, 1.0));

    // The key comes from the rig overhead, so shadows fall straight down onto
    // the court the way a lit ring's do.
    const key = new THREE.DirectionalLight(0xffe2bc, 3.0);
    key.position.set(3, 30, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 90;
    key.shadow.bias = -0.0012;
    key.shadow.camera.left = -(W + 6);
    key.shadow.camera.right = W + 6;
    key.shadow.camera.top = L + 6;
    key.shadow.camera.bottom = -(L + 6);
    this.scene.add(key);

    // Cool rim from behind, so fighters keep a readable silhouette.
    const rim = new THREE.DirectionalLight(0x7fb0ff, 1.4);
    rim.position.set(-16, 10, -22);
    this.scene.add(rim);

    // Warm bounce off the deck, tying the fighters into the court.
    const bounce = new THREE.DirectionalLight(0xff9a52, 0.4);
    bounce.position.set(0, -6, 0);
    this.scene.add(bounce);
  }
}

/** Builds the arena and returns it. */
export const createStage = (): Stage => {
  const stage = new Stage();
  return stage;
};
