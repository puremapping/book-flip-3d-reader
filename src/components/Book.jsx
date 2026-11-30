import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import Page, { PAGE_HEIGHT, PAGE_WIDTH } from './Page.jsx';
import { soundEngine } from '../utils/soundEngine.js';

const COVER_W = PAGE_WIDTH + 0.08;
const COVER_H = PAGE_HEIGHT + 0.1;
const COVER_THICK = 0.036;

/**
 * 程序化生成亚麻布纹精装硬壳封面纹理与凹凸贴图（含烫金边框）
 */
function createLinenCoverTextures(bookTitle) {
  const w = 512;
  const h = 720;

  // 颜色纹理
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  // 深墨绿亚麻底色渐变
  const bgGrad = cCtx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, '#243a34');
  bgGrad.addColorStop(0.55, '#1d302b');
  bgGrad.addColorStop(1, '#152420');
  cCtx.fillStyle = bgGrad;
  cCtx.fillRect(0, 0, w, h);

  // 亚麻交叉编织纹理
  cCtx.strokeStyle = 'rgba(255, 255, 255, 0.035)';
  cCtx.lineWidth = 1;
  for (let x = 0; x < w; x += 4) {
    cCtx.beginPath();
    cCtx.moveTo(x, 0);
    cCtx.lineTo(x, h);
    cCtx.stroke();
  }
  cCtx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
  for (let y = 0; y < h; y += 4) {
    cCtx.beginPath();
    cCtx.moveTo(0, y);
    cCtx.lineTo(w, y);
    cCtx.stroke();
  }

  // 烫金双层压印边框
  cCtx.strokeStyle = 'rgba(218, 178, 102, 0.72)';
  cCtx.lineWidth = 3;
  cCtx.strokeRect(36, 40, w - 72, h - 80);
  cCtx.strokeStyle = 'rgba(218, 178, 102, 0.36)';
  cCtx.lineWidth = 1.2;
  cCtx.strokeRect(46, 50, w - 92, h - 100);

  // 烫金书名压印
  cCtx.fillStyle = '#e2be78';
  cCtx.textAlign = 'center';
  cCtx.font = '600 30px "Songti SC", "Noto Serif SC", "PingFang SC", serif';
  const displayTitle = (bookTitle || '3D 物理书').slice(0, 14);
  cCtx.fillText(displayTitle, w / 2, h * 0.36);

  // 中心装饰菱形徽章
  cCtx.strokeStyle = 'rgba(226, 190, 120, 0.55)';
  cCtx.lineWidth = 1.5;
  cCtx.beginPath();
  cCtx.moveTo(w / 2, h * 0.44);
  cCtx.lineTo(w / 2 + 18, h * 0.44 + 18);
  cCtx.lineTo(w / 2, h * 0.44 + 36);
  cCtx.lineTo(w / 2 - 18, h * 0.44 + 18);
  cCtx.closePath();
  cCtx.stroke();

  // 凹凸贴图（布纹颗粒）
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d');
  const img = bCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      const idx = (y * 256 + x) * 4;
      const weave = ((x % 4 === 0) || (y % 4 === 0)) ? 148 : 112;
      const noise = Math.floor(Math.random() * 18);
      const val = Math.min(255, weave + noise);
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

  return { map, bumpMap };
}

