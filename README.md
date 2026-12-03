# LeapPulse 2.0 · 零脉

**LeapPulse 2.0 — Premium Automotive Digital Cockpit（高品质汽车数字座舱）：** 全面重构为 **React 19 + TypeScript + Tailwind CSS v4 + Apache ECharts 5 + Leaflet + PWA** 现代前后端分离架构，采用 **Ceramic Light-First（陶瓷浅色优先）** 统一设计系统、FastAPI `/api/v2/*` JSON 契约与 SSE 实时推送，全面支持中国大陆 (`CN`) 与国际版 (`INTL`) 多车型纯电（BEV）/ 增程（REEV）车辆。
历史版本详见 [v1.0.0 发布说明](docs/releases/v1.0.0.md)。

[![Release](https://img.shields.io/github/v/release/nnkk000023/LeapPulse?label=version)](https://github.com/nnkk000023/LeapPulse/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Python](https://img.shields.io/badge/python-3.12+-blue?logo=python&logoColor=white)
![ECharts](https://img.shields.io/badge/Apache%20ECharts-5-AA344D)

**面向零跑汽车（C11 / C10 / C16 / C01 / B10 / B05 / T03，纯电 & 增程）的私有化自部署车联网数字座舱**（类似 *TeslaMate*）。支持 **Docker 多阶段构建一键部署** 与 **PWA 手机主屏幕安装**，数据完全保存在本地 SQLite 数据库中。

> 🌐 [English Overview below.](#leappulse-20--english)

---

## 核心功能（6 大域数字座舱）

### 1. 座舱总览（Cockpit）
- **Ceramic Light-First 设计系统**：克制的 1px 细线分隔与 `tabular-nums` 等宽数字排版，支持 **浅色 / 深色 / 跟随系统** 一键无闪切换；桌面端可折叠侧栏 + 移动端原生五宫格底部 Tab 栏。
- **实时与离线双保障**：通过 SSE（`PRAGMA data_version` 增量感知 + `BroadcastChannel` 多标签同步）实时更新；内置 IndexedDB 离线快照，断网时仍可查看最近一次座舱状态。
- **增程双能源视图（REEV）与多图源**：同时展示电池 SoC、纯电续航、油箱余量与综合续航；国服自动采用高德底图 + WGS-84→GCJ-02 纠偏，国际版支持 CartoDB Positron / Dark Matter / OSM 切换。

### 2. 智控中心（Control）
- **防回弹实时控车**：内置 35 秒指令 Pending 叠加态与冷却期提示，按车型 `capability_profile` 与行驶安全锁精准门控（解/闭锁、尾门、四门车窗、天幕遮阳帘、空调温度/风量/模式、座椅加热通风 4 档、方向盘/后视镜加热）。
- **一键备车 / 预约计划 / 车机导航**：支持一键备车组合、上电 READY 自动触发、预约充电与空调计划、以及搜索地点/附近充电桩并直发车机导航。

### 3. 行程足迹（Journeys）
- **Master-Detail 行程详情与图-表联动**：支持范围选择日历（Shift 点击 / 移动端范围模式）与多条件检索；在行程详情中悬停 ECharts 多轨遥测曲线（车速/功率/SoC/海拔/温度）时，地图实时同步移动光标。
- **完整行程工具链**：支持行程合并/拆分、EC 云端能耗校准与还原、海拔重算、起终点地址解析、相似通勤对比与 GPX 轨迹导出。
- **足迹地图与事件时间轴**：全局轨迹、充电站与常去地点图层切换，以及按事件组筛选的时间线。

### 4. 补能与增程（Energy）
- **充电记录与功率曲线**：AC/DC 分布统计、日历与检索、功率/SoC/电芯温度/家充桩叠加曲线、手动补录与 CSV 批量导入。
- **增程加油台账（REEV）**：自动识别疑似加油事件（支持一键确认/忽略）与手动加油记录。
- **可视化 24h 峰谷电价与家充桩（Wallbox）**：24 小时分时电价（TOU）色彩时间条与常充地点地理围栏管理；支持联动 Home Assistant 家充桩实时功率与最大电流调节。

### 5. 车况洞察（Vehicle & Insights）
- **胎压诊断与系统体检**：四轮胎压 30/90 天历史趋势、V2L 外放电统计、休眠遗漏充电扫描、脱敏运行日志查看与一键下载脱敏诊断包。
- **电池健康与月度统计**：估算 SoH 与可用容量趋势、静置掉电监控、能耗-温度散点图、月度对比报告与定期保养/季节轮胎台账。

### 6. 5 分类设置中心（Settings）
- **统一配置管理**：偏好与数据（简体中文 / English 双语切换、货币、单位制、时区、保留策略与 SQLite 备份下载）、车辆与电池容量、第三方集成（Home Assistant MQTT / Wallbox / ABRP）、安全与密码（Web 访问密码与 6 位车控 PIN）、账号与系统。

---

## 系统架构与轮询原理

```
零跑云端 (CN / INTL) ──► Poller (状态机与行程/充电切分) ──► 本地 SQLite (/data) ──► FastAPI (/api/v2 + SSE) ──► React 19 + PWA
```

- **被动轮询，不唤醒、不亏电**：默认驻车每 30 秒、行驶中每 10 秒轮询一次，车辆休眠时不主动唤醒、不消耗 12V 小电瓶电量。
- **平滑升级与数据安全**：兼容 1.0 SQLite 历史数据库零丢失挂载，容器启动时自动通过在线备份生成一次性 `<DB_PATH>.pre-v2.bak` 安全快照；Home Assistant Ingress 环境下自动禁用 Service Worker，独立 Docker/Web 部署下完整支持 PWA 安装与离线缓存。

---

## 部署前重要须知

1. **建议使用「亲友共享」副账号**：避免主手机 App 与自部署实例并发互踢。
2. **避免短时间频繁请求短信验证码**：国服接口触发风控（错误码 `1023`）后会冷却约 15 分钟。
3. **切勿泄露 `data/` 目录**：内含 SQLite 数据库与加密密钥 `secret.key`，`.gitignore` 已默认排除。

---

## 快速部署

### 方式一：Docker Compose（推荐，多阶段自动构建前端 + 后端）

```bash
git clone https://github.com/nnkk000023/LeapPulse.git
cd LeapPulse
docker compose up -d --build
```

启动后在浏览器访问 `http://你的服务器IP:4000`，按 3 步初始化向导完成配置即可。

### 方式二：本地开发与运行

```bash
# 1. 构建前端静态资源（产物输出至 web/static_v2/）
cd frontend
npm install
npm run build
cd ..

# 2. 启动 Python 后端
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux / macOS: source .venv/bin/activate
pip install -r poller/requirements.txt -r web/requirements.txt
python scripts/run_local_cn.py
```

---

## 开源致谢与协议（Acknowledgments & License）

本项目严格遵循 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 开源协议发布，修改说明与版权声明详见 [NOTICE](NOTICE)。

| 项目 | 协议 | 致谢说明 |
|---|---|---|
| [ProtossBlaster/leapmotor-mate](https://github.com/ProtossBlaster/leapmotor-mate) | `AGPL-3.0` | 提供核心车联网轮询状态机、SQLite 数据模型、能耗/电池健康算法与基础远程控车引擎。 |
| [MiRaToo/ha-leapmotor-cn](https://github.com/MiRaToo/ha-leapmotor-cn) | `AGPL-3.0` | 提供中国大陆区零跑云端协议、HKDF/AES-GCM/ECDSA-P256 加解密与短信认证流程参考。 |
| [MiRaToo/LeapMore](https://github.com/MiRaToo/LeapMore) | `MIT` | 提供国服零跑车型电池包规格参数与本土化交互参考。 |

---

# LeapPulse 2.0 — English

**LeapPulse 2.0** is a full architectural and UI/UX upgrade to a **Premium Automotive Digital Cockpit** built with **React 19, TypeScript, Tailwind CSS v4, Apache ECharts 5, Leaflet, and PWA** on top of **FastAPI (`/api/v2/*` + SSE)** and **SQLite WAL** (historical release notes: [v1.0.0](docs/releases/v1.0.0.md#english)).

- **6 Core Domains**: **Cockpit** (Ceramic Light-First + Dark mode, REEV dual-energy bar, live SSE + IndexedDB offline snapshot), **Control** (anti-snapback remote controls, climate, seats, prepare-car, schedules, navigation), **Journeys** (range calendar, interactive chart-to-map cursor sync, footprint map, events timeline), **Energy** (charging power curves, CSV import, REEV fuel ledger, 24h visual TOU tariffs & Wallbox), **Vehicle & Insights** (tyre 30/90d trends, SoH/vampire drain, stats & monthly report, maintenance logbook), and **5-Category Settings**.
- **CN & INTL / Multi-Model**: Supports Mainland China (`CN`, SMS + Amap GCJ-02) and International (`INTL`, CartoDB/OSM) across C11, C10, C16, C01, B10, B05, and T03 (BEV & REEV) with `zh-CN` and `en` UI.
- **PWA & HA Ingress Safe**: Installable standalone PWA with automatic Service Worker deactivation when framed behind Home Assistant Ingress, plus automatic one-time `<DB_PATH>.pre-v2.bak` database backup on startup.

### Quick Start (Docker)

```bash
git clone https://github.com/nnkk000023/LeapPulse.git
cd LeapPulse
docker compose up -d --build
```

Open `http://localhost:4000` and complete the 3-step setup wizard (or enable Demo Mode in the wizard to explore with sample data).
