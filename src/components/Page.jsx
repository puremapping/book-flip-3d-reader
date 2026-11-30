import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createBendMaterial, updateBendMaterialTextures } from '../shaders/bendMaterial.js';

export const PAGE_WIDTH = 1.48;
export const PAGE_HEIGHT = 2.08;

// 共享程序化纸张纤维凹凸纹理（只生成一次，所有书页复用）
let sharedPaperBumpTex = null;
function getPaperBumpTexture() {
  if (sharedPaperBumpTex) return sharedPaperBumpTex;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(256, 256);
  for (let i = 0; i < imgData.data.length; i += 4) {
    const v = 120 + Math.floor(Math.random() * 32);
    imgData.data[i] = v;
    imgData.data[i + 1] = v;
    imgData.data[i + 2] = v;
    imgData.data[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  sharedPaperBumpTex = tex;
  return tex;
}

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

  const uniformsRef = useRef({
    uProgress: { value: 0 },
    uBend: { value: 0.45 },
    uStackZ: { value: 0 },
    uCornerDrag: { value: 0 }
  });

  const { frontGeo, backGeo } = useMemo(() => {
    const fg = new THREE.PlaneGeometry(PAGE_WIDTH, PAGE_HEIGHT, 40, 24);
    fg.translate(PAGE_WIDTH / 2, 0, 0);

    const bg = new THREE.PlaneGeometry(PAGE_WIDTH, PAGE_HEIGHT, 40, 24);
    bg.rotateY(Math.PI);
    bg.translate(PAGE_WIDTH / 2, 0, 0);
    return { frontGeo: fg, backGeo: bg };
  }, []);

  const bumpMap = useMemo(() => getPaperBumpTexture(), []);

  const frontMat = useMemo(
    () =>
      createBendMaterial({
        map: frontTexture,
        bleedMap: backTexture,
        bumpMap,
        isBack: false,
        pageWidth: PAGE_WIDTH,
        pageHeight: PAGE_HEIGHT,
        sharedUniforms: uniformsRef.current
      }),
    [bumpMap]
  );

  const backMat = useMemo(
    () =>
      createBendMaterial({
        map: backTexture,
        bleedMap: frontTexture,
        bumpMap,
        isBack: true,
        pageWidth: PAGE_WIDTH,
        pageHeight: PAGE_HEIGHT,
        sharedUniforms: uniformsRef.current
      }),
    [bumpMap]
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
