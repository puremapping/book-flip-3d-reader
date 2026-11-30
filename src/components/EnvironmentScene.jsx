import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';

/**
 * 程序化生成胡桃木书桌纹理与草地纹理（零外部图片依赖）
 */
function createSurfaceTexture(sceneType) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (sceneType === 'grass') {
    const grad = ctx.createLinearGradient(0, 0, 512, 512);
    grad.addColorStop(0, '#36582a');
    grad.addColorStop(0.5, '#2e4d23');
    grad.addColorStop(1, '#26421d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // 草叶纹理点缀
    for (let i = 0; i < 3600; i += 1) {
      const x = (i * 173) % 512;
      const y = (i * 293) % 512;
      const h = 4 + (i % 7);
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(130, 175, 82, 0.28)' : 'rgba(32, 58, 22, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (i % 5) - 2, y - h);
      ctx.stroke();
    }
  } else {
    // 书桌 / 夜间壁炉：深胡桃木纹理
    const isNight = sceneType === 'night';
    ctx.fillStyle = isNight ? '#211813' : '#4a3222';
    ctx.fillRect(0, 0, 512, 512);

    for (let y = 0; y < 512; y += 2) {
      const wave = Math.sin(y * 0.04) * 8 + Math.cos(y * 0.11) * 4;
      const alpha = isNight ? 0.08 : 0.14;
      ctx.strokeStyle = y % 4 === 0 ? `rgba(24, 14, 8, ${alpha})` : `rgba(110, 76, 50, ${alpha * 0.65})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(170, y + wave, 340, y - wave, 512, y);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = 8;
  return tex;
}

/**
 * 多场景真实环境与动态光源组件（书桌 / 草地 / 壁炉夜读）
 */
export default function EnvironmentScene({
  sceneType = 'desk',
  lightAngle = 45,
  autoLight = false
}) {
  const { invalidate } = useThree();
  const mainLightRef = useRef();
  const fireLightRef = useRef();
  const lampBulbRef = useRef();

  const surfaceTex = useMemo(() => createSurfaceTexture(sceneType), [sceneType]);

  useEffect(() => {
    return () => {
      surfaceTex.dispose();
    };
  }, [surfaceTex]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const activeAngle = autoLight ? (lightAngle + t * 24) % 360 : lightAngle;
    const rad = (activeAngle * Math.PI) / 180;
    const radius = 4.6;

    if (mainLightRef.current) {
      mainLightRef.current.position.set(
        Math.cos(rad) * radius,
        sceneType === 'grass' ? 5.8 : 4.2,
        Math.sin(rad) * radius
      );
    }

    if (lampBulbRef.current) {
      lampBulbRef.current.position.set(
        Math.cos(rad) * 2.9,
        2.15,
        Math.sin(rad) * 2.9
      );
    }

    // 壁炉摇曳火光
    if (sceneType === 'night' && fireLightRef.current) {
      fireLightRef.current.intensity = 1.6 + Math.sin(t * 7.5) * 0.25 + Math.cos(t * 13.0) * 0.15;
      invalidate();
    } else if (autoLight) {
      invalidate();
    }
  });

  const bgColor =
    sceneType === 'grass' ? '#7fa4b8' : sceneType === 'night' ? '#0d0a09' : '#261e19';

  return (
    <>
      <color attach="background" args={[bgColor]} />

      {/* 纯本地程序化 Studio / Outdoor 环境贴图 */}
      <Environment resolution={256}>
        <group rotation={[-Math.PI / 3, 0, 0]}>
          <Lightformer
            form="rect"
            intensity={sceneType === 'night' ? 0.9 : sceneType === 'grass' ? 2.8 : 2.2}
            color={sceneType === 'grass' ? '#eef8ff' : sceneType === 'night' ? '#ff9d52' : '#fff0d6'}
            position={[0, 4, 2]}
            scale={[9, 5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={sceneType === 'night' ? 0.5 : 1.2}
            color={sceneType === 'grass' ? '#b8e090' : '#ffd8a8'}
            position={[-4, 1, 3]}
            scale={[5, 5, 1]}
          />
          <Lightformer
            form="rect"
            intensity={sceneType === 'grass' ? 1.6 : 0.9}
            color="#d8e7ff"
            position={[4, 2, -2]}
            scale={[5, 5, 1]}
          />
        </group>
      </Environment>

      <ambientLight
        intensity={sceneType === 'night' ? 0.25 : sceneType === 'grass' ? 0.65 : 0.45}
        color={sceneType === 'grass' ? '#f5fff4' : '#fff4e3'}
      />

      {/* 可移动主光源 */}
      <directionalLight
        ref={mainLightRef}
        position={[3.2, 4.5, 3.2]}
        intensity={sceneType === 'night' ? 0.85 : sceneType === 'grass' ? 2.1 : 1.55}
        color={sceneType === 'grass' ? '#fffbe8' : sceneType === 'night' ? '#ffbe82' : '#ffefd4'}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0004}
      />

      {/* 书桌台灯 / 移动点光源指示灯罩 */}
      {sceneType === 'desk' && (
        <group ref={lampBulbRef} position={[2.2, 2.15, 2.0]}>
          <mesh>
            <sphereGeometry args={[0.07, 16, 16]} />
            <meshBasicMaterial color="#ffe5b4" />
          </mesh>
          <pointLight intensity={1.1} distance={8} color="#ffd79a" />
        </group>
      )}

      {/* 壁炉摇曳暖光 */}
      {sceneType === 'night' && (
        <pointLight
          ref={fireLightRef}
          position={[-2.6, 1.4, 2.2]}
          intensity={1.6}
          distance={9}
          color="#ff7b29"
        />
      )}

      {/* 真实地面（胡桃木书桌 / 阳光草地） */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -1.18, 0]}
        receiveShadow
      >
        <planeGeometry args={[28, 28]} />
        <meshStandardMaterial
          map={surfaceTex}
          roughness={sceneType === 'grass' ? 0.95 : 0.68}
          metalness={sceneType === 'grass' ? 0.0 : 0.08}
          envMapIntensity={sceneType === 'grass' ? 0.4 : 0.75}
        />
      </mesh>

      <ContactShadows
        position={[0, -1.16, 0]}
        opacity={sceneType === 'night' ? 0.78 : 0.56}
        scale={9}
        blur={2.2}
        far={3.5}
        color="#050403"
      />
    </>
  );
}
