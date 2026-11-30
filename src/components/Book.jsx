import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import Page, { PAGE_HEIGHT, PAGE_WIDTH } from './Page.jsx';
import { soundEngine } from '../utils/soundEngine.js';

const COVER_W = PAGE_WIDTH + 0.08;
const COVER_H = PAGE_HEIGHT + 0.1;
const COVER_THICK = 0.036;

const COVER_PALETTES = {
  linen: { start: '#243a34', mid: '#1d302b', end: '#152420', foil: 'rgba(218, 178, 102, 0.78)', spine: '#162420' },
  leather: { start: '#632227', mid: '#4e191d', end: '#381013', foil: 'rgba(232, 194, 118, 0.85)', spine: '#421518' },
  kraft: { start: '#a68560', mid: '#8e6e4b', end: '#735638', foil: 'rgba(60, 40, 22, 0.65)', spine: '#7d6040' },
  velvet: { start: '#1f2f52', mid: '#17233f', end: '#10182c', foil: 'rgba(212, 224, 248, 0.72)', spine: '#121c33' }
};

function createCoverTextures(bookTitle, coverStyle = 'linen') {
  const palette = COVER_PALETTES[coverStyle] || COVER_PALETTES.linen;
  const w = 512;
  const h = 720;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const bgGrad = cCtx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, palette.start);
  bgGrad.addColorStop(0.55, palette.mid);
  bgGrad.addColorStop(1, palette.end);
  cCtx.fillStyle = bgGrad;
  cCtx.fillRect(0, 0, w, h);

  if (coverStyle === 'linen' || coverStyle === 'velvet') {
    cCtx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
    cCtx.lineWidth = 1;
    for (let x = 0; x < w; x += 4) {
      cCtx.beginPath();
      cCtx.moveTo(x, 0);
      cCtx.lineTo(x, h);
      cCtx.stroke();
    }
  } else if (coverStyle === 'leather') {
    for (let i = 0; i < 1800; i += 1) {
      cCtx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,220,200,0.03)';
      cCtx.fillRect((i * 199) % w, (i * 313) % h, 3, 2);
    }
  }

  cCtx.strokeStyle = palette.foil;
  cCtx.lineWidth = 3;
  cCtx.strokeRect(36, 40, w - 72, h - 80);
  cCtx.strokeStyle = palette.foil;
  cCtx.lineWidth = 1;
  cCtx.strokeRect(46, 50, w - 92, h - 100);

  cCtx.fillStyle = palette.foil;
  cCtx.textAlign = 'center';
  cCtx.font = '600 32px "Songti SC", "Noto Serif SC", "PingFang SC", serif';
  cCtx.fillText((bookTitle || '3D 物理书').slice(0, 14), w / 2, h * 0.36);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d');
  const img = bCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      const idx = (y * 256 + x) * 4;
      const weave = (x % 4 === 0 || y % 4 === 0) ? 148 : 112;
      const val = Math.min(255, weave + Math.floor(Math.random() * 18));
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(img, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 5);

  return { map, bumpMap, palette };
}

function createForeEdgeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#efe6d4';
  ctx.fillRect(0, 0, 256, 512);

  for (let x = 0; x < 256; x += 2) {
    const wave = Math.sin(x * 0.45) * 10 + Math.cos(x * 1.3) * 6;
    const base = 224 + Math.floor(wave);
    ctx.fillStyle = `rgb(${base}, ${base - 9}, ${base - 24})`;
    ctx.fillRect(x, 0, 1, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export default function Book({
  bookData,
  coverStyle = 'linen',
  windStrength = 0,
  currentLeaf,
  setCurrentLeaf,
  isClosed,
  setIsClosed,
  isRiffling,
  getTextureForPage,
  onForeEdgeHover,
  onForeEdgeLeave,
  riffleSignalRef,
  controlsRef,
  resetCamSignal
}) {
  const { camera, size, invalidate } = useThree();
  const bookGroupRef = useRef();
  const frontCoverPivotRef = useRef();
  const foreEdgeHighlightRef = useRef();

  const leafUniformsMap = useRef(new Map());
  const leafProgressMap = useRef(new Map());

  const dragStateRef = useRef({
    active: false,
    leafIndex: -1,
    direction: 1,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    progress: 0,
    cornerBias: 0
  });

  const closeProgressRef = useRef(isClosed ? 1 : 0);
  // 仅在合书/开书切换或点击“重置视角”时自动平滑相机，之后把控制权完全交给 OrbitControls！
  const camAnimatingRef = useRef(true);
  const [hoverRatio, setHoverRatio] = useState(null);

  const totalLeaves = Math.max(1, Math.ceil((bookData?.totalPages || 2) / 2));
  const bookThickness = Math.min(0.38, Math.max(0.22, totalLeaves * 0.004));

  useEffect(() => {
    camAnimatingRef.current = true;
    invalidate();
  }, [isClosed, resetCamSignal, invalidate]);

  const visibleLeafIndices = useMemo(() => {
    const radius = 5;
    const start = Math.max(0, currentLeaf - radius);
    const end = Math.min(totalLeaves - 1, currentLeaf + radius);
    const arr = [];
    for (let i = start; i <= end; i += 1) {
      arr.push(i);
    }
    return arr;
  }, [currentLeaf, totalLeaves]);

  const registerLeafRef = useCallback(
    (leafIdx, uniforms) => {
      if (uniforms) {
        leafUniformsMap.current.set(leafIdx, uniforms);
        if (!leafProgressMap.current.has(leafIdx)) {
          leafProgressMap.current.set(leafIdx, leafIdx < currentLeaf ? 1 : 0);
        }
        uniforms.uProgress.value = leafProgressMap.current.get(leafIdx);
      } else {
        leafUniformsMap.current.delete(leafIdx);
      }
    },
    [currentLeaf]
  );

  useEffect(() => {
    invalidate();
  }, [currentLeaf, isClosed, isRiffling, windStrength, invalidate]);

  const { coverMaterial, backCoverMaterial, spineMaterial, flyleafMaterial, foreEdgeTexture } = useMemo(() => {
    const { map: cMap, bumpMap: cBump, palette } = createCoverTextures(bookData?.title, coverStyle);

    const cMat = new THREE.MeshStandardMaterial({
      map: cMap,
      bumpMap: cBump,
      bumpScale: 0.008,
      roughness: coverStyle === 'velvet' ? 0.9 : 0.7,
      metalness: 0.08,
      envMapIntensity: 0.85
    });

    const bMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.end),
      bumpMap: cBump,
      bumpScale: 0.008,
      roughness: 0.78,
      metalness: 0.05,
      envMapIntensity: 0.7
    });

    const sMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.spine),
      bumpMap: cBump,
      bumpScale: 0.006,
      roughness: 0.68,
      metalness: 0.12,
      envMapIntensity: 0.85
    });

    const fMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f4ecdc'),
      roughness: 0.92,
      metalness: 0.0
    });

    const fTex = createForeEdgeTexture();
    return {
      coverMaterial: cMat,
      backCoverMaterial: bMat,
      spineMaterial: sMat,
      flyleafMaterial: fMat,
      foreEdgeTexture: fTex
    };
  }, [bookData?.title, coverStyle]);

  useEffect(() => {
    return () => {
      coverMaterial.map?.dispose();
      coverMaterial.bumpMap?.dispose();
      coverMaterial.dispose();
      backCoverMaterial.dispose();
      spineMaterial.dispose();
      flyleafMaterial.dispose();
      foreEdgeTexture.dispose();
    };
  }, [coverMaterial, backCoverMaterial, spineMaterial, flyleafMaterial, foreEdgeTexture]);

  // 仅在点击/拖拽书页区域时触发翻页；空白区域留给 OrbitControls 自由旋转镜头
  const handleBookPointerDown = useCallback(
    (e) => {
      if (isClosed) return;
      // 右键 / 中键留给 OrbitControls 平移/旋转
      if (e.button !== 0) return;
      e.stopPropagation();

      if (controlsRef?.current) {
        controlsRef.current.enabled = false;
      }

      const ndcX = (e.clientX / size.width) * 2 - 1;
      const ndcY = -((e.clientY / size.height) * 2 - 1);

      const goingForward = ndcX >= 0;
      const targetLeaf = goingForward ? currentLeaf : currentLeaf - 1;
      if (targetLeaf < 0 || targetLeaf >= totalLeaves) {
        if (controlsRef?.current) controlsRef.current.enabled = true;
        return;
      }

      dragStateRef.current = {
        active: true,
        leafIndex: targetLeaf,
        direction: goingForward ? 1 : -1,
        startX: e.clientX,
        lastX: e.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        progress: goingForward ? 0.02 : 0.98,
        cornerBias: THREE.MathUtils.clamp(ndcY * 1.4, -1, 1)
      };

      try {
        e.target?.setPointerCapture?.(e.pointerId);
      } catch {
        // 忽略
      }
      invalidate();
    },
    [isClosed, size.width, size.height, currentLeaf, totalLeaves, controlsRef, invalidate]
  );

  const handleBookPointerMove = useCallback(
    (e) => {
      const drag = dragStateRef.current;
      if (!drag.active) return;

      const now = performance.now();
      const dt = Math.max(8, now - drag.lastTime);
      drag.velocityX = (e.clientX - drag.lastX) / dt;
      drag.lastX = e.clientX;
      drag.lastTime = now;

      const span = Math.max(150, size.width * 0.34);
      const totalDeltaX = e.clientX - drag.startX;
      const nextProgress =
        drag.direction === 1
          ? THREE.MathUtils.clamp(-totalDeltaX / span, 0.01, 0.99)
          : THREE.MathUtils.clamp(1 - totalDeltaX / span, 0.01, 0.99);

      drag.progress = nextProgress;
      const ndcY = -((e.clientY / size.height) * 2 - 1);
      drag.cornerBias = THREE.MathUtils.clamp(ndcY * 1.4, -1, 1);

      leafProgressMap.current.set(drag.leafIndex, nextProgress);
      invalidate();
    },
    [size.width, size.height, invalidate]
  );

  const handleBookPointerUp = useCallback(() => {
    if (controlsRef?.current) {
      controlsRef.current.enabled = true;
    }
    const drag = dragStateRef.current;
    if (!drag.active) return;
    drag.active = false;

    const flickThreshold = 0.45;
    const movedDist = Math.abs(drag.lastX - drag.startX);

    let shouldFlipForward;
    if (movedDist < 10) {
      shouldFlipForward = drag.direction === 1;
    } else if (Math.abs(drag.velocityX) > flickThreshold) {
      shouldFlipForward = drag.velocityX < 0;
    } else {
      shouldFlipForward = drag.progress > 0.45;
    }

    if (drag.direction === 1 && shouldFlipForward) {
      setCurrentLeaf((prev) => Math.min(totalLeaves, prev + 1));
      soundEngine.playPageFlip();
    } else if (drag.direction === -1 && !shouldFlipForward) {
      setCurrentLeaf((prev) => Math.max(0, prev - 1));
      soundEngine.playPageFlip();
    }
    invalidate();
  }, [totalLeaves, setCurrentLeaf, controlsRef, invalidate]);

  const handleForeEdgePointerMove = useCallback(
    (e) => {
      if (!isClosed) return;
      e.stopPropagation();
      const localPt = e.point.clone();
      if (bookGroupRef.current) {
        bookGroupRef.current.worldToLocal(localPt);
      }
      const halfT = bookThickness * 0.5;
      const rawRatio = (halfT - localPt.z) / Math.max(0.001, bookThickness);
      const ratio = THREE.MathUtils.clamp(rawRatio, 0, 1);
      setHoverRatio(ratio);

      const targetPage = Math.max(
        1,
        Math.min(bookData?.totalPages || 1, Math.round(ratio * (bookData?.totalPages || 1)))
      );
      onForeEdgeHover?.({
        ratio,
        targetPage,
        clientX: e.clientX,
        clientY: e.clientY
      });
      invalidate();
    },
    [isClosed, bookThickness, bookData, onForeEdgeHover, invalidate]
  );

  const handleForeEdgeClickOrRelease = useCallback(
    (e) => {
      if (!isClosed) return;
      e.stopPropagation();
      const ratio = hoverRatio ?? 0.5;
      const targetLeaf = Math.max(
        0,
        Math.min(totalLeaves - 1, Math.round(ratio * (totalLeaves - 1)))
      );
      for (let i = Math.max(0, targetLeaf - 5); i <= Math.min(totalLeaves - 1, targetLeaf + 5); i += 1) {
        leafProgressMap.current.set(i, i < targetLeaf ? 1 : 0);
      }
      setCurrentLeaf(targetLeaf);
      setIsClosed(false);
      setHoverRatio(null);
      onForeEdgeLeave?.();
      soundEngine.playBookThud(true);
      invalidate();
    },
    [isClosed, hoverRatio, totalLeaves, setCurrentLeaf, setIsClosed, onForeEdgeLeave, invalidate]
  );

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    let needsMoreFrames = false;

    const aspect = size.width / Math.max(1, size.height);
    const isPortrait = aspect < 0.9;
    const closedT = THREE.MathUtils.damp(closeProgressRef.current, isClosed ? 1 : 0, 7.5, dt);
    if (Math.abs(closedT - (isClosed ? 1 : 0)) > 0.002) {
      needsMoreFrames = true;
    }
    closeProgressRef.current = closedT;

    if (bookGroupRef.current) {
      bookGroupRef.current.rotation.y = THREE.MathUtils.lerp(0, -Math.PI * 0.43, closedT);
      bookGroupRef.current.rotation.x = THREE.MathUtils.lerp(0, -0.14, closedT);
      bookGroupRef.current.position.x = THREE.MathUtils.lerp(0, -0.18, closedT);
      bookGroupRef.current.position.z = THREE.MathUtils.lerp(0, 0.55, closedT);
    }

    // 仅在切换开合或重置视角时平滑相机，到达后释放控制权给 OrbitControls
    if (camAnimatingRef.current) {
      const openDist = isPortrait ? Math.max(4.6, 3.6 / Math.max(0.45, aspect)) : 3.45;
      const openY = isPortrait ? 1.45 : 0.95;
      const closedDist = isPortrait ? Math.max(3.1, 2.35 / Math.max(0.45, aspect)) : 2.55;

      const targetCamPos = new THREE.Vector3(
        THREE.MathUtils.lerp(0, 0.12, closedT),
        THREE.MathUtils.lerp(openY, 0.35, closedT),
        THREE.MathUtils.lerp(openDist, closedDist, closedT)
      );
      const targetLookAt = new THREE.Vector3(
        THREE.MathUtils.lerp(0, 0.05, closedT),
        THREE.MathUtils.lerp(0, -0.02, closedT),
        THREE.MathUtils.lerp(0, 0.45, closedT)
      );

      camera.position.lerp(targetCamPos, 1 - Math.exp(-8 * dt));
      if (controlsRef?.current) {
        controlsRef.current.target.lerp(targetLookAt, 1 - Math.exp(-8 * dt));
        controlsRef.current.update();
      } else {
        camera.lookAt(targetLookAt);
      }

      if (camera.position.distanceTo(targetCamPos) < 0.02 && Math.abs(closedT - (isClosed ? 1 : 0)) < 0.01) {
        camAnimatingRef.current = false;
      } else {
        needsMoreFrames = true;
      }
    }

    if (frontCoverPivotRef.current) {
      frontCoverPivotRef.current.rotation.y = THREE.MathUtils.lerp(-Math.PI, 0, closedT);
    }

    const riffling = isRiffling || (riffleSignalRef?.current?.active ?? false);
    const dampSpeed = riffling ? 15.5 : 8.5;

    visibleLeafIndices.forEach((leafIdx) => {
      const uniforms = leafUniformsMap.current.get(leafIdx);
      if (!uniforms) return;

      uniforms.uWind.value = isClosed ? 0 : windStrength;
      uniforms.uTime.value = state.clock.elapsedTime;

      const drag = dragStateRef.current;
      const targetP = isClosed ? 0 : leafIdx < currentLeaf ? 1 : 0;

      if (drag.active && drag.leafIndex === leafIdx) {
        uniforms.uProgress.value = drag.progress;
        uniforms.uCornerDrag.value = drag.cornerBias;
        uniforms.uBend.value = 0.55;
        needsMoreFrames = true;
        return;
      }

      const prevP = leafProgressMap.current.get(leafIdx) ?? targetP;
      const staggerSpeed = riffling
        ? Math.max(6, dampSpeed - Math.abs(leafIdx - currentLeaf) * 2.1)
        : dampSpeed;

      const nextP = THREE.MathUtils.damp(prevP, targetP, staggerSpeed, dt);
      leafProgressMap.current.set(leafIdx, nextP);
      uniforms.uProgress.value = nextP;

      const midFactor = Math.sin(nextP * Math.PI);
      uniforms.uBend.value = riffling ? 0.65 * midFactor + 0.15 : 0.44 * midFactor + 0.12;
      uniforms.uCornerDrag.value = THREE.MathUtils.damp(uniforms.uCornerDrag.value, 0, 8, dt);

      if (Math.abs(nextP - targetP) > 0.002) {
        needsMoreFrames = true;
      }
    });

    if (windStrength > 0.01 && !isClosed) {
      needsMoreFrames = true;
    }

    if (foreEdgeHighlightRef.current && hoverRatio !== null && isClosed) {
      foreEdgeHighlightRef.current.position.z = bookThickness * (0.5 - hoverRatio);
    }

    if (needsMoreFrames) {
      invalidate();
    }
  });

  return (
    <group ref={bookGroupRef}>
      {/* 局部书本翻页交互热区（只覆盖书本左右双页区域，不遮挡外部空白处，让 OrbitControls 自由旋转！） */}
      {!isClosed && (
        <mesh
          position={[0, 0, 0.08]}
          onPointerDown={handleBookPointerDown}
          onPointerMove={handleBookPointerMove}
          onPointerUp={handleBookPointerUp}
          onPointerCancel={handleBookPointerUp}
        >
          <planeGeometry args={[PAGE_WIDTH * 2.15, PAGE_HEIGHT * 1.08]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {/* 后封底 + 内侧衬页 */}
      <group position={[0, 0, -bookThickness * 0.5 - COVER_THICK * 0.5]}>
        <mesh position={[COVER_W * 0.5 - 0.02, 0, 0]} material={backCoverMaterial} receiveShadow castShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_THICK]} />
        </mesh>
        <mesh position={[PAGE_WIDTH * 0.5 + 0.01, 0, COVER_THICK * 0.5 + 0.002]} material={flyleafMaterial}>
          <planeGeometry args={[PAGE_WIDTH, PAGE_HEIGHT]} />
        </mesh>
      </group>

      {/* 书脊 */}
      <mesh position={[-0.025, 0, 0]} material={spineMaterial} castShadow receiveShadow>
        <boxGeometry args={[0.058, COVER_H, bookThickness + COVER_THICK * 2]} />
      </mesh>

      {/* 前硬壳封面 + 内侧不透明米白衬页（彻底消除第0页左侧露封面问题） */}
      <group ref={frontCoverPivotRef} position={[0, 0, bookThickness * 0.5 + COVER_THICK * 0.5]}>
        <mesh position={[COVER_W * 0.5 - 0.02, 0, 0]} material={coverMaterial} receiveShadow castShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_THICK]} />
        </mesh>
        <mesh
          position={[PAGE_WIDTH * 0.5 + 0.01, 0, -COVER_THICK * 0.5 - 0.002]}
          rotation={[0, Math.PI, 0]}
          material={flyleafMaterial}
        >
          <planeGeometry args={[PAGE_WIDTH, PAGE_HEIGHT]} />
        </mesh>
      </group>

      {/* 合书状态下的书口厚度交互块 */}
      {isClosed && (
        <group>
          <mesh position={[PAGE_WIDTH * 0.5, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[PAGE_WIDTH, PAGE_HEIGHT, bookThickness]} />
            <meshStandardMaterial
              map={foreEdgeTexture}
              color="#f3ecde"
              roughness={0.86}
              metalness={0.02}
              envMapIntensity={0.65}
            />
          </mesh>

          <mesh
            position={[PAGE_WIDTH + 0.015, 0, 0]}
            rotation={[0, Math.PI / 2, 0]}
            onPointerMove={handleForeEdgePointerMove}
            onPointerOut={() => {
              setHoverRatio(null);
              onForeEdgeLeave?.();
            }}
            onClick={handleForeEdgeClickOrRelease}
            onPointerUp={handleForeEdgeClickOrRelease}
          >
            <planeGeometry args={[bookThickness + 0.14, PAGE_HEIGHT + 0.1]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>

          {hoverRatio !== null && (
            <mesh ref={foreEdgeHighlightRef} position={[PAGE_WIDTH + 0.008, 0, 0]}>
              <boxGeometry args={[0.024, PAGE_HEIGHT + 0.02, 0.018]} />
              <meshBasicMaterial color="#f0c46c" />
            </mesh>
          )}
        </group>
      )}

      {/* 展开状态下的动态书页池 */}
      {!isClosed &&
        visibleLeafIndices.map((leafIdx) => {
          const frontPage = leafIdx * 2 + 1;
          const backPage = leafIdx * 2 + 2;
          return (
            <Page
              key={leafIdx}
              leafIndex={leafIdx}
              totalLeaves={totalLeaves}
              frontTexture={getTextureForPage(frontPage)}
              backTexture={getTextureForPage(backPage)}
              registerLeafRef={registerLeafRef}
            />
          );
        })}
    </group>
  );
}
