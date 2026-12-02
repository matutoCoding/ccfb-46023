# 金纹工坊 · 皮具烫金压纹预览系统

浏览器内的皮具定制烫金 / 压纹预览与工艺单系统。TypeScript + Vite + WebGL2，
皮革与金箔 PBR 材质全部为自研 GLSL shader，订单 / 皮料 / 设计稿持久化在 IndexedDB。

## 运行

```bash
npm install
npm run dev        # 开发服务器（默认 127.0.0.1:5180）
npm run build      # tsc 类型检查 + vite 生产构建（输出 dist/）
npm run preview    # 预览生产构建（127.0.0.1:4173）
npm run typecheck  # 仅类型检查
node scripts/smoke.mjs http://127.0.0.1:4173   # 无头 Chrome CDP 冒烟测试 + 截图
```

需要支持 WebGL2 的现代浏览器（Chrome / Edge / Firefox）。

## 六个页面

| 路由 | 页面 | 能力 |
|---|---|---|
| `#/orders` | 订单 | 录入客户 / 款式 / 交期 / 数量 / 状态；新建订单自动生成初始设计稿；编辑、删除、统计；一键跳转设计 / 预览 / 工艺单 |
| `#/leathers` | 皮料库 | 5 种内置皮料（植鞣 ×3、铬鞣 ×2），录入纹理强度、纹路尺度、颜色、光泽、厚度、鞣法；粒面 swatch 由确定性噪声程序化渲染；支持自定义皮料增删改 |
| `#/patterns` | 版型 | 3 个款式（两折短夹 W-01 / 长款拉链钱包 W-02 / 通勤托特包 B-01）的裁片展开图 SVG：外轮廓、缝线（针距/边距）、折痕、卡位袋口线、mm 尺寸标注、顺纹箭头、裁片清单与工艺备注；可下载矢量 SVG |
| `#/design` | 烫金压纹设计 | mm 坐标画布；5 种字体（衬线/宋体/黑体/花体/等宽）+ 7 种图形；拖动 / 旋转（Shift 吸附 15°）/ 四角等比缩放；金箔 / 银箔 / 镭射箔 / 仅盲压；元素级与文档级压纹深度；图层、复制、删除、撤销重做（Ctrl+Z/Y）、Delete 删除；实时生成高度图 → Sobel 法线图 + 箔材 R/G/B 通道图缩略预览；防抖自动保存 IndexedDB；导出 1:1 SVG 与 300dpi PNG |
| `#/preview` | 实物预览 | WebGL2 自研 PBR：Cook-Torrance GGX + 程序化摄影棚环境反射；皮革 fbm 粒面法线（沿皮面 mm 坐标连续，折弯 / 提手 / 放样处纹理跟随）；压纹法线叠加 + 高度图边缘压痕阴影 / 凹处 AO；金/银金属箔与镭射箔视角菲涅耳干涉变色；轨道相机（拖拽 / 滚轮）、相机自动环绕、灯光方位角/仰角滑块与灯光自动旋转；导出 PNG 截图 |
| `#/sheet` | 工艺单 | 订单信息、版型用料表、烫金压纹设计清单与字模尺寸、工艺参数（烫金/压纹温度窗口、压力 MPa 与 kgf/cm²、保压时间、字模材料规格）、操作注意事项、签署栏；内嵌 1:1 打印稿与 100mm 校准尺；`window.print()` 打印 / 另存 PDF；单独打印 1:1 定位稿窗口；下载 SVG / 校准尺 |

## 1:1 打印尺寸保证

- 设计坐标系、SVG `viewBox` 数值与物理 mm 一一对应：`width="100mm" viewBox="0 0 100 86"` ⇒ 1 用户单位 = 1mm。
- 所有元素坐标、字高、图形尺寸直接来自设计稿 mm 模型，与 3D 设计面 UV 范围（`faceWidth × faceHeight`）严格一致。
- 文字使用 `textLength` + `lengthAdjust="spacingAndGlyphs"` 锁定成品字宽，规避打印端字体替换误差。
- 工艺单附 100mm 校准尺（SVG 同为 mm），打印选「实际大小 / 100%」后用直尺核对，读数偏差应 < 0.5mm。
- 大包（B-01 设计区 300×240mm）可下载 SVG 交打印店 / 绘图仪输出，或用「打印 1:1 定位稿」自定义纸张。

## 数据

IndexedDB 数据库 `leather-foil-studio`：
- `orders`（keyPath `id`）：订单 + 内嵌 `DesignDoc`（元素、深度、更新时间）
- `leathers`（keyPath `id`）：皮料参数
- `kv`：播种标记等

首次启动写入 5 皮料 + 5 张测试订单（覆盖金/银/镭射/盲压与三个款式）。
当前工单 id 存 `localStorage`（`gfs-active-order`），侧边栏可切换。

## 目录结构

```
src/
  types.ts                 领域模型 + 字体/箔材/状态元数据
  db.ts                    IndexedDB 封装与种子播种
  state.ts                 全局状态（订单/皮料/当前工单 + 事件）
  main.ts                  入口、hash 路由、外壳
  styles.css               设计系统 + 打印样式
  data/
    styles.ts              3 款式 + 裁片/缝线/折痕（mm）
    patternSvg.ts          版型展开图 SVG 生成
    seed.ts                5 皮料 + 5 订单种子
  design/
    raster.ts              矢量元素 → 2D 预览 / 高度图 / 法线图 / 箔通道
    noise2d.ts             确定性噪声 + 皮料 swatch
    printSvg.ts            1:1 打印稿 / 校准尺 SVG / PNG 导出
    process.ts             温度/压力/时间/字模参数推算
  webgl/
    glmath.ts              mat4/vec3 + sRGB→linear
    shaders.ts             皮革+箔 PBR / unlit 阴影 shader
    env.ts                 程序化棚拍环境贴图 + 接触阴影
    geometry.ts            折页钱包/长夹/托特几何、缝线、管、放样
    renderer.ts            WebGL2 渲染器、轨道相机、灯光 rig、截图
  ui/dom.ts                h() DOM helper、Toast、Modal、确认框
  pages/                   orders / leathers / patterns / design / preview / sheet
scripts/smoke.mjs          CDP 无头浏览器冒烟与截图
```

## 工艺参数模型（建议窗口，首件试压微调）

温度按鞣法 / 厚度 / 箔种调整（植鞣厚皮 ~118°C 起步，铬鞣纳帕薄皮降低，镭射箔再降 ~6°C）；
压力 `0.42 + 深度×0.28 + (厚度-1.2)×0.05` MPa；保压 `0.7 + 深度×0.9` s；
压纹深度 0~1.2mm，深压纹字模建议 0.2~0.4mm 倒角防切皮。
