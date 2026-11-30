import * as THREE from 'three';

/**
 * 基于 shiarauzo/book-flip 的 MeshStandardMaterial.onBeforeCompile 顶点弯曲着色器
 * 扩展支持：
 * 1. 对角拖拽角翘曲 (uCornerDrag)
 * 2. 背面文字微透印 (uBleedMap) 与书脊内侧阴影衰减
 * 3. 解析法线重算，保持真实 PBR 光影与高光
 */
export function createBendMaterial({
  map = null,
  bleedMap = null,
  isBack = false,
  pageWidth = 1.45,
  pageHeight = 2.05,
  sharedUniforms
}) {
  const material = new THREE.MeshStandardMaterial({
    map: map || null,
    color: new THREE.Color('#fbf7ee'),
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.FrontSide
  });

  material.userData.bleedMap = bleedMap;
  material.userData.isBack = isBack;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uProgress = sharedUniforms.uProgress;
    shader.uniforms.uBend = sharedUniforms.uBend;
    shader.uniforms.uStackZ = sharedUniforms.uStackZ;
    shader.uniforms.uCornerDrag = sharedUniforms.uCornerDrag;
    shader.uniforms.uPageWidth = { value: pageWidth };
    shader.uniforms.uPageHeight = { value: pageHeight };
    shader.uniforms.uIsBack = { value: isBack ? 1.0 : 0.0 };
    shader.uniforms.uBleedMap = { value: material.userData.bleedMap || null };
    shader.uniforms.uHasBleed = { value: material.userData.bleedMap ? 1.0 : 0.0 };

    material.userData.shader = shader;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uProgress;
        uniform float uBend;
        uniform float uStackZ;
        uniform float uCornerDrag;
        uniform float uPageWidth;
        uniform float uPageHeight;
        uniform float uIsBack;
        varying vec2 vPageUv;
        varying float vSpineShadow;

        vec3 evalPagePos(float xLocal, float yLocal, float zLocal) {
          float nx = clamp(xLocal / uPageWidth, 0.0, 1.0);
          float ny = clamp((yLocal + uPageHeight * 0.5) / uPageHeight, 0.0, 1.0);

          // 书页翻动角度：0 -> 0 rad (右侧), 1 -> PI rad (左侧)
          float baseAngle = uProgress * 3.14159265;
          // 外侧边缘略微滞后于书脊，产生自然纸张弯曲弧度
          float lag = sin(uProgress * 3.14159265) * uBend * pow(nx, 1.35);
          // 拖拽角落时的上下倾斜滞后
          float cornerOffset = uCornerDrag * (ny - 0.5) * sin(uProgress * 3.14159265) * 0.32 * nx;

          float theta = clamp(baseAngle - lag + cornerOffset, 0.0, 3.14159265);

          // 纸张拱起高度 (Mid-flip arch)
          float arch = sin(uProgress * 3.14159265) * sin(nx * 3.14159265) * (0.14 + 0.12 * uBend);

          // 堆叠 Z 偏移在翻过中点后反转，使左叠页按正确物理顺序覆盖
          float stackSign = mix(1.0, -1.0, smoothstep(0.35, 0.65, uProgress));
          float stackOffset = uStackZ * stackSign;

          // 极小正反面厚度偏移避免 Z-fighting
          float faceOffset = (uIsBack > 0.5 ? -0.0006 : 0.0006);

          float px = xLocal * cos(theta);
          float pz = xLocal * sin(theta) + arch + stackOffset + faceOffset * cos(theta);
          float py = yLocal;
          return vec3(px, py, pz);
        }
        `
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        float eps = 0.012;
        float x0 = position.x;
        float y0 = position.y;
        vec3 pCenter = evalPagePos(x0, y0, position.z);
        vec3 pDx = evalPagePos(min(x0 + eps, uPageWidth), y0, position.z);
        vec3 pDy = evalPagePos(x0, y0 + eps, position.z);
        vec3 tangentX = normalize(pDx - pCenter);
        vec3 tangentY = normalize(pDy - pCenter);
        vec3 computedNormal = normalize(cross(tangentX, tangentY));
        if (uIsBack > 0.5) {
          computedNormal = -computedNormal;
        }
        objectNormal = computedNormal;
        `
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = evalPagePos(position.x, position.y, position.z);
        float nxNorm = clamp(position.x / uPageWidth, 0.0, 1.0);
        float nyNorm = clamp((position.y + uPageHeight * 0.5) / uPageHeight, 0.0, 1.0);
        vPageUv = vec2(uIsBack > 0.5 ? (1.0 - nxNorm) : nxNorm, nyNorm);
        vSpineShadow = smoothstep(0.0, 0.14, nxNorm);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uBleedMap;
        uniform float uHasBleed;
        varying vec2 vPageUv;
        varying float vSpineShadow;
        `
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // 背面文字微透印（水平镜像采样背面纹理）
        if (uHasBleed > 0.5) {
          vec2 bleedUv = vec2(1.0 - vPageUv.x, vPageUv.y);
          vec4 bleedTex = texture2D(uBleedMap, bleedUv);
          float inkMask = clamp(1.0 - dot(bleedTex.rgb, vec3(0.3333)), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.25, 0.22), inkMask * 0.065);
        }
        // 书脊折缝处自然暗角与边缘柔光
        float gutterDark = mix(0.84, 1.0, vSpineShadow);
        diffuseColor.rgb *= gutterDark;
        `
      );
  };

  material.customProgramCacheKey = () => `book-bend-${isBack ? 'back' : 'front'}`;
  return material;
}

export function updateBendMaterialTextures(material, map, bleedMap) {
  if (!material) return;
  if (material.map !== map) {
    material.map = map || null;
    material.needsUpdate = true;
  }
  material.userData.bleedMap = bleedMap || null;
  const shader = material.userData.shader;
  if (shader) {
    shader.uniforms.uBleedMap.value = bleedMap || null;
    shader.uniforms.uHasBleed.value = bleedMap ? 1.0 : 0.0;
  }
}
