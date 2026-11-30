import * as THREE from 'three';

// One shared clock: no scene traversal or material registry required per frame.
export const energyClock = { value: 0 };

export interface EnergyOptions {
  /**
   * Draw a dark ink outline at the silhouette, like the hand-painted line
   * around a cel-animated flame or water whip. Ink can't be drawn with
   * additive blending, so inked shells blend normally (premultiplied-looking
   * via the stepped alpha) — use it on OUTER shells only; inner cores should
   * stay additive so they still glow.
   */
  ink?: boolean;
}

/**
 * Cel-painted energy. The animated filament field is posterised into three
 * flat bands — a near-white core, the element colour, and a deeper edge tone —
 * so fire, water and wind read like painted animation cels instead of smooth
 * gradients. The bands crawl over the surface with the shared clock.
 */
export function energy(color: number, opacity = 1, options: EnergyOptions = {}): THREE.MeshBasicMaterial {
  const ink = options.ink === true;
  const material = new THREE.MeshBasicMaterial({ color, opacity, transparent: true,
    blending: ink ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  material.onBeforeCompile = shader => {
    shader.uniforms.flowTime = energyClock;
    // The rim needs a view-space normal and view direction. Basic materials
    // compute neither, so pass them through ourselves.
    shader.vertexShader = 'varying vec3 flowPosition; varying vec3 flowNormal; varying vec3 flowView;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nflowPosition = position;\nflowNormal = normalize(normalMatrix * normal);');
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nflowView = mvPosition.xyz;');
    shader.fragmentShader = `uniform float flowTime; varying vec3 flowPosition; varying vec3 flowNormal; varying vec3 flowView;
#define ENERGY_INK ${ink ? 1 : 0}
` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 q = flowPosition;
      float warm = step(diffuse.b * 1.2, diffuse.r);
      float water = (1.0 - warm) * step(diffuse.r * 1.5, diffuse.b);
      float t = flowTime * mix(1.8, 3.8, warm);
      float field = sin(q.x * 8.0 + sin(q.y * 6.0 - t) * 1.8 + t)
                  * sin(q.z * 9.0 - q.y * 5.0 + t * 1.3);
      float strands = pow(0.5 + 0.5 * sin(q.y * 13.0 + q.z * 8.0 - t * 3.0 + field * 3.0), 3.0);
      float liquid = pow(0.5 + 0.5 * sin(q.y * 4.0 + q.z * 3.0 - t * 2.0 + field * 0.7), 2.0);
      strands = mix(strands, liquid, water);
      float facing = abs(dot(normalize(flowNormal), normalize(-flowView)));
      float rim = pow(1.0 - facing, 1.6);
      vec3 base = diffuseColor.rgb;
      float baseA = diffuseColor.a;
      // Heat: strong where the strands are and toward the centre of the shape.
      float heat = clamp(strands * 0.75 + facing * 0.45 - 0.12, 0.0, 1.0);
      // Posterise into three flat cel bands: edge, mid, core.
      float isMid = step(0.34, heat);
      float isCore = step(0.68, heat);
      vec3 edgeTone = base * vec3(0.78, 0.66, 0.74) * mix(1.0, 0.85, water);
      vec3 coreTone = mix(base, vec3(1.0), 0.62);
      vec3 band = mix(mix(edgeTone, base, isMid), coreTone, isCore);
      float bandAlpha = mix(mix(0.16, 0.42, isMid), 0.74, isCore);
      diffuseColor.rgb = band;
      diffuseColor.a = baseA * bandAlpha;
      #if ENERGY_INK
        // A crisp painted outline right on the silhouette, then a thin bright
        // band just inside it, as an animator would line a flame.
        float line = step(0.72, rim);
        float lip = step(0.5, rim) * (1.0 - line);
        vec3 inkTone = base * 0.22;
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, base * 1.15, lip), inkTone, line);
        diffuseColor.a = baseA * mix(mix(bandAlpha * 0.8, 0.7, lip), 0.92, line);
      #else
        // Additive shells: a hard bright lip on the silhouette.
        float lip = step(0.62, rim);
        diffuseColor.rgb = mix(diffuseColor.rgb, base * 1.2, lip);
        diffuseColor.a = mix(diffuseColor.a, baseA * 0.55, lip);
      #endif
    `);
  };
  material.customProgramCacheKey = () => ink ? 'elemental-cel-ink-v4' : 'elemental-cel-v4';
  return material;
}
