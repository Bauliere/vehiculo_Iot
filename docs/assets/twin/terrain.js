import { Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';

export function createTerrain(offset) {
  const material = new MeshBasicMaterial({ color: 0x48443a });
  material.onBeforeCompile = shader => {
    shader.uniforms.terrainOffset = { value: offset };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 terrainPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nterrainPosition = vec2(position.x, -position.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec2 terrainOffset;
        varying vec2 terrainPosition;

        vec3 terrainHash(vec2 cell) {
          vec3 p = fract(vec3(cell.xyx) * vec3(.1031, .11369, .13787));
          p += dot(p, p.yzx + 19.19);
          return fract((p.xxy + p.yzz) * p.zyx);
        }

        float terrainPatch(vec2 cell) {
          vec2 id = floor(cell);
          vec2 blend = smoothstep(0., 1., fract(cell));
          return mix(
            mix(terrainHash(id).x, terrainHash(id + vec2(1., 0.)).x, blend.x),
            mix(terrainHash(id + vec2(0., 1.)).x, terrainHash(id + 1.).x, blend.x),
            blend.y
          );
        }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 ground = terrainPosition + terrainOffset;
        float footprint = max(length(dFdx(ground)), length(dFdy(ground)));
        float soilVariation = terrainPatch(ground * .83);
        vec2 gravelCell = ground * 7.;
        vec3 grain = terrainHash(floor(gravelCell) + 17.);
        vec2 stone = (fract(gravelCell) - mix(vec2(.29), vec2(.71), grain.xy)) * vec2(.84, 1.22);
        float edge = length(stone) - mix(.09, .23, grain.z);
        float detail = 1. - smoothstep(.055, .16, footprint);
        float pebble = (1. - smoothstep(-.03, min(.18, footprint * 4.) + .03, edge)) * detail;
        vec3 earth = diffuseColor.rgb * mix(.6, 1.42, soilVariation);
        earth += pebble * mix(-.022, .08, grain.z);

        // Markings give the eye a fixed reference, even in the small floating view.
        float track = abs(abs(mod(ground.y + 5., 10.) - 5.) - 3.1);
        float dash = abs(mod(ground.x + 1.9, 3.8) - 1.9);
        float lineAA = clamp(footprint, .012, .14);
        float marking = (1. - smoothstep(.065, .065 + lineAA, track))
          * (1. - smoothstep(.62, .62 + lineAA, dash));
        earth = mix(earth, vec3(.31, .236, .124), marking * mix(.48, .84, soilVariation));
        diffuseColor.rgb = max(earth, vec3(0.));
      `);
  };
  const terrain = new Mesh(new PlaneGeometry(120, 120), material);
  terrain.rotation.x = -Math.PI / 2;
  terrain.position.y = -.014;
  return terrain;
}
