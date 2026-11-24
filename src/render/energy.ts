import * as THREE from 'three';

// One shared clock: no scene traversal or material registry required per frame.
export const energyClock = { value: 0 };

/** Animated filaments break up primitive silhouettes into flowing energy. */
export function energy(color: number, opacity = 1): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({ color, opacity, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  material.onBeforeCompile = shader => {
    shader.uniforms.flowTime = energyClock;
    // The rim needs a view-space normal and view direction. Basic materials
    // compute neither, so pass them through ourselves.
    shader.vertexShader = 'varying vec3 flowPosition; varying vec3 flowNormal; varying vec3 flowView;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nflowPosition = position;\nflowNormal = normalize(normalMatrix * normal);');
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nflowView = mvPosition.xyz;');
    shader.fragmentShader = 'uniform float flowTime; varying vec3 flowPosition; varying vec3 flowNormal; varying vec3 flowView;\n' + shader.fragmentShader;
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
      diffuseColor.a *= (0.08 + mix(0.24, 0.44, warm) * strands + 0.3 * rim);
      diffuseColor.rgb *= 1.0 + strands * 0.35;
    `);
  };
  material.customProgramCacheKey = () => 'elemental-flow-v3';
  return material;
}
