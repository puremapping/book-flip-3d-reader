import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import Book from './components/Book.jsx';
import Bookshelf from './components/Bookshelf.jsx';
import EnvironmentScene from './components/EnvironmentScene.jsx';
import {
  createBuiltInLibrary,
  PageTexturePool,
  parseLocalFile
} from './utils/bookParser.js';
import { soundEngine } from './utils/soundEngine.js';

const SCENE_OPTIONS = [
  { id: 'desk', label: '胡桃木书桌' },
  { id: 'grass', label: '阳光草地' },
  { id: 'night', label: '壁炉夜读' }
];

const BINDING_OPTIONS = [
  { id: 'linen', label: '墨绿亚麻' },
  { id: 'leather', label: '酒红皮革' },
  { id: 'kraft', label: '复古牛皮纸' },
  { id: 'velvet', label: '深海绒布' }
];

export default function App() {
  const [library, setLibrary] = useState(() => createBuiltInLibrary());
  const [activeBookId, setActiveBookId] = useState('sample-1');
  const [shelfMode, setShelfMode] = useState(false);

  const [sceneType, setSceneType] = useState('desk');
  const [coverStyleOverride, setCoverStyleOverride] = useState(null);
  const [windStrength, setWindStrength] = useState(0);
  const [lightAngle, setLightAngle] = useState(45);
  const [autoLight, setAutoLight] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  const [currentLeaf, setCurrentLeaf] = useState(1);
  const [isClosed, setIsClosed] = useState(false);
  const [isRiffling, setIsRiffling] = useState(false);
  const [muted, setMuted] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [foreEdgeTip, setForeEdgeTip] = useState(null);
  const [thumbActive, setThumbActive] = useState(false);
  const [resetCamSignal, setResetCamSignal] = useState(0);
  const [, setRenderTick] = useState(0);

  const controlsRef = useRef(null);
  const fileInputRef = useRef(null);
  const riffleTimerRef = useRef(null);
  const wheelAccumRef = useRef(0);
  const riffleSignalRef = useRef({ active: false });
  const pinchStartDistRef = useRef(null);
  const thumbTouchRef = useRef({ active: false, lastY: 0, accum: 0 });

  const bookData = useMemo(
    () => library.find((b) => b.id === activeBookId) || library[0],
    [library, activeBookId]
  );

  const activeCoverStyle = coverStyleOverride || bookData.coverStyle || 'linen';
  const totalLeaves = Math.max(1, Math.ceil(bookData.totalPages / 2));

  const texturePool = useMemo(() => {
    return new PageTexturePool(bookData, () => {
      setRenderTick((t) => t + 1);
    });
  }, [bookData]);

  useEffect(() => {
    return () => {
      texturePool.dispose();
    };
  }, [texturePool]);

  const getTextureForPage = useCallback(
    (pageNum) => texturePool.getTexture(pageNum),
    [texturePool]
  );

  const stepPages = useCallback(
    (deltaLeaves, fastRiffle = false) => {
      if (isClosed || shelfMode) return;
      setCurrentLeaf((prev) => {
        const next = Math.max(0, Math.min(totalLeaves, prev + deltaLeaves));
        if (next !== prev) {
          if (fastRiffle) {
            soundEngine.playRiffleTick();
          } else {
            soundEngine.playPageFlip();
          }
        }
        return next;
      });

      if (fastRiffle) {
        setIsRiffling(true);
        riffleSignalRef.current.active = true;
        clearTimeout(riffleTimerRef.current);
        riffleTimerRef.current = setTimeout(() => {
          setIsRiffling(false);
          riffleSignalRef.current.active = false;
        }, 260);
      }
    },
    [isClosed, shelfMode, totalLeaves]
  );

  const toggleBookClosed = useCallback(() => {
    if (shelfMode) return;
    setIsClosed((prev) => {
      const next = !prev;
      soundEngine.playBookThud(!next);
      setForeEdgeTip(null);
      return next;
    });
  }, [shelfMode]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        toggleBookClosed();
      } else if (e.code === 'ArrowRight' || e.code === 'PageDown') {
        e.preventDefault();
        stepPages(1, false);
      } else if (e.code === 'ArrowLeft' || e.code === 'PageUp') {
        e.preventDefault();
        stepPages(-1, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleBookClosed, stepPages]);

  const handleWheel = useCallback(
    (e) => {
      // 按住 Ctrl / Alt 时留给 OrbitControls 缩放镜头；普通滚轮用于搓书口翻页
      if (e.ctrlKey || e.altKey || isClosed || shelfMode) return;
      const absDelta = Math.abs(e.deltaY);
      wheelAccumRef.current += e.deltaY;

      if (absDelta >= 55) {
        const dir = e.deltaY > 0 ? 1 : -1;
        stepPages(dir, true);
        wheelAccumRef.current = 0;
      } else if (Math.abs(wheelAccumRef.current) >= 48) {
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        stepPages(dir, false);
        wheelAccumRef.current = 0;
      }
    },
    [isClosed, shelfMode, stepPages]
  );

  const handleShellTouchStart = useCallback((e) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
    }
  }, []);

  const handleShellTouchMove = useCallback(
    (e) => {
      if (e.touches.length === 2 && pinchStartDistRef.current !== null && !shelfMode) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        if (pinchStartDistRef.current - dist > 58 && !isClosed) {
          pinchStartDistRef.current = null;
          setIsClosed(true);
          soundEngine.playBookThud(false);
        } else if (dist - pinchStartDistRef.current > 58 && isClosed) {
          pinchStartDistRef.current = null;
          setIsClosed(false);
          soundEngine.playBookThud(true);
        }
      }
    },
    [isClosed, shelfMode]
  );

  const handleShellTouchEnd = useCallback(() => {
    pinchStartDistRef.current = null;
  }, []);

  const handleThumbPointerDown = (e) => {
    e.stopPropagation();
    setThumbActive(true);
    thumbTouchRef.current = { active: true, lastY: e.clientY, accum: 0 };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略
    }
  };

  const handleThumbPointerMove = (e) => {
    if (!thumbTouchRef.current.active || isClosed || shelfMode) return;
    e.stopPropagation();
    const dy = e.clientY - thumbTouchRef.current.lastY;
    thumbTouchRef.current.lastY = e.clientY;
    thumbTouchRef.current.accum += dy;

    const fast = Math.abs(dy) > 9;
    const threshold = fast ? 14 : 28;

    if (Math.abs(thumbTouchRef.current.accum) >= threshold) {
      const dir = thumbTouchRef.current.accum > 0 ? 1 : -1;
      stepPages(dir, fast);
      thumbTouchRef.current.accum = 0;
    }
  };

  const handleThumbPointerUp = (e) => {
    e.stopPropagation();
    thumbTouchRef.current.active = false;
    setThumbActive(false);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingMsg(`正在解析《${file.name}》并上架...`);
    try {
      const nextBook = await parseLocalFile(file);
      setLibrary((prev) => [...prev, nextBook]);
      setActiveBookId(nextBook.id);
      setCoverStyleOverride(null);
      setCurrentLeaf(1);
      setIsClosed(false);
      setShelfMode(false);
      setTocOpen(false);
    } catch (err) {
      alert(err?.message || '文件解析失败，请确认文件格式');
    } finally {
      setLoadingMsg('');
      e.target.value = '';
    }
  };

  const handleForeEdgeHover = useCallback(
    ({ targetPage, clientX, clientY }) => {
      let matchedChapter = bookData.chapters[0]?.title || '正文';
      for (const ch of bookData.chapters) {
        if (ch.page <= targetPage) {
          matchedChapter = ch.title;
        } else {
          break;
        }
      }
      const isTouch = window.matchMedia('(pointer: coarse)').matches;
      const tipX = Math.max(95, Math.min(window.innerWidth - 95, clientX - (isTouch ? 42 : 0)));
      const tipY = Math.max(80, clientY - (isTouch ? 64 : 24));
      setForeEdgeTip({ page: targetPage, chapter: matchedChapter, x: tipX, y: tipY });
    },
    [bookData.chapters]
  );

  const handleSelectFromShelf = useCallback((bookId) => {
    setActiveBookId(bookId);
    setCoverStyleOverride(null);
    setCurrentLeaf(1);
    setIsClosed(false);
    setShelfMode(false);
    setResetCamSignal((s) => s + 1);
    soundEngine.playBookThud(true);
  }, []);

  const displayPage = Math.min(bookData.totalPages, currentLeaf * 2 + 1);

  return (
    <div
      className="reader-shell"
      onWheel={handleWheel}
      onTouchStart={handleShellTouchStart}
      onTouchMove={handleShellTouchMove}
      onTouchEnd={handleShellTouchEnd}
    >
      <header className="top-bar">
        <div className="brand-pill">
          <span className="book-title-text" title={bookData.title}>
            {shelfMode ? '我的 3D 藏书架' : bookData.title}
          </span>
          {!shelfMode && (
            <span className="page-badge">
              {displayPage} / {bookData.totalPages}
            </span>
          )}
        </div>

        <div className="tool-group">
          <button
            type="button"
            className={`icon-btn ${shelfMode ? 'active' : ''}`}
            onClick={() => {
              setShelfMode((v) => !v);
              setTocOpen(false);
              setForeEdgeTip(null);
            }}
          >
            {shelfMode ? '返回阅读' : '书架'}
          </button>

          {!shelfMode && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTocOpen((v) => !v)}
            >
              目录
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            导入 TXT/PDF
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.pdf"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />

          <button
            type="button"
            className={`icon-btn ${studioOpen ? 'active' : ''}`}
            onClick={() => setStudioOpen((v) => !v)}
          >
            场景与物理
          </button>

          {!shelfMode && (
            <button
              type="button"
              className={`icon-btn ${isClosed ? 'active' : ''}`}
              onClick={toggleBookClosed}
            >
              {isClosed ? '打开书' : '合上书'}
            </button>
          )}

          <button
            type="button"
            className={`icon-btn ${muted ? 'active' : ''}`}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
            }}
          >
            {muted ? '静音中' : '音效'}
          </button>
        </div>
      </header>

      {/* 场景、装帧、风速与光源调节面板 */}
      {studioOpen && (
        <aside className="studio-panel">
          <div>
            <div className="studio-section-title">阅读场景</div>
            <div className="chip-row">
              {SCENE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`icon-btn ${sceneType === opt.id ? 'active' : ''}`}
                  onClick={() => {
                    setSceneType(opt.id);
                    if (opt.id === 'grass' && windStrength === 0) {
                      setWindStrength(0.35);
                    }
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="studio-section-title">书籍装帧封装</div>
            <div className="chip-row">
              {BINDING_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`icon-btn ${activeCoverStyle === opt.id ? 'active' : ''}`}
                  onClick={() => setCoverStyleOverride(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="slider-row">
            <span>风速微颤：{Math.round(windStrength * 100)}%</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={windStrength}
              onChange={(e) => setWindStrength(parseFloat(e.target.value))}
            />
          </div>

          <div className="slider-row">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>光源方位：{lightAngle}°</span>
              <button
                type="button"
                className={`icon-btn ${autoLight ? 'active' : ''}`}
                onClick={() => setAutoLight((v) => !v)}
              >
                {autoLight ? '自动巡游中' : '自动巡游'}
              </button>
            </div>
            <input
              type="range"
              min="0"
              max="360"
              step="5"
              value={lightAngle}
              onChange={(e) => setLightAngle(parseInt(e.target.value, 10))}
            />
          </div>
        </aside>
      )}

      {tocOpen && !shelfMode && (
        <aside className="toc-drawer">
          <div className="toc-header">
            <span>章节目录 ({bookData.chapters.length})</span>
            <button type="button" className="icon-btn" onClick={() => setTocOpen(false)}>
              关闭
            </button>
          </div>
          <div className="toc-list">
            {bookData.chapters.map((ch, idx) => (
              <button
                key={`${ch.page}-${idx}`}
                type="button"
                className="toc-item"
                onClick={() => {
                  const targetLeaf = Math.max(0, Math.floor((ch.page - 1) / 2));
                  setCurrentLeaf(targetLeaf);
                  setIsClosed(false);
                  setTocOpen(false);
                  soundEngine.playPageFlip();
                }}
              >
                <span>{ch.title}</span>
                <span className="toc-p">P.{ch.page}</span>
              </button>
            ))}
          </div>
        </aside>
      )}

      <div className="canvas-stage">
        <Canvas
          frameloop="demand"
          shadows
          dpr={[1, 2]}
          gl={{
            antialias: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.06
          }}
          camera={{ position: [0, 0.95, 3.45], fov: 40, near: 0.1, far: 50 }}
        >
          <EnvironmentScene
            sceneType={sceneType}
            lightAngle={lightAngle}
            autoLight={autoLight}
          />

          <OrbitControls
            ref={controlsRef}
            makeDefault
            enableDamping
            dampingFactor={0.08}
            enableZoom={shelfMode || isClosed}
            minDistance={1.5}
            maxDistance={8.5}
            maxPolarAngle={Math.PI * 0.48}
          />

          {shelfMode ? (
            <Bookshelf
              library={library}
              activeBookId={bookData.id}
              onSelectBook={handleSelectFromShelf}
            />
          ) : (
            <Book
              bookData={bookData}
              coverStyle={activeCoverStyle}
              windStrength={windStrength}
              currentLeaf={currentLeaf}
              setCurrentLeaf={setCurrentLeaf}
              isClosed={isClosed}
              setIsClosed={setIsClosed}
              isRiffling={isRiffling}
              getTextureForPage={getTextureForPage}
              onForeEdgeHover={handleForeEdgeHover}
              onForeEdgeLeave={() => setForeEdgeTip(null)}
              riffleSignalRef={riffleSignalRef}
              controlsRef={controlsRef}
              resetCamSignal={resetCamSignal}
            />
          )}
        </Canvas>
      </div>

      {!isClosed && !shelfMode && (
        <div
          className={`thumb-riffle-zone ${thumbActive ? 'active' : ''}`}
          onPointerDown={handleThumbPointerDown}
          onPointerMove={handleThumbPointerMove}
          onPointerUp={handleThumbPointerUp}
          onPointerCancel={handleThumbPointerUp}
        >
          <span>搓书口快翻</span>
        </div>
      )}

      {isClosed && !shelfMode && foreEdgeTip && (
        <div
          className="fore-edge-tooltip"
          style={{ left: `${foreEdgeTip.x}px`, top: `${foreEdgeTip.y}px` }}
        >
          <div className="tip-page">第 {foreEdgeTip.page} 页</div>
          <div className="tip-chapter">{foreEdgeTip.chapter}</div>
          <div className="tip-action">点击或松手从此处掰开</div>
        </div>
      )}

      <footer className="bottom-bar">
        {!shelfMode && (
          <button
            type="button"
            className="icon-btn"
            disabled={isClosed || currentLeaf <= 0}
            onClick={() => stepPages(-1, false)}
          >
            上一页
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={() => setResetCamSignal((s) => s + 1)}
        >
          重置视角
        </button>
        <span className="hint-text hint-desktop">
          {shelfMode
            ? '点击书架上的任意藏书取出阅读 · 拖拽旋转书架'
            : isClosed
              ? '拖拽旋转观察 · 悬停/点击书口缝隙掰开 · 空格开书'
              : '拖拽书页翻页 · 拖空白处/右键旋转镜头 · 滚轮搓书口'}
        </span>
        {!shelfMode && (
          <button
            type="button"
            className="icon-btn"
            disabled={isClosed || currentLeaf >= totalLeaves}
            onClick={() => stepPages(1, false)}
          >
            下一页
          </button>
        )}
      </footer>

      {loadingMsg && <div className="loading-banner">{loadingMsg}</div>}
    </div>
  );
}
