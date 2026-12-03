# LeapPulse · 零脉

**v1.0.0:** 零脉首个公开版本正式发布！全面支持中国大陆零跑云控协议（短信验证码登录、HKDF/AES-GCM 加密与增程双能源遥测）、全新浅色优先 Bento 卡片式前端界面、Apache ECharts 5 高性能图表与 C11 增程版实车验证。
详见 [v1.0.0 发布说明](docs/releases/v1.0.0.md)。

[![Release](https://img.shields.io/github/v/release/nnkk000023/LeapPulse?label=version)](https://github.com/nnkk000023/LeapPulse/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
![Python](https://img.shields.io/badge/python-3.12+-blue?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![ECharts](https://img.shields.io/badge/Apache%20ECharts-5.6-AA344D)

**面向零跑汽车（中国大陆版 / 国际版）的私有化自部署车联网数字座舱**（类似 *TeslaMate*）。支持 **Docker 一键自部署** 或本地 Python 运行，数据完全保存在本地 SQLite 数据库中，兼顾全天候数据记录、能耗台账与远程控车。

> 🌐 [English Overview below.](#leappulse--english)

---

## 核心功能（5 大域数字座舱）

### 1. 座舱总览（Cockpit）
- **Light-First Bento 卡片系统**：默认清爽浅色卡片布局，支持左下角 **浅色 / 深色 / 跟随系统** 一键无闪切换，桌面端精简侧栏 + 移动端原生五宫格底部 Tab 栏。
- **增程双能源视图（REEV）**：同时展示动力电池 SoC、CLTC/WLTC 纯电续航、油箱剩余油量（% / L）、燃油续航及 **纯电 + 燃油综合续航**。
- **链路状态诊断**：右上角实时显示 `LeapPulse → 云端 → 车辆` 三段式健康状态与数据帧真实年龄（不把缓存旧帧伪装成实时数据）。
- **高德底图与实时定位**：国服车端上报的 GCJ-02 坐标自动转换为标准 WGS-84 入库，并在页面地图切换高德底图无偏移渲染。

### 2. 智控中心（Control）
- **远程车控**：解/闭锁、电动尾门、四门车窗（支持开度快捷调节）、天幕遮阳帘、一键寻车、哨兵模式、电池预加热。
- **智能空调**：制冷 / 制热 / 通风 / 前挡除霜模式切换，目标温度（`18°C–32°C`）与风量调节。
- **舒适配置**：主驾/副驾 **座椅加热与座椅通风 4 档触控胶囊（关 / I / II / III）**、方向盘加热、外后视镜加热（已修复国服共享车辆因缺少左右舵字段导致座椅按钮被隐藏的问题）。
- **一键备车 / 预约计划 / 车机导航**：集成一键备车、预约充电与空调计划、以及通过地理编码发送目的地直达车机导航。

### 3. 行程足迹（Journeys）
- **行程日历与合并**：按月/日浏览行程，自动计算里程、电耗/油耗、能量回收与花费；支持相邻短停行程合并与路线预览。
- **足迹地图与事件时间轴**：全局行程与常去地点地图、车门/充电/锁车/指令下发等车辆事件完整时间轴。
- **ECharts 5 多轨联动曲线**：车速、功率、SoC、海拔与电池温度分带同步缩放，鼠标悬停时轨迹地图同步移动车标。

### 4. 补能与增程（Energy）
- **充电记录与曲线**：自动识别家充 / 公桩 / AC / DC，绘制功率、SoC 爬升、电芯温度与剩余时间曲线；支持手动补录与账单核对。
- **增程油电同显与加油账本**：按行程与周期拆分纯电里程与增程器发电油耗，支持记录加油升数与油费并自动核算综合出行成本。
- **峰谷电价与家充桩（Wallbox）**：支持工作日/周末分时电价自动计费，可选联动 Home Assistant 家充桩实体对比桩端与电池端损耗。

### 5. 车况与洞察（Insights）
- **实时车况体检**：四轮胎压/胎温监测与 30/90 天历史波动趋势、四门两盖/车窗状态、车内外与电池温度传感器。
- **多维统计与月度报告**：温度-能耗散点与三次拟合曲线、月度每日里程/电耗/油耗柱状与面积图、月度对比报告。
- **电池健康（SoH）与静置掉电**：基于充入电量积分估算可用容量与 SoH 趋势，监控长期驻车静置掉电率（%/天）。
- **保养手册**：内置零跑 C11 等车型纯电/增程器双周期保养提醒与记录本。

### 开放集成与隐私安全
- **Home Assistant MQTT 自动发现**：将车辆发布为 HA 原生传感器、GPS 追踪器与控制实体。
- **本地加密与数据主权**：账号令牌、车控 PIN 码使用独立 `secret.key` 加密落盘；支持 CSV、GPX 轨迹及完整数据库 `.db.gz` 备份导入导出。
- **访问密码保护**：支持设置 Web 登录访问密码，防止局域网/公网未授权控车。

---

## 系统架构与轮询原理

```
零跑云端 (CN / INTL) ──► Poller (状态机与行程/充电切分) ──► 本地 SQLite (/data) ──► FastAPI + React 19 / PWA Web 座舱
```

> **LeapPulse 2.0 架构**：前端已全面升级为 React 19 + TypeScript + Tailwind CSS v4 + Apache ECharts 5 + Leaflet + PWA 离线应用，由 FastAPI `/api/v2/*` 与 SSE 实时流驱动；容器启动时会自动生成一次性 `<DB_PATH>.pre-v2.bak` 安全快照。

- **被动轮询，不唤醒、不亏电**：LeapPulse 默认驻车每 30 秒、行驶中每 10 秒从云端读取一次状态（可在设置中调整）。车辆休眠时云端仅返回最近一帧缓存，不会主动唤醒车辆或消耗 12V 小电瓶电量；如需立即拉取，可点击左上角/顶栏的 **「立即刷新」**。

---

## 部署前重要须知

1. **建议使用「亲友共享」副账号**：零跑云端对同一账号的并发会话有限制，主手机 App 与自部署程序同时登录同一账号会互相踢下线。建议单独注册一个零跑账号，在车主官方 App 中将车辆永久共享给该副账号（开启全部权限），再用副账号登录 LeapPulse。
2. **避免短时间频繁请求验证码**：国服接口触发风控（错误码 `1023`）后会冷却约 15 分钟，请勿短时间重复获取短信验证码。
3. **切勿泄露本地 `data/` 目录**：`data/` 目录存放您的 SQLite 数据库与加密密钥 `secret.key`，包含车辆 VIN、轨迹、令牌与 PIN 码，`.gitignore` 已默认排除。

---

## 快速部署

### 方式一：Docker Compose（推荐）

```bash
git clone https://github.com/nnkk000023/LeapPulse.git
cd LeapPulse
docker compose up -d --build
```

启动后在浏览器访问 `http://你的服务器IP:4000`，按初始化向导完成：
1. 选择 **简体中文** 与 **中国大陆 (`CN`)**；
2. 输入亲友共享手机号与短信验证码；
3. 核对车型与电池容量（例如 23/24 款 C11 增程版 43.74 kWh / 30.1 kWh）并填写 6 位车控 PIN 码；
4. 如需中文起终点地址解析与发送导航，可在 **设置 → 地址解析** 中填入高德开放平台「Web服务」Key。

> 详细图文与实车信号探测说明请参阅：[中国大陆自部署与实车验证指南](docs/CHINA-SELF-HOSTED-GUIDE.md)。

### 方式二：本地 Python 运行（Windows / Linux / macOS）

```bash
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux / macOS: source .venv/bin/activate
pip install -r poller/requirements.txt -r web/requirements.txt
python scripts/run_local_cn.py
```

---

## v1.0.0 已知问题与后续规划

当前 **v1.0.0** 为重构后的首个公开里程碑版本，仍存在以下已知局限与待完善项，欢迎车主反馈与 PR：
- **车型实车覆盖有限**：国服云端与界面目前主要在 **2023/2024 款零跑 C11 增程版** 上完成完整实车闭环验证；C10、C16、C01、B10、T03 等其他国服纯电/增程车型的部分细分信号（如座椅记忆、特殊舒适配置、OTA 状态等）仍需更多实车样本验证与补全。
- **部分次级页面深度优化中**：行程详情、足迹地图、壁挂桩等次级页面的 Bento 卡片细节排版与移动端触控体验仍在持续打磨中。
- **国服车辆缩略图占位**：部分国服车型暂未内置官方透明底俯视/侧视图渲染包，总览主卡在图片缺失时会优雅回退为矢量车型图标。
- **后续版本规划**：更多国产车型的信号适配、微信小程序轻量化伴侣端、更多国内三方充电桩账单导入支持。

---

## 开源致谢与协议（Acknowledgments & License）

本项目严格遵循 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 开源协议发布，修改说明与版权声明详见 [NOTICE](NOTICE)。

**衷心感谢以下开源项目为 LeapPulse · 零脉 奠定的坚实基础：**

| 项目 | 协议 | 致谢说明 |
|---|---|---|
| [ProtossBlaster/leapmotor-mate](https://github.com/ProtossBlaster/leapmotor-mate) | `AGPL-3.0` | 提供核心车联网轮询状态机、SQLite 数据模型、能耗/电池健康算法与基础远程控车引擎。 |
| [MiRaToo/ha-leapmotor-cn](https://github.com/MiRaToo/ha-leapmotor-cn) | `AGPL-3.0` | 提供中国大陆区零跑云端协议、HKDF/AES-GCM/ECDSA-P256 加解密与短信认证流程参考。 |
| [MiRaToo/LeapMore](https://github.com/MiRaToo/LeapMore) | `MIT` | 提供国服零跑车型电池包规格参数与本土化交互参考。 |

---

# LeapPulse — English

**v1.0.0:** Initial public release of **LeapPulse (零脉)** — featuring Mainland China Leapmotor cloud support (`REGION=CN`), a redesigned Light-First Bento UI, Apache ECharts 5 visualizations, local Lucide vector icons, and verified C11 REEV telemetry & seat comfort controls. See [v1.0.0 release notes](docs/releases/v1.0.0.md#english).

LeapPulse is a self-hosted connected-car telemetry recorder and remote cockpit for Leapmotor vehicles (supporting both Mainland China `REGION=CN` and International `REGION=INTL`), forked and evolved from [ProtossBlaster/leapmotor-mate](https://github.com/ProtossBlaster/leapmotor-mate) under **GNU AGPL-3.0**.

### Quick Start (Docker)

```bash
git clone https://github.com/nnkk000023/LeapPulse.git
cd LeapPulse
docker compose up -d --build
```

Open `http://localhost:4000` and follow the setup wizard. For demo mode with sample data (no car required), set `MATE_DEMO=1`.
