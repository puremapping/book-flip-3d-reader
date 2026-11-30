import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import Page, { PAGE_HEIGHT, PAGE_WIDTH } from './Page.jsx';
import { soundEngine } from '../utils/soundEngine.js';

const COVER_W = PAGE_WIDTH + 0.08;
const COVER_H = PAGE_HEIGHT + 0.1;
const COVER_THICK = 0.035;

/**
 * 核心 3D 物理书组件
 * - 单页拖拽弯曲翻页 + 瞬时速度 (Flick Velocity) 判定
 * - 滚轮 / 移动端搓书口热区 3~5 页扇形连翻 (Riffling)
 * - 合书 + 书口厚度层 (Fore-edge) 高亮缝隙与掰开定位 (Pinch-Open)
 * - 全端横竖屏响应式相机自适应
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

  // 每一页的着色器 Uniform 引用表 & 物理状态
  const leafUniformsMap = useRef(new Map());
  const leafProgressMap = useRef(new Map());

  // 拖拽状态
  const dragStateRef = useRef({
    active: false,
    leafIndex: -1,
    direction: 1, // 1: 向后翻, -1: 向前翻
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    progress: 0,
    cornerBias: 0
  });

  // 合书状态封面动画进度 (0=展开, 1=合上)
  const closeProgressRef = useRef(isClosed ? 1 : 0);
  const [hoverRatio, setHoverRatio] = useState(null);

  const totalLeaves = Math.max(1, Math.ceil((bookData?.totalPages || 2) / 2));
  const bookThickness = Math.min(0.28, Math.max(0.08, totalLeaves * 0.0032));

  // 可见书页窗口池：仅挂载当前页前后各 5 张，兼顾 3~5 张连翻与大文档性能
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

  const registerLeafRef = useCallback((leafIdx, uniforms) => {
    if (uniforms) {
      leafUniformsMap.current.set(leafIdx, uniforms);
      if (!leafProgressMap.current.has(leafIdx)) {
        leafProgressMap.current.set(leafIdx, leafIdx < currentLeaf ? 1 : 0);
      }
      uniforms.uProgress.value = leafProgressMap.current.get(leafIdx);
    } else {
      leafUniformsMap.current.delete(leafIdx);
    }
  }, [currentLeaf]);

  // 监听外部搓书口信号，触发重绘
  useEffect(() => {
    invalidate();
  }, [currentLeaf, isClosed, isRiffling, invalidate]);

  // 书本材质（亚麻精装封面 + 纸张书口叠层纹理）
  const { coverMaterial, spineMaterial, foreEdgeTexture } = useMemo(() => {
    const cMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#2a3b36'),
      roughness: 0.78,
      metalness: 0.06
    });
    const sMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1f2c28'),
      roughness: 0.7,
      metalness: 0.1
    });

    // 程序化生成书口叠层纸页横纹纹理
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#efe7d6';
    ctx.fillRect(0, 0, 128, 512);
    for (let x = 0; x < 128; x += 2) {
      const shade = 222 + Math.floor(Math.sin(x * 0.7) * 14);
      ctx.fillStyle = `rgb(${shade}, ${shade - 8}, ${shade - 22})`;
      ctx.fillRect(x, 0, 1, 512);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { coverMaterial: cMat, spineMaterial: sMat, foreEdgeTexture: tex };
  }, []);

  useEffect(() => {
    return () => {
      coverMaterial.dispose();
      spineMaterial.dispose();
      foreEdgeTexture.dispose();
    };
  }, [coverMaterial, spineMaterial, foreEdgeTexture]);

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
        // 忽略不支持指针捕获的上下文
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
      drag.velocityX = dx / dt; // px / ms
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

  // 拖拽翻页：松手速度判定 (Flick Velocity)
  const handleStagePointerUp = useCallback(() => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    drag.active = false;

    const flickThreshold = 0.48; // px/ms
    const movedDist = Math.abs(drag.lastX - drag.startX);

    let shouldFlipForward;
    if (movedDist < 10) {
      // 短按点击：直接翻过该页
      shouldFlipForward = drag.direction === 1;
    } else if (Math.abs(drag.velocityX) > flickThreshold) {
      // 瞬时高速甩手：按速度方向决定落页或弹回
      shouldFlipForward = drag.velocityX < 0;
    } else {
      // 低速拖拽：过半落页，否则弹回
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
      // 根据局部 Z 坐标计算书口厚度比例 t in [0, 1]
      const localPt = e.point.clone();
      if (bookGroupRef.current) {
        bookGroupRef.current.worldToLocal(localPt);
      }
      const halfT = bookThickness * 0.5;
      // 顶部封面对应第 0 页，底部对应末页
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
      // 瞬间把目标页之前的页设为已翻状态，从该缝隙掰开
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

    // 1. 响应式相机：根据屏幕宽高比自适应视距与俯仰角
    const aspect = size.width / Math.max(1, size.height);
    const isPortrait = aspect < 0.9;
    const closedT = THREE.MathUtils.damp(closeProgressRef.current, isClosed ? 1 : 0, 7.5, dt);
    if (Math.abs(closedT - (isClosed ? 1 : 0)) > 0.002) {
      needsMoreFrames = true;
    }
    closeProgressRef.current = closedT;

    // 展开态视角 vs 合书观察书口厚度侧俯视角
    const openDist = isPortrait ? Math.max(4.6, 3.6 / Math.max(0.45, aspect)) : 3.55;
    const openY = isPortrait ? 1.55 : 1.05;
    const openZ = openDist;

    const closedDist = isPortrait ? Math.max(3.6, 2.8 / Math.max(0.45, aspect)) : 2.85;
    const targetCamPos = new THREE.Vector3(
      THREE.MathUtils.lerp(0, 1.35, closedT),
      THREE.MathUtils.lerp(openY, 1.45, closedT),
      THREE.MathUtils.lerp(openZ, closedDist, closedT)
    );
    const targetLookAt = new THREE.Vector3(
      THREE.MathUtils.lerp(0, PAGE_WIDTH * 0.42, closedT),
      0,
      0
    );

    if (camera.position.distanceTo(targetCamPos) > 0.005) {
      camera.position.lerp(targetCamPos, 1 - Math.exp(-7 * dt));
      needsMoreFrames = true;
    }
    camera.lookAt(targetLookAt);

    // 2. 封面与书脊合拢旋转
    if (frontCoverPivotRef.current) {
      const targetFrontRot = THREE.MathUtils.lerp(-Math.PI, 0, closedT);
      frontCoverPivotRef.current.rotation.y = targetFrontRot;
    }

    // 3. 更新可见书页的弯曲进度（支持搓页模式 3~5 页交错扇形）
    const riffling = isRiffling || (riffleSignalRef?.current?.active ?? false);
    const dampSpeed = riffling ? 15.5 : 8.5;

    visibleLeafIndices.forEach((leafIdx) => {
      const uniforms = leafUniformsMap.current.get(leafIdx);
      if (!uniforms) return;

      const drag = dragStateRef.current;
      let targetP = isClosed ? 0 : leafIdx < currentLeaf ? 1 : 0;

      // 若正在被拖拽，跳过自动阻尼，直接使用拖拽进度
      if (drag.active && drag.leafIndex === leafIdx) {
        uniforms.uProgress.value = drag.progress;
        uniforms.uCornerDrag.value = drag.cornerBias;
        uniforms.uBend.value = 0.55;
        needsMoreFrames = true;
        return;
      }

      const prevP = leafProgressMap.current.get(leafIdx) ?? targetP;
      // 搓页模式下，离目标页越近滞后越少，形成 3~5 页扇形交错弧线
      const staggerSpeed = riffling
        ? Math.max(6, dampSpeed - Math.abs(leafIdx - currentLeaf) * 2.1)
        : dampSpeed;

      const nextP = THREE.MathUtils.damp(prevP, targetP, staggerSpeed, dt);
      leafProgressMap.current.set(leafIdx, nextP);
      uniforms.uProgress.value = nextP;

      // 动态弯曲强度随翻页速度与中段位置变化
      const midFactor = Math.sin(nextP * Math.PI);
      uniforms.uBend.value = riffling ? 0.65 * midFactor + 0.15 : 0.42 * midFactor + 0.12;
      uniforms.uCornerDrag.value = THREE.MathUtils.damp(uniforms.uCornerDrag.value, 0, 8, dt);

      if (Math.abs(nextP - targetP) > 0.002) {
        needsMoreFrames = true;
      }
    });

    // 4. 更新书口金色高亮缝隙位置
    if (foreEdgeHighlightRef.current && hoverRatio !== null && isClosed) {
      const zOffset = bookThickness * (0.5 - hoverRatio);
      foreEdgeHighlightRef.current.position.z = zOffset;
    }

    if (needsMoreFrames) {
      invalidate();
    }
  });

  return (
    <group ref={bookGroupRef}>
      {/* 透明全屏交互捕捉面：捕获 CPU 射线不可见的弯曲网格拖拽 */}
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
        <mesh position={[COVER_W * 0.5 - 0.02, 0, 0]} material={coverMaterial} receiveShadow castShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_THICK]} />
        </mesh>
      </group>

      {/* 书脊 */}
      <mesh position={[-0.025, 0, 0]} material={spineMaterial} castShadow receiveShadow>
        <boxGeometry args={[0.055, COVER_H, bookThickness + COVER_THICK * 2]} />
      </mesh>

      {/* 前硬壳封面（围绕书脊旋转） */}
      <group ref={frontCoverPivotRef} position={[0, 0, bookThickness * 0.5 + COVER_THICK * 0.5]}>
        <mesh position={[COVER_W * 0.5 - 0.02, 0, 0]} material={coverMaterial} castShadow receiveShadow>
          <boxGeometry args={[COVER_W, COVER_H, COVER_THICK]} />
        </mesh>
      </group>

      {/* 合书状态下的真实纸张叠层书口 (Fore-edge) 交互块 */}
      {isClosed && (
        <group>
          <mesh
            position={[PAGE_WIDTH * 0.5, 0, 0]}
            onPointerMove={handleForeEdgePointerMove}
            onPointerOut={() => {
              setHoverRatio(null);
              onForeEdgeLeave?.();
            }}
            onClick={handleForeEdgeClickOrRelease}
            onPointerUp={handleForeEdgeClickOrRelease}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[PAGE_WIDTH, PAGE_HEIGHT, bookThickness]} />
            <meshStandardMaterial
              map={foreEdgeTexture}
              color="#f3ecde"
              roughness={0.88}
              metalness={0.02}
            />
          </mesh>

          {/* 悬停/按住书口时高亮金色缝隙 */}
          {hoverRatio !== null && (
            <mesh
              ref={foreEdgeHighlightRef}
              position={[PAGE_WIDTH + 0.004, 0, 0]}
            >
              <boxGeometry args={[0.018, PAGE_HEIGHT + 0.01, 0.014]} />
              <meshBasicMaterial color="#e0b366" />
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
