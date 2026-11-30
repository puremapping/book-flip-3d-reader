import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import Book from './components/Book.jsx';
import {
  createSampleBook,
  PageTexturePool,
  parseLocalFile
} from './utils/bookParser.js';
import { soundEngine } from './utils/soundEngine.js';

export default function App() {
  const [bookData, setBookData] = useState(() => createSampleBook());
  const [currentLeaf, setCurrentLeaf] = useState(0);
  const [isClosed, setIsClosed] = useState(false);
  const [isRiffling, setIsRiffling] = useState(false);
  const [muted, setMuted] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [foreEdgeTip, setForeEdgeTip] = useState(null);
  const [thumbActive, setThumbActive] = useState(false);
  const [, setRenderTick] = useState(0);

  const fileInputRef = useRef(null);
  const riffleTimerRef = useRef(null);
  const wheelAccumRef = useRef(0);
  const riffleSignalRef = useRef({ active: false });
  const pinchStartDistRef = useRef(null);
  const thumbTouchRef = useRef({ active: false, lastY: 0, accum: 0 });

  const totalLeaves = Math.max(1, Math.ceil(bookData.totalPages / 2));

  // 动态页码纹理缓存池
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

  // 触发搓书口模式（支持 3~5 页交错扇形连翻）
  const stepPages = useCallback(
    (deltaLeaves, fastRiffle = false) => {
      if (isClosed) return;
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
    [isClosed, totalLeaves]
  );

  const toggleBookClosed = useCallback(() => {
    setIsClosed((prev) => {
      const next = !prev;
      soundEngine.playBookThud(!next);
      setForeEdgeTip(null);
      return next;
    });
  }, []);

  // 键盘快捷键：空格合书/开书，方向键翻页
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

  // 桌面端鼠标滚轮搓书口快翻
  const handleWheel = useCallback(
    (e) => {
      if (isClosed) return;
      const absDelta = Math.abs(e.deltaY);
      wheelAccumRef.current += e.deltaY;

      if (absDelta >= 55) {
        // 高速连续滚动：进入搓页模式
        const dir = e.deltaY > 0 ? 1 : -1;
        stepPages(dir, true);
        wheelAccumRef.current = 0;
      } else if (Math.abs(wheelAccumRef.current) >= 48) {
        // 低速滚动：触发单页翻动
        const dir = wheelAccumRef.current > 0 ? 1 : -1;
        stepPages(dir, false);
        wheelAccumRef.current = 0;
      }
    },
    [isClosed, stepPages]
  );

  // 移动端双指捏合合书手势
  const handleShellTouchStart = useCallback((e) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
    }
  }, []);

  const handleShellTouchMove = useCallback(
    (e) => {
      if (e.touches.length === 2 && pinchStartDistRef.current !== null) {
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
    [isClosed]
  );

  const handleShellTouchEnd = useCallback(() => {
    pinchStartDistRef.current = null;
  }, []);

  // 移动端右侧“拇指搓书口热区”滑动处理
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
    if (!thumbTouchRef.current.active || isClosed) return;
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

  // 导入本地 TXT / PDF 文件
  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoadingMsg(`正在解析《${file.name}》...`);
    try {
      const nextBook = await parseLocalFile(file);
      bookData.destroy?.();
      setBookData(nextBook);
      setCurrentLeaf(0);
      setIsClosed(false);
      setTocOpen(false);
    } catch (err) {
      alert(err?.message || '文件解析失败，请确认文件格式');
    } finally {
      setLoadingMsg('');
      e.target.value = '';
    }
  };

  // 书口厚度浮窗：自适应避让手指遮挡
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

  const displayPage = Math.min(bookData.totalPages, currentLeaf * 2 + 1);

  return (
    <div
      className="reader-shell"
      onWheel={handleWheel}
      onTouchStart={handleShellTouchStart}
      onTouchMove={handleShellTouchMove}
      onTouchEnd={handleShellTouchEnd}
    >
      {/* 顶部工具栏 */}
      <header className="top-bar">
        <div className="brand-pill">
          <span className="book-title-text" title={bookData.title}>
            {bookData.title}
          </span>
          <span className="page-badge">
            {displayPage} / {bookData.totalPages}
          </span>
        </div>

        <div className="tool-group">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setTocOpen((v) => !v)}
          >
            目录
          </button>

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
            className={`icon-btn ${isClosed ? 'active' : ''}`}
            onClick={toggleBookClosed}
          >
            {isClosed ? '打开书' : '合上书'}
          </button>

          <button
            type="button"
            className={`icon-btn ${muted ? 'active' : ''}`}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
            }}
            aria-label="切换静音"
          >
            {muted ? '静音中' : '音效'}
          </button>
        </div>
      </header>

      {/* 目录抽屉 */}
      {tocOpen && (
        <aside className="toc-drawer">
          <div className="toc-header">
            <span>章节目录 ({bookData.chapters.length})</span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setTocOpen(false)}
            >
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

      {/* 3D WebGL 舞台 */}
      <div className="canvas-stage">
        <Canvas
          frameloop="demand"
          shadows
          dpr={[1, 2]}
          camera={{ position: [0, 1.05, 3.55], fov: 42, near: 0.1, far: 40 }}
        >
          <color attach="background" args={['#171412']} />
          <ambientLight intensity={0.78} color="#fff7eb" />
          <directionalLight
            position={[3.5, 5.5, 4.5]}
            intensity={1.55}
            color="#fff3e0"
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
          />
          <pointLight position={[-3.2, 2.5, 2.5]} intensity={0.45} color="#ffd9a0" />

          <Book
            bookData={bookData}
            currentLeaf={currentLeaf}
            setCurrentLeaf={setCurrentLeaf}
            isClosed={isClosed}
            setIsClosed={setIsClosed}
            isRiffling={isRiffling}
            getTextureForPage={getTextureForPage}
            onForeEdgeHover={handleForeEdgeHover}
            onForeEdgeLeave={() => setForeEdgeTip(null)}
            riffleSignalRef={riffleSignalRef}
          />
        </Canvas>
      </div>

      {/* 右侧专属拇指“搓书口”热区 */}
      {!isClosed && (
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

      {/* 合书状态书口厚度“掰开”自适应浮窗 */}
      {isClosed && foreEdgeTip && (
        <div
          className="fore-edge-tooltip"
          style={{ left: `${foreEdgeTip.x}px`, top: `${foreEdgeTip.y}px` }}
        >
          <div className="tip-page">第 {foreEdgeTip.page} 页</div>
          <div className="tip-chapter">{foreEdgeTip.chapter}</div>
          <div className="tip-action">点击或松手从此处掰开</div>
        </div>
      )}

      {/* 底部快捷控制栏 */}
      <footer className="bottom-bar">
        <button
          type="button"
          className="icon-btn"
          disabled={isClosed || currentLeaf <= 0}
          onClick={() => stepPages(-1, false)}
        >
          上一页
        </button>
        <span className="hint-text hint-desktop">
          {isClosed
            ? '悬停/点击右侧书口厚度从缝隙掰开 · 空格开书'
            : '拖拽边缘翻页 · 滚轮搓书口 · 空格合书'}
        </span>
        <button
          type="button"
          className="icon-btn"
          disabled={isClosed || currentLeaf >= totalLeaves}
          onClick={() => stepPages(1, false)}
        >
          下一页
        </button>
      </footer>

      {loadingMsg && <div className="loading-banner">{loadingMsg}</div>}

      {/* 无障碍实时页码播报 */}
      <div
        aria-live="polite"
        style={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(0,0,0,0)'
        }}
      >
        当前第 {displayPage} 页，共 {bookData.totalPages} 页
      </div>
    </div>
  );
}