/**
 * 程序化生成书口叠层纸页横纹纹理（含微妙切口深浅层次）
 */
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

  // 上下轻微阴影增强立体厚度感
  const edgeGrad = ctx.createLinearGradient(0, 0, 0, 512);
  edgeGrad.addColorStop(0, 'rgba(60, 45, 25, 0.14)');
  edgeGrad.addColorStop(0.08, 'rgba(0, 0, 0, 0)');
  edgeGrad.addColorStop(0.92, 'rgba(0, 0, 0, 0)');
  edgeGrad.addColorStop(1, 'rgba(60, 45, 25, 0.18)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, 256, 512);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 核心 3D 物理书组件
 */
export default function Book({
  bookData,
  currentLeaf,
  setCurrentLeaf,
  isClosed,
  setIsClosed,
  isRiffling,
  getTextureForPage,
  onForeEdgeHover,
  onForeEdgeLeave,
  riffleSignalRef
}) {
  const { camera, size, invalidate } = useThree();
  const bookGroupRef = useRef();
  const frontCoverPivotRef = useRef();
  const backCoverPivotRef = useRef();
  const foreEdgeHighlightRef = useRef();

  const leafUniformsMap = useRef(new Map());
  const leafProgressMap = useRef(new Map());

  const dragStateRef = useRef({
    active: false,
    leafIndex: -1,
    direction: 1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    progress: 0,
    cornerBias: 0
  });

  const closeProgressRef = useRef(isClosed ? 1 : 0);
  const [hoverRatio, setHoverRatio] = useState(null);

  const totalLeaves = Math.max(1, Math.ceil((bookData?.totalPages || 2) / 2));
  // 合书状态下保持足够清晰可点的最小厚度（至少 0.22）
  const bookThickness = Math.min(0.38, Math.max(0.22, totalLeaves * 0.004));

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
  }, [currentLeaf, isClosed, isRiffling, invalidate]);

  const { coverMaterial, backCoverMaterial, spineMaterial, foreEdgeTexture } = useMemo(() => {
    const { map: cMap, bumpMap: cBump } = createLinenCoverTextures(bookData?.title);

    const cMat = new THREE.MeshStandardMaterial({
      map: cMap,
      bumpMap: cBump,
      bumpScale: 0.008,
      roughness: 0.72,
      metalness: 0.08,
      envMapIntensity: 0.85
    });

    const bMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1a2c27'),
      bumpMap: cBump,
      bumpScale: 0.008,
      roughness: 0.78,
      metalness: 0.05,
      envMapIntensity: 0.7
    });

    const sMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#162420'),
      bumpMap: cBump,
      bumpScale: 0.006,
      roughness: 0.68,
      metalness: 0.12,
      envMapIntensity: 0.85
    });

    const fTex = createForeEdgeTexture();
    return {
      coverMaterial: cMat,
      backCoverMaterial: bMat,
      spineMaterial: sMat,
      foreEdgeTexture: fTex
    };
  }, [bookData?.title]);

  useEffect(() => {
    return () => {
      coverMaterial.map?.dispose();
      coverMaterial.bumpMap?.dispose();
      coverMaterial.dispose();
      backCoverMaterial.dispose();
      spineMaterial.dispose();
      foreEdgeTexture.dispose();
    };
  }, [coverMaterial, backCoverMaterial, spineMaterial, foreEdgeTexture]);

  // 拖拽翻页：按下
  const handleStagePointerDown = useCallback(
    (e) => {
      if (isClosed) return;
      e.stopPropagation();

      const ndcX = (e.clientX / size.width) * 2 - 1;
      const ndcY = -((e.clientY / size.height) * 2 - 1);

      const goingForward = ndcX >= 0;
      const targetLeaf = goingForward ? currentLeaf : currentLeaf - 1;
      if (targetLeaf < 0 || targetLeaf >= totalLeaves) return;

      dragStateRef.current = {
        active: true,
        leafIndex: targetLeaf,
        direction: goingForward ? 1 : -1,
        startX: e.clientX,
        startY: e.clientY,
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
    [isClosed, size.width, size.height, currentLeaf, totalLeaves, invalidate]
  );

  // 拖拽翻页：实时滑动弯曲
  const handleStagePointerMove = useCallback(
    (e) => {
      const drag = dragStateRef.current;
      if (!drag.active) return;

      const now = performance.now();
      const dt = Math.max(8, now - drag.lastTime);
      const dx = e.clientX - drag.lastX;
      drag.velocityX = dx / dt;
      drag.lastX = e.clientX;
      drag.lastTime = now;

      const span = Math.max(160, size.width * 0.36);
      const totalDeltaX = e.clientX - drag.startX;

      let nextProgress;
      if (drag.direction === 1) {
        nextProgress = THREE.MathUtils.clamp(-totalDeltaX / span, 0.01, 0.99);
      } else {
        nextProgress = THREE.MathUtils.clamp(1 - totalDeltaX / span, 0.01, 0.99);
      }

      drag.progress = nextProgress;
      const ndcY = -((e.clientY / size.height) * 2 - 1);
      drag.cornerBias = THREE.MathUtils.clamp(ndcY * 1.4, -1, 1);

      leafProgressMap.current.set(drag.leafIndex, nextProgress);
      invalidate();
    },
    [size.width, size.height, invalidate]
  );

  // 拖拽翻页：松手速度判定
  const handleStagePointerUp = useCallback(() => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    drag.active = false;

    const flickThreshold = 0.48;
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
  }, [totalLeaves, setCurrentLeaf, invalidate]);

  // 合书状态下：书口厚度 (Fore-edge) 交互计算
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

  // 逐帧物理阻尼与全端响应式相机自适应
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

    // 关键修复：合书时整本书绕 Y 轴旋转 -78° 并微倾，使右侧书口厚度面 (+X) 直接朝向镜头！
    if (bookGroupRef.current) {
      bookGroupRef.current.rotation.y = THREE.MathUtils.lerp(0, -Math.PI * 0.43, closedT);
      bookGroupRef.current.rotation.x = THREE.MathUtils.lerp(0, -0.14, closedT);
      bookGroupRef.current.position.x = THREE.MathUtils.lerp(0, -0.18, closedT);
      bookGroupRef.current.position.z = THREE.MathUtils.lerp(0, 0.55, closedT);
    }

    // 展开态视角 vs 合书书口特写视角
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

    if (camera.position.distanceTo(targetCamPos) > 0.005) {
      camera.position.lerp(targetCamPos, 1 - Math.exp(-7 * dt));
      needsMoreFrames = true;
    }
    camera.lookAt(targetLookAt);

    // 封面与书脊合拢旋转
    if (frontCoverPivotRef.current) {
      frontCoverPivotRef.current.rotation.y = THREE.MathUtils.lerp(-Math.PI, 0, closedT);
    }

    // 更新可见书页弯曲进度
    const riffling = isRiffling || (riffleSignalRef?.current?.active ?? false);
    const dampSpeed = riffling ? 15.5 : 8.5;

    visibleLeafIndices.forEach((leafIdx) => {
      const uniforms = leafUniformsMap.current.get(leafIdx);
      if (!uniforms) return;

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

    // 更新书口金色高亮缝隙位置
    if (foreEdgeHighlightRef.current && hoverRatio !== null && isClosed) {
      foreEdgeHighlightRef.current.position.z = bookThickness * (0.5 - hoverRatio);
    }

    if (needsMoreFrames) {
      invalidate();
    }
  });

  return (
    <group ref={bookGroupRef}>
      {/* 透明全屏交互捕捉面 */}
      {!isClosed && (
        <mesh
          position={[0, 0, -0.3]}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
        >
          <planeGeometry args={[18, 14]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}

      {/* 后封底 */}
      <group ref={backCoverPivotRef} position={[0, 0, -bookThickness * 0.5 - COVER_THICK * 0.5]}>
        <mesh position={[COVER_W * 0.5 - 0.02, 0, 0]} material={backCoverMaterial} receiveShadow castShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_THICK]} />
        </mesh>
      </group>

      {/* 书脊 */}
      <mesh position={[-0.025, 0, 0]} material={spineMaterial} castShadow receiveShadow>
        <boxGeometry args={[0.058, COVER_H, bookThickness + COVER_THICK * 2]} />
      </mesh>

      {/* 前硬壳封面（带亚麻布纹与烫金边框） */}
      <group ref={frontCoverPivotRef} position={[0, 0, bookThickness * 0.5 + COVER_THICK * 0.5]}>
        <mesh position={[COVER_W * 0.5 - 0.02, 0, 0]} material={coverMaterial} receiveShadow castShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_THICK]} />
        </mesh>
      </group>

      {/* 合书状态下的书口厚度 (Fore-edge) 交互块 */}
      {isClosed && (
        <group>
          <mesh
            position={[PAGE_WIDTH * 0.5, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[PAGE_WIDTH, PAGE_HEIGHT, bookThickness]} />
            <meshStandardMaterial
              map={foreEdgeTexture}
              color="#f3ecde"
              roughness={0.86}
              metalness={0.02}
              envMapIntensity={0.65}
            />
          </mesh>

          {/* 专属加宽书口热区（透明捕捉层，提升鼠标与手指点击容错） */}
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
            <planeGeometry args={[bookThickness + 0.12, PAGE_HEIGHT + 0.08]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>

          {/* 悬停/按住书口时高亮金色缝隙 */}
          {hoverRatio !== null && (
            <mesh
              ref={foreEdgeHighlightRef}
              position={[PAGE_WIDTH + 0.008, 0, 0]}
            >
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
