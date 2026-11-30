import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createBendMaterial, updateBendMaterialTextures } from '../shaders/bendMaterial.js';

export const PAGE_WIDTH = 1.48;
export const PAGE_HEIGHT = 2.08;

/**
 * 单张物理书页组件（包含正面与反面两片共享弯曲 Uniform 的细分网格）
 */
export default function Page({
  leafIndex,
  totalLeaves,
  frontTexture,
  backTexture,
  registerLeafRef
}) {
  const frontMeshRef = useRef();
  const backMeshRef = useRef();

  // 共享弯曲控制参数
  const uniformsRef = useRef({
    uProgress: { value: 0 },
    uBend: { value: 0.45 },
    uStackZ: { value: 0 },
    uCornerDrag: { value: 0 }
  });

  // 细分平面几何体：书脊位于 x = 0，书页向 +x 延伸
  const { frontGeo, backGeo } = useMemo(() => {
    const fg = new THREE.PlaneGeometry(PAGE_WIDTH, PAGE_HEIGHT, 36, 20);
    fg.translate(PAGE_WIDTH / 2, 0, 0);

    const bg = new THREE.PlaneGeometry(PAGE_WIDTH, PAGE_HEIGHT, 36, 20);
    bg.rotateY(Math.PI);
    // rotateY(PI) 会让平面沿 -x 延伸，平移回 +x 使顶点局部坐标一致
    bg.translate(PAGE_WIDTH / 2, 0, 0);
    return { frontGeo: fg, backGeo: bg };
  }, []);

  const frontMat = useMemo(
    () =>
      createBendMaterial({
        map: frontTexture,
        bleedMap: backTexture,
        isBack: false,
        pageWidth: PAGE_WIDTH,
        pageHeight: PAGE_HEIGHT,
        sharedUniforms: uniformsRef.current
      }),
    []
  );

  const backMat = useMemo(
    () =>
      createBendMaterial({
        map: backTexture,
        bleedMap: frontTexture,
        isBack: true,
        pageWidth: PAGE_WIDTH,
        pageHeight: PAGE_HEIGHT,
        sharedUniforms: uniformsRef.current
      }),
    []
  );

  useEffect(() => {
    updateBendMaterialTextures(frontMat, frontTexture, backTexture);
    updateBendMaterialTextures(backMat, backTexture, frontTexture);
  }, [frontMat, backMat, frontTexture, backTexture]);

  useEffect(() => {
    registerLeafRef(leafIndex, uniformsRef.current);
    return () => {
      registerLeafRef(leafIndex, null);
    };
  }, [leafIndex, registerLeafRef]);

  useEffect(() => {
    return () => {
      frontGeo.dispose();
      backGeo.dispose();
      frontMat.dispose();
      backMat.dispose();
    };
  }, [frontGeo, backGeo, frontMat, backMat]);

  // 计算每张纸在书本厚度中的基准堆叠 Z 偏移
  const maxThick = Math.min(0.24, Math.max(0.06, totalLeaves * 0.0028));
  const normalizedDepth = totalLeaves > 1 ? leafIndex / (totalLeaves - 1) : 0;
  uniformsRef.current.uStackZ.value = (0.5 - normalizedDepth) * maxThick;

  return (
    <group>
      <mesh
        ref={frontMeshRef}
        geometry={frontGeo}
        material={frontMat}
        castShadow
        receiveShadow
      />
      <mesh
        ref={backMeshRef}
        geometry={backGeo}
        material={backMat}
        castShadow
        receiveShadow
      />
    </group>
  );
}
