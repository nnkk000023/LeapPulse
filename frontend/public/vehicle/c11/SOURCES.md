# C11 2.5D 车图素材来源 / Asset provenance

这些素材**不是**真 3D 模型，也**不是**从零跑官方 App 逆向提取的。

- 来源仓库（用户 Alan 自己的仓库）：`nnkk000023/lingpaozhikong-ios`（零跑智控 iOS）
  https://github.com/nnkk000023/lingpaozhikong-ios
- 来源路径：`LingpaoApp/Resources/Assets/car/c11/`（核查时 HEAD `b1c5328`）
- 来源仓库许可证：MIT（见该仓库 LICENSE）。素材本身的原始权利归其
  原权利方所有；本目录仅随 LeapPulse Demo 使用，正式分发前需再次确认授权。
- 决定（Alan，2026-12-03 晚）：主页车辆展示就用这套 2.5D 分层图、按 2D
  展示方式做，不再追求真 3D GLB，不逆向官方 App。

## 本目录文件与对齐关系

主视角（3/4 侧前，2160×1600，互相对齐可叠层）：
- `hero_3q_transparent.webp` — 透明底主图（底层）
- `paint_mask.png` — 车漆遮罩（灰度，白=车漆区，用于车漆着色层）
- `panels/body.png` / `panels/hood.png` / `panels/bumper.png` — 车身面板遮罩（高光层）

俯视角（1200×2800，互相对齐可叠层）：
- `exterior.webp` — 俯视外观主图（底层）
- `paint_mask_top.png` — 俯视车漆遮罩（600×1400，同比例）
- `cabin_mask.png` — 座舱遮罩
- `fx/lights_glow_only.webp` — 灯光辉光层（雨/雷雨或灯开时叠加）
- `fx/wheel_heat.webp` — 轮毂热力层
- `fx/exterior_mirrors_folded.webp` — 后视镜折叠态整图（备用，本轮未接入）
- `wheels.json` — 俯视图四轮中心坐标（归一化，备用）
- `panels/panels.json` — 面板元数据（备用）
