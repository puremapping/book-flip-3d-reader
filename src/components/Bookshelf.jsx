import React, { useMemo, useState } from 'react';
import * as THREE from 'three';

const COVER_COLORS = {
  linen: '#243a34',
  leather: '#5c1f24',
  kraft: '#8d6e4c',
  velvet: '#1b2845'
};

/**
 * 书脊纹理生成器（显示竖排/横排书名与烫金脊线）
 */
function createSpineTexture(title, coverStyle = 'linen', isActive = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = COVER_COLORS[coverStyle] || COVER_COLORS.linen;
  ctx.fillRect(0, 0, 128, 512);

  // 书脊上下烫金装饰线
  ctx.fillStyle = isActive ? '#ffd97d' : '#d8b26a';
  ctx.fillRect(10, 42, 108, 5);
  ctx.fillRect(10, 56, 108, 2);
  ctx.fillRect(10, 456, 108, 2);
  ctx.fillRect(10, 464, 108, 5);

  // 竖排书名
  ctx.fillStyle = isActive ? '#fff2cc' : '#f2dfba';
  ctx.font = '600 22px "Songti SC", "Noto Serif SC", "PingFang SC", serif';
  ctx.textAlign = 'center';
  const chars = (title || '无题').slice(0, 11).split('');
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, 64, 112 + idx * 30);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function ShelfBook({ book, index, totalInRow, isActive, onSelect }) {
  const [hovered, setHovered] = useState(false);
  const spineTex = useMemo(
    () => createSpineTexture(book.title, book.coverStyle, isActive),
    [book.title, book.coverStyle, isActive]
  );

  const thickness = Math.min(0.32, Math.max(0.16, Math.ceil(book.totalPages / 2) * 0.005));
  const spacing = 0.36;
  const xPos = (index - (totalInRow - 1) / 2) * spacing;
  const pullZ = hovered ? 0.24 : isActive ? 0.14 : 0;

  return (
    <group
      position={[xPos, 0.72, pullZ]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(book.id);
      }}
    >
      {/* 书脊朝前立放 */}
      <mesh castShadow receiveShadow>
        <boxGeometry args={[thickness, 1.42, 1.02]} />
        <meshStandardMaterial
          color={COVER_COLORS[book.coverStyle] || COVER_COLORS.linen}
          roughness={0.76}
          metalness={0.08}
        />
      </mesh>
      {/* 书脊正面贴图 */}
      <mesh position={[0, 0, 0.512]}>
        <planeGeometry args={[thickness * 0.96, 1.38]} />
        <meshStandardMaterial map={spineTex} roughness={0.7} />
      </mesh>
      {/* 顶部纸张页块 */}
      <mesh position={[0, 0.712, 0]}>
        <boxGeometry args={[thickness * 0.86, 0.01, 0.96]} />
        <meshStandardMaterial color="#efe6d4" roughness={0.9} />
      </mesh>
    </group>
  );
}

/**
 * 仿真 3D 木质书架组件：展示内置与用户导入的所有书籍，点击即可取下阅读
 */
export default function Bookshelf({ library, activeBookId, onSelectBook }) {
  const rowSize = 6;
  const rows = useMemo(() => {
    const res = [];
    for (let i = 0; i < library.length; i += rowSize) {
      res.push(library.slice(i, i + rowSize));
    }
    if (res.length === 0) res.push([]);
    return res;
  }, [library]);

  return (
    <group position={[0, -0.35, 0]}>
      {/* 书架背板与侧板 */}
      <mesh position={[0, 0.9, -0.62]} receiveShadow castShadow>
        <boxGeometry args={[3.4, 2.8, 0.08]} />
        <meshStandardMaterial color="#362419" roughness={0.8} />
      </mesh>
      <mesh position={[-1.66, 0.9, -0.05]} receiveShadow castShadow>
        <boxGeometry args={[0.1, 2.8, 1.18]} />
        <meshStandardMaterial color="#422c1e" roughness={0.76} />
      </mesh>
      <mesh position={[1.66, 0.9, -0.05]} receiveShadow castShadow>
        <boxGeometry args={[0.1, 2.8, 1.18]} />
        <meshStandardMaterial color="#422c1e" roughness={0.76} />
      </mesh>

      {rows.slice(0, 2).map((rowBooks, rIdx) => {
        const yShelf = rIdx === 0 ? 0.95 : -0.55;
        return (
          <group key={rIdx} position={[0, yShelf, 0]}>
            {/* 木质层板 */}
            <mesh position={[0, 0, -0.05]} receiveShadow castShadow>
              <boxGeometry args={[3.32, 0.08, 1.16]} />
              <meshStandardMaterial color="#4d3423" roughness={0.72} />
            </mesh>
            {rowBooks.map((book, bIdx) => (
              <ShelfBook
                key={book.id}
                book={book}
                index={bIdx}
                totalInRow={rowBooks.length}
                isActive={book.id === activeBookId}
                onSelect={onSelectBook}
              />
            ))}
          </group>
        );
      })}
    </group>
  );
}
