# shots 录制脚本

录 `shots/` 里的截图和动图。无头 Chrome 跑页面，CDP screencast 抓帧，ffmpeg 合成 mp4 再转 GIF。

静态截图 8 张是早先手工拍的，这套脚本管的是 5 张动图。

## 装依赖

```bash
cd tools/shots && npm install
```

还需要 `ffmpeg`、`python3`（带 `numpy` 和 `Pillow`）、以及 Google Chrome。Chrome 路径不对就设 `CHROME=/path/to/Chrome`。

## 录

```bash
./run.sh              # 起 Chrome 和页面服务，然后退出
./run.sh tour         # 录一个场景
./run.sh all          # 录全部 5 个，然后重新合成 GIF
./run.sh encode       # 只重新合成 GIF
```

场景名：`tour` `knob-skills` `knob-scroll` `blink` `eco`。

`run.sh all` 会把 GIF 直接写回 `shots/`。中间产物（抓帧、mp4）在 `work/`，已 gitignore。

端口或页面地址要改就设 `DK_PORT` / `DK_URL`。

## 目录

| 文件 | 作用 |
| --- | --- |
| `run.sh` | 起环境、按名字跑场景 |
| `cdp.js` | 极简 CDP 客户端（WebSocket 直连，只管用到的几个域） |
| `rec.js` | 抓帧与编码库：screencast、mp4、GIF，以及 3D 交互的几个探针 |
| `scene-*.js` | 五个场景，一个文件一个 |
| `cardbox.py` | 从实拍帧里量深色卡片的位置，用来校正裁剪 |
| `re-encode.js` | 按实测裁剪重新合成全部 GIF |

## 两个坑

**CDP 的输入事件在 screencast 期间不生效。** `Input.dispatchMouseEvent` 点了没反应，所以 DOM 按钮一律走程序化 `.click()`，3D 部件走页内合成 `PointerEvent`（见 `rec.js` 的 `stagePointer`）。

**页面报的坐标和抓到的像素对不上。** 场景开头那次 `window.scrollBy` 会进到画面里，但不进 `getBoundingClientRect()`，偏移量还跟场景有关（键盘那三个是 110px，眨眼那次是 160px）。所以裁剪不能直接用页面报的矩形，得用 `cardbox.py` 从实拍帧里量卡片边缘反推偏移。`re-encode.js` 就是干这个的，直接照着它跑。

另外三个跟页面本身有关的注意点：

- `file://` 打不开，画布会被本地图片污染，three.js 上传纹理时抛 `SecurityError`，所以 `run.sh` 一定起 HTTP 服务
- 键盘场景靠 `applyCam()` 的 fit 钳制会抵消滚轮缩放，想推近得patch `Object3D.prototype.lookAt` 做 dolly（见 `rec.js` 的 `INSTRUMENT`）
- 星图的渲染循环每帧都调 `intersectObjects`，会覆盖共用的拾取对象，所以键盘那套相机和物体单独存一份（`window.__kbCam` / `__kbObjs`）
