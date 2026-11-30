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
}

const W = ARENA.halfWidth;
const L = ARENA.halfLength;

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

    // Four floating elemental seals frame the court without blocking the fight.
    const sealColors = [0xff713a, 0x40cfff, 0xc9ad69, 0x9dffe4];
    sealColors.forEach((color, i) => {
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
    }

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
        this.lamps.push({ housing, phase: Math.random() * Math.PI * 2 });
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
    const ROWS = 12;
    const RUN = 1.35; // depth of each step
    const RISE = 0.95;
    const BASE = -2.4;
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
    const sides: [number, number, 'x' | 'z'][] = [[W + 9.5, L + 11, 'x'], [L + 12.5, W + 8, 'z']];
    let bandIndex = 0;
    for (const [inner, span, axis] of sides) {
      const place = (o: THREE.Object3D, sign: number, d: number, y: number) => {
        if (axis === 'x') o.position.set(sign * d, y, 0); else o.position.set(0, y, sign * d);
      };
      const box = (across: number, height: number, along: number) =>
        axis === 'x' ? new THREE.BoxGeometry(across, height, along) : new THREE.BoxGeometry(along, height, across);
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
          for (let a = -span + 0.5; a <= span - 0.5; a += 0.78) {
            const along = a + (Math.random() - 0.5) * 0.18;
            const across = sign * (d + 0.15);
            seats.push(axis === 'x'
              ? { x: across, y: top, z: along, face: sign > 0 ? -Math.PI / 2 : Math.PI / 2 }
              : { x: along, y: top, z: across, face: sign > 0 ? Math.PI : 0 });
          }
        }
        // Back wall with a band of light, closing the bowl off from the void.
        const backD = inner + ROWS * RUN + 0.5;
        const wallY = BASE + ROWS * RISE + 2;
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
