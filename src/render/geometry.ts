import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export interface Section {
  /** Height along the local Y axis. */
  y: number;
  /** Half-width on X. */
  w: number;
  /** Half-depth on Z. Equal to `w` gives a circular cross-section. */
  d: number;
}

/**
 * Builds a lofted solid from a stack of elliptical cross-sections.
 *
 * This is the workhorse for anatomy: a torso is just a wide-shouldered ring
 * tapering to a narrow waist, and a limb is a spindle with a muscle belly in
 * the middle. Independent w/d is what allows a V-taper — a lathe or a scaled
 * primitive can only ever be radially symmetric, which is exactly what makes
 * a character read as blocky.
 *
 * Sections are ordered bottom-to-top, then vertices are welded for smooth,
 * outward-facing normals on both ascending torsos and descending limbs.
 */
export const loft = (sections: Section[], sides = 8, capTop = true, capBottom = true): THREE.BufferGeometry => {
  sides = Math.max(sides, 20);
  sections = [...sections].sort((a, b) => a.y - b.y);
  const positions: number[] = [];

  const ring = (s: Section): THREE.Vector3[] =>
    Array.from({ length: sides }, (_, j) => {
      const theta = (j / sides) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(theta) * s.w, s.y, Math.sin(theta) * s.d);
    });

  const rings = sections.map(ring);

  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };

  for (let i = 0; i < rings.length - 1; i++) {
    const lower = rings[i];
    const upper = rings[i + 1];
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      tri(lower[j], upper[j], upper[k]);
      tri(lower[j], upper[k], lower[k]);
    }
  }

  if (capBottom) {
    const first = rings[0];
    const centre = new THREE.Vector3(0, sections[0].y, 0);
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      tri(centre, first[j], first[k]);
    }
  }

  if (capTop) {
    const last = rings[rings.length - 1];
    const centre = new THREE.Vector3(0, sections[sections.length - 1].y, 0);
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      tri(centre, last[k], last[j]);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const smooth = mergeVertices(geo);
  geo.dispose();
  smooth.computeVertexNormals();
  return smooth;
};

/**
 * A limb segment hanging DOWNWARD from the origin, which matches how joints
 * are rigged: rotate the joint, the segment swings from it.
 *
 * `profile` is a list of [t, radius] where t is 0 at the joint and 1 at the
 * far end — put the muscle belly around t = 0.3 for a bicep or a calf.
 */
export const limb = (
  length: number,
  profile: [number, number][],
  sides = 7,
): THREE.BufferGeometry =>
  loft(
    profile.map(([t, r]) => ({ y: -t * length, w: r, d: r * 0.92 })),
    sides,
  );
