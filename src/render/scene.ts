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
  private readonly pool: THREE.MeshStandardMaterial;

  constructor() {
    // Denser than the old disc arena: the hall should swallow the far end of
    // the deck, which is what sells the scale of a long rectangle.
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.016);
    this.scene.add(this.shakeRoot);

    this.scene.add(this.buildSky());

    const deck = this.buildDeck();
    this.warningMaterial = deck.warningMaterial;
    this.centreStrip = deck.centreStrip;
    this.shakeRoot.add(deck.group);

    this.shakeRoot.add(this.buildRopes());
    this.shakeRoot.add(this.buildUnderstructure());
    // League cameras roam the whole hall (sky, crane, broadcast), and the rig's
    // steel sat across every high shot, so only its lights are kept.
    const rig = this.buildRig();
    rig.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false; });
    this.shakeRoot.add(rig);
    const stands = this.buildStands();
    this.crowd = stands.crowd;
    this.shakeRoot.add(stands.group);
    this.pool = this.buildPool();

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
        const arc = new THREE.Mesh(new THREE.TorusGeometry(2.2 + j * 0.25, 0.025, 8, 96, Math.PI * 1.65), fire(color, 0.65));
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
    this.pool.emissiveIntensity = 0.55 + Math.sin(elapsed * 0.8) * 0.08;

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

  private buildSky(): THREE.Mesh {
    // Painted gradient dome. Nearly black at the top: this is an interior hall
    // lit from a rig, not an open-air arena.
    const geo = new THREE.SphereGeometry(160, 24, 16);
    const mat = new THREE.MeshBasicMaterial({
      map: makeSkyTexture('#05060a', '#0d0e16', '#1d1712'),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.position.y = 20;
    return sky;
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
    const centreStrip = new THREE.Mesh(stripGeo, fire(PALETTE.centreLine, 0.72));
    centreStrip.position.y = 0.02;
    group.add(centreStrip);

    // Edge warning across the SHORT ENDS ONLY. The long sides are roped and
    // bounce you back, so painting them with the same lethal-edge tell was
    // teaching the exact opposite of how the arena now behaves. Two bands, one
    // behind each fighter, marking the ground that actually drops away.
    const warningMaterial = fire(PALETTE.edge, 0.2);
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
        const marker = new THREE.Mesh(new THREE.ShapeGeometry(triangle), new THREE.MeshBasicMaterial({ color: 0xffad66, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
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
      const kerb = new THREE.Mesh(kerbGeo, fire(PALETTE.edge, 0.85));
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
    const postMat = toon(PALETTE.steelLight);
    const heights = [0.62, 1.24, 1.86];

    for (const side of [-1, 1]) {
      const x = side * (W + 0.35);

      // Five posts a side, at the corners, the centre line and the quarters.
      for (const t of [-1, -0.5, 0, 0.5, 1]) {
        const post = new THREE.Mesh(
          loft(
            [
              { y: 0, w: 0.16, d: 0.16 },
              { y: 1.9, w: 0.13, d: 0.13 },
              { y: 2.15, w: 0.2, d: 0.2 },
            ],
            6,
          ),
          postMat,
        );
        post.position.set(x, 0, t * L);
        post.castShadow = true;
        group.add(post);
      }

      // Ropes run in two spans, one per half, tinted to that half's team — so
      // the rail itself tells you whose ground you are backed onto.
      for (const half of [-1, 1]) {
        const colour = half < 0 ? PALETTE.ropeCool : PALETTE.ropeWarm;
        for (const y of heights) {
          const rope = new THREE.Mesh(
            new THREE.CylinderGeometry(0.075, 0.075, L, 5, 1),
            toon(colour),
          );
          rope.rotation.x = Math.PI / 2;
          rope.position.set(x, y, (half * L) / 2);
          group.add(rope);

          // A dim sheath around each rope. Cheap, and it is what separates a
          // live rail from a piece of scenery at the far end of the deck.
          const sheath = new THREE.Mesh(
            new THREE.CylinderGeometry(0.15, 0.15, L, 5, 1),
            fire(colour, 0.14),
          );
          sheath.rotation.x = Math.PI / 2;
          sheath.position.copy(rope.position);
          group.add(sheath);
        }
      }
    }

    return group;
  }

  /** Everything below the court: timber apron, steel frame, legs. */
  private buildUnderstructure(): THREE.Group {
    const group = new THREE.Group();

    // Pale timber apron immediately under the deck — the bright band that
    // separates the lit court from the dark body of the structure.
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(W * 2 + 0.9, 0.85, L * 2 + 0.9),
      toon(PALETTE.timberLight),
    );
    apron.position.y = -0.44;
    apron.receiveShadow = true;
    group.add(apron);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(W * 2 + 0.2, 2.6, L * 2 + 0.2),
      toon(PALETTE.timber),
    );
    body.position.y = -2.1;
    group.add(body);

    return group;
  }

  /**
   * The pool the deck stands in. Ring-outs land here (the sim scores them at
   * y = -2.5), so the surface sits just below that.
   */
  private buildPool(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ color: 0x0c3a5c, emissive: 0x0a4d7a, emissiveIntensity: 0.55, roughness: 0.15, metalness: 0.3 });
    const geo = new THREE.PlaneGeometry((W + 9.5) * 2, (L + 12.5) * 2);
    geo.rotateX(-Math.PI / 2);
    const pool = new THREE.Mesh(geo, mat);
    pool.position.y = -2.6;
    pool.receiveShadow = true;
    this.shakeRoot.add(pool);
    return mat;
  }

  /**
   * The overhead lighting rig: a steel truss spanning the width above the
   * centre line, carrying a bank of lamps aimed straight down at the court.
   *
   * This is the arena's key light and its strongest silhouette — the deck is
   * bright, everything else falls off into the dark.
   */
  private buildRig(): THREE.Group {
    const group = new THREE.Group();
    const steel = toon(PALETTE.steel);
    const steelLight = toon(PALETTE.steelLight);

    // Two towers flanking the centre line.
    for (const side of [-1, 1]) {
      const x = side * (W + 5.5);

      const tower = new THREE.Mesh(
        loft(
          [
            { y: -3, w: 1.5, d: 1.5 },
            { y: 6, w: 1.0, d: 1.0 },
            { y: 15, w: 0.75, d: 0.75 },
          ],
          4,
        ),
        steel,
      );
      tower.position.set(x, 0, 0);
      tower.castShadow = true;
      group.add(tower);

      // Cross-bracing, which is what makes a tower read as a truss rather than
      // a post at this distance.
      for (let i = 0; i < 6; i++) {
        const y = -1 + i * 2.7;
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.1, 0.16), steelLight);
        brace.position.set(x, y + 1.35, 0);
        brace.rotation.x = (i % 2 ? 1 : -1) * 0.62;
        group.add(brace);
      }
    }

    // The spanning truss.
    const chordLength = (W + 5.5) * 2;
    for (const z of [-0.9, 0.9]) {
      for (const y of [14.2, 16.4]) {
        const chord = new THREE.Mesh(
          new THREE.BoxGeometry(chordLength, 0.22, 0.22),
          steelLight,
        );
        chord.position.set(0, y, z);
        group.add(chord);
      }
    }
    for (let i = 0; i <= 12; i++) {
      const x = -chordLength / 2 + (i / 12) * chordLength;
      const web = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.4, 0.14), steel);
      web.position.set(x, 15.3, 0);
      web.rotation.z = (i % 2 ? 1 : -1) * 0.5;
      group.add(web);
    }

    // The lamp bank.
    for (let i = 0; i < 7; i++) {
      const x = (i / 6 - 0.5) * (W * 1.7);
      const housing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.34, 0.7, 8, 1, true),
        glow(PALETTE.lamp, 0.9),
      );
      housing.position.set(x, 13.6, 0);
      group.add(housing);

      const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.4, 0.78, 8), steel);
      shroud.position.set(x, 13.68, 0);
      group.add(shroud);

      // No real point lights: every one made every lit pixel in the hall
      // pay for it. The key light carries the deck instead.
      this.lamps.push({ housing, phase: Math.random() * Math.PI * 2 });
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
    const stepMats = [toon(0x2b2340), toon(0x342a4d)];
    const trimMat = glow(0xffb45a, 0.85);
    // Back-wall light bands in the four element colours, so the bowl reads as a venue.
    const bandColors = [0xff713a, 0x40a8ff, 0x8fd14f, 0xffd166];
    const seats: { x: number; y: number; z: number; face: number }[] = [];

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
        const wall = new THREE.Mesh(box(1, 10, span * 2), toon(0x1a1528));
        place(wall, sign, backD, BASE + ROWS * RISE + 2);
        group.add(wall);
        const band = new THREE.Mesh(box(0.1, 0.5, span * 2), glow(bandColors[bandIndex++], 0.9));
        place(band, sign, backD - 0.55, BASE + ROWS * RISE + 4.5);
        group.add(band);
      }
    }

    // One low-poly fan: body + head, origin at the feet.
    const body = new THREE.CylinderGeometry(0.2, 0.27, 0.62, 5, 1);
    body.translate(0, 0.31, 0);
    const head = new THREE.SphereGeometry(0.17, 6, 4);
    head.translate(0, 0.8, 0);
    const fan = mergeGeometries([body.toNonIndexed(), head.toNonIndexed()])!;
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const uniforms = this.crowdUniforms;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uHype = uniforms.uHype;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uHype;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float seed = float(gl_InstanceID) * 12.9898;
          float phase = fract(sin(seed) * 43758.5453) * 6.2831;
          float speed = 5.0 + fract(sin(seed * 1.7) * 1000.0) * 3.0;
          transformed.y += max(0.0, sin(uTime * speed + phase)) * 0.35 * uHype;`);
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
    const shirts = [0xe0563f, 0x3f8fe0, 0x7ab648, 0xf0c04a, 0xe8e2d6, 0x9b5de5, 0xff8a3d, 0x2ec4b6];
    seats.forEach((seat, i) => {
      q.setFromAxisAngle(up, seat.face);
      const k = 0.9 + Math.random() * 0.25;
      m.compose(pos.set(seat.x, seat.y, seat.z), q, scale.set(k, k, k));
      crowd.setMatrixAt(i, m);
      color.setHex(shirts[Math.floor(Math.random() * shirts.length)]).multiplyScalar(0.55 + Math.random() * 0.35);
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
        size: 0.17,
        map: getSparkTexture(),
        color: 0xffd9a0,
        transparent: true,
        opacity: 0.5,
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

  private addLights(): void {
    // Very little ambient: the rig is the story, and a dark hall is what makes
    // the lit deck read.
    this.scene.add(new THREE.HemisphereLight(0x6a78a0, 0x2a1a0c, 0.9));

    // The key comes from the rig overhead, so shadows fall straight down onto
    // the court the way a lit ring's do.
    const key = new THREE.DirectionalLight(PALETTE.lamp, 3.4);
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
    const rim = new THREE.DirectionalLight(0x6f9dff, 0.9);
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
