# 3D 拟真物理书阅读器 (`book-flip-3d-reader`)

基于 [shiarauzo/book-flip](https://github.com/shiarauzo/book-flip) 的 `MeshStandardMaterial.onBeforeCompile` 顶点弯曲着色器与 `frameloop="demand"` 按需渲染架构扩展，支持纯本地运行（无外部 CDN 依赖）。

## 核心特性

1. **单页仿真弯曲翻页（Page Curl）**：鼠标拖拽或手指滑动书页边缘，实时驱动 GLSL 顶点弯曲、背面文字微透印与 PBR 光影；松手时结合翻页进度与瞬时速度（Flick Velocity）判断落页或弹回。
2. **滚轮与拇指“搓书口”快翻（Riffling）**：桌面端鼠标滚轮、移动端右侧专属“拇指搓书口热区”上下滑动；低速单页翻动，高速连续滑动触发 3～5 张弯曲纸页在空中呈扇形交错连翻。
3. **合书 + 书口厚度处“掰开”定位（Fore-edge Pinch-Open）**：支持顶部“合上书”按钮、键盘 `Space` 快捷键以及移动端双指捏合手势；合书后可在书口厚度层悬停或滑动，高亮金色缝隙并弹出避让手指的页码/章节浮窗，点击或松手直接从缝隙处掰开。
4. **本地 TXT / PDF 解析与缓存**：内置 `pdfjs-dist` 本地 Worker 与中文排版分页器，搭配 LRU 纹理缓存池（自动回收远端页 `CanvasTexture`）。
5. **原生 Web Audio 声学反馈**：实时白噪声滤波合成翻页摩擦声、搓页刷页声与合书/掰开撞击声（支持一键静音）。
6. **全端响应式适配**：桌面端与手机横竖屏自动调整相机视距与俯仰角，适配刘海屏 `safe-area-inset` 并禁用下拉刷新冲突（`touch-action: none`）。

## 本地启动

```bash
npm install
npm run dev
```

启动后访问终端输出的地址（默认 `http://localhost:5173`，已开启 `host: true` 方便手机同一局域网扫码测试）。

## 推送到你的 GitHub 仓库

```bash
git init
git add .
git commit -m "feat: 3D physical book reader with page curl, riffling, and fore-edge pinch-open"
git branch -M main
git remote add origin https://github.com/puremapping/book-flip-3d-reader.git
git push -u origin main
```
