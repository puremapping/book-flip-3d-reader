import * as THREE from 'three';

/**
 * 基于 shiarauzo/book-flip 的 MeshStandardMaterial.onBeforeCompile 顶点弯曲着色器
 * 增强版：
 * 1. 静止展开态自带书脊自然拱起弧度 (Resting Spine Bow)
 * 2. 翻页中段立体弧度 + 对角拖拽角翘曲 (uCornerDrag)
 * 3. 背面文字微透印 (uBleedMap) + 书脊折缝环境光遮蔽 (Gutter AO)
 * 4. 解析法线重算，配合 Studio IBL 环境光呈现真实纸张明暗过渡
 */
export function createBendMaterial({
  map = null,
  bleedMap = null,
  bumpMap = null,
  isBack = false,
  pageWidth = 1.48,
  pageHeight = 2.08,
  sharedUniforms
}) {
  const material = new THREE.MeshStandardMaterial({
    map: map || null,
    bumpMap: bumpMap || null,
    bumpScale: 0.0025,
    color: new THREE.Color('#fcf8ef'),
    roughness: 0.88,
    metalness: 0.01,
    envMapIntensity: 0.55,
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
          float cornerOffset = uCornerDrag * (ny - 0.5) * sin(uProgress * 3.14159265) * 0.34 * nx;

          float theta = clamp(baseAngle - lag + cornerOffset, 0.0, 3.14159265);

          // 静止展开态的书脊自然拱起（靠近书脊微翘，外侧落平）
          float restBow = (1.0 - sin(uProgress * 3.14159265)) * sin(pow(nx, 0.72) * 3.14159265) * 0.055;

          // 翻页中段拱起高度 (Mid-flip arch)
          float arch = sin(uProgress * 3.14159265) * sin(nx * 3.14159265) * (0.16 + 0.14 * uBend);

          // 堆叠 Z 偏移在翻过中点后反转，使左叠页按正确物理顺序覆盖
          float stackSign = mix(1.0, -1.0, smoothstep(0.35, 0.65, uProgress));
          float stackOffset = uStackZ * stackSign;

          float faceOffset = (uIsBack > 0.5 ? -0.0007 : 0.0007);

          float px = xLocal * cos(theta);
          float pz = xLocal * sin(theta) + arch + restBow + stackOffset + faceOffset * cos(theta);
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
        vSpineShadow = smoothstep(0.0, 0.16, nxNorm);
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
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.25, 0.22), inkMask * 0.055);
        }
        // 书脊折缝处自然环境光遮蔽暗角
        float gutterDark = mix(0.76, 1.0, vSpineShadow);
        diffuseColor.rgb *= gutterDark;
        `
      );
  };

  material.customProgramCacheKey = () => `book-bend-v2-${isBack ? 'back' : 'front'}`;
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
