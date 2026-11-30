import * as THREE from 'three';

/**
 * 基于 shiarauzo/book-flip 的 MeshStandardMaterial.onBeforeCompile 顶点弯曲着色器
 * 修复与增强：
 * 1. 修复左页背面剔除透明 Bug：正反面均使用标准平面，背面采用 BackSide 配合法线方向偏移，翻至左侧时完全不透明
 * 2. 新增风速吹拂微颤 (uWind + uTime)，让草地/微风场景下的纸页边缘随风轻摆
 * 3. 静止态书脊拱起弧度 + 翻页弧度 + 对角拖拽翘曲 + 背面文字微透印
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
    // 关键修复：翻页后顶点经 X 轴翻转 (-xLocal)，背面使用 BackSide 才能朝向镜头不透明！
    side: isBack ? THREE.BackSide : THREE.FrontSide
  });

  material.userData.bleedMap = bleedMap;
  material.userData.isBack = isBack;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uProgress = sharedUniforms.uProgress;
    shader.uniforms.uBend = sharedUniforms.uBend;
    shader.uniforms.uStackZ = sharedUniforms.uStackZ;
    shader.uniforms.uCornerDrag = sharedUniforms.uCornerDrag;
    shader.uniforms.uWind = sharedUniforms.uWind;
    shader.uniforms.uTime = sharedUniforms.uTime;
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
        uniform float uWind;
        uniform float uTime;
        uniform float uPageWidth;
        uniform float uPageHeight;
        uniform float uIsBack;
        varying vec2 vPageUv;
        varying float vSpineShadow;

        vec3 evalPagePos(float xLocal, float yLocal, float zLocal) {
          float nx = clamp(xLocal / uPageWidth, 0.0, 1.0);
          float ny = clamp((yLocal + uPageHeight * 0.5) / uPageHeight, 0.0, 1.0);

          float baseAngle = uProgress * 3.14159265;
          float lag = sin(uProgress * 3.14159265) * uBend * pow(nx, 1.35);
          float cornerOffset = uCornerDrag * (ny - 0.5) * sin(uProgress * 3.14159265) * 0.34 * nx;

          float theta = clamp(baseAngle - lag + cornerOffset, 0.0, 3.14159265);

          // 静止展开态书脊微翘 + 翻页中段拱起
          float restBow = (1.0 - sin(uProgress * 3.14159265)) * sin(pow(nx, 0.72) * 3.14159265) * 0.055;
          float arch = sin(uProgress * 3.14159265) * sin(nx * 3.14159265) * (0.16 + 0.14 * uBend);

          // 微风吹拂：外侧纸角随时间产生轻柔波动
          float windWave = uWind * pow(nx, 1.8) * (
            sin(uTime * 3.1 + ny * 3.4 + uStackZ * 25.0) * 0.032 +
            cos(uTime * 5.2 + nx * 4.0) * 0.014
          );

          // 堆叠 Z 偏移在翻过中点后反转
          float stackSign = mix(1.0, -1.0, smoothstep(0.35, 0.65, uProgress));
          float stackOffset = uStackZ * stackSign;

          // 沿纸面法向微偏，确保正反面绝不 Z-fighting
          float faceDir = (uIsBack > 0.5 ? -1.0 : 1.0);
          float faceOffset = faceDir * 0.0008;

          float px = xLocal * cos(theta) - faceOffset * sin(theta);
          float pz = xLocal * sin(theta) + arch + restBow + windWave + stackOffset + faceOffset * cos(theta);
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
        // 背面翻到左侧后水平镜像读取 UV，保证文字正向阅读
        vPageUv = vec2(nxNorm, nyNorm);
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
        if (uHasBleed > 0.5) {
          vec2 bleedUv = vec2(1.0 - vPageUv.x, vPageUv.y);
          vec4 bleedTex = texture2D(uBleedMap, bleedUv);
          float inkMask = clamp(1.0 - dot(bleedTex.rgb, vec3(0.3333)), 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.28, 0.25, 0.22), inkMask * 0.05);
        }
        float gutterDark = mix(0.76, 1.0, vSpineShadow);
        diffuseColor.rgb *= gutterDark;
        `
      );
  };

  material.customProgramCacheKey = () => `book-bend-v3-${isBack ? 'back' : 'front'}`;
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
