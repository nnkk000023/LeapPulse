# LeapPulse 零脉

**LeapPulse 零脉 — 零跑车主的用车数据账本：把每一次行程、每一度电、每一升油，记成一本看得懂的账。**

*LeapPulse — a clear, local-first data ledger for Leapmotor owners: every trip, every kWh and every litre, kept in one readable book.*

[![Release](https://img.shields.io/github/v/release/nnkk000023/LeapPulse?label=version)](https://github.com/nnkk000023/LeapPulse/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Python](https://img.shields.io/badge/python-3.12+-blue?logo=python&logoColor=white)
![ECharts](https://img.shields.io/badge/Apache%20ECharts-5-AA344D)

LeapPulse 是一款**自部署**的零跑车主数据产品。它的定位是**数据主导的用车回顾**：以车况账本为主、远程控车为辅，核心是按月、按行程、按阶段查询和回顾你的用车数据。软件运行在你自己的服务器或电脑上，车辆数据通过你本人的零跑账号读取，全部保存在本地 SQLite 数据库中，不经过任何第三方服务。

当前版本：**v3.0.0**，详见 [v3.0.0 发布说明](docs/releases/v3.0.0.md)。

支持车型：零跑 C11 / C10 / C16 / C01 / B10 / B05 / T03，纯电（BEV）与增程（REEV）；支持中国大陆区（`REGION=CN`，短信登录）与国际区账号。

---

## 核心功能：五区一本账

全站采用统一的「清晰账本」设计语言：中性浅灰底、白卡小圆角、等宽数字；**电 = 蓝、油 = 橙**，全站同义。

### 1. 总览（Overview）

- **天气舞台**：以车辆为主体的首屏舞台，按车辆所在地实时天气呈现晴 / 阴 / 雨 / 雷雨 / 雪动态背景；电量、油量与综合续航压在车图下方的信息条上。
- 舞台之下就是账本：**周期统计**（周 / 月 / 年 / 总计四档）与**最近行程**，打开即见最近用车全貌。

### 2. 行程账本（Trips）

- 周期统计置顶，与下方行程列表按四档联动切换。
- **行程卡片**按固定层级呈现：示意轨迹图（线条 + 起终点标记，写明起终点地址）→ 起终点与时间 → 里程（最大字号）/ 时长 / 均速 → 本趟花费（电费蓝、油费橙，标注「估算」口径）。
- 行程详情含车速 / 功率 / SoC 等多轨遥测曲线；支持行程合并 / 拆分、云端能耗校准、GPX 导出与相似通勤对比。

### 3. 补能账本（Energy）

- 充电与加油合在一本账里：每笔补能的时间、电量 / 油量、金额与单价一目了然，增程车主不用再对两本账。
- **充电详情**给出开始 / 结束时间、时长与**功率随时间变化的曲线**（实测峰值与标称上限分开标注）；加油详情记录油量、金额与油价。
- 分时电价（TOU）、家充桩（Wallbox）与常充地点管理；充电记录支持手动补录与 CSV 导入。

### 4. 车辆（Vehicle）

- 车辆状态账本：电量、油量、综合续航、总里程、车内温度与四轮胎压。
- 电池健康（SoH 估算与趋势）、胎压历史、保养台账（保养项目与到期提醒）与车辆统计。

### 5. 控车（Control）

- 账本之外的辅助能力：解 / 闭锁、车窗、天幕、空调、座椅加热通风等常用控制，按**安全 / 舒适 / 补能**分组，统一线性图标、无花哨装饰。
- 控车 PIN 为 **4 位或 6 位**数字；危险操作有统一确认弹窗；指令带待确认叠加态与冷却提示，行驶中按安全策略门控。

### 中国区适配

- `REGION=CN`：零跑中国区云端协议、短信验证码登录、HKDF / AES-GCM / ECDSA-P256 加解密。
- 坐标 WGS-84 → GCJ-02 转换与高德地址解析；增程（REEV）双能源数据完整支持（已在 C11 增程版实车验证）。

### Demo 模式

无需任何账号：设置 `MATE_DEMO=1` 启动即生成一台 2024 款 C11 增程的示例数据（上海通勤场景），可完整体验五区全部界面。

---

## 界面一览

| 区域 | 你看到什么 |
|---|---|
| 总览 | 天气舞台（车 + 实时天气背景）→ 电量 / 油量 / 综合续航条 → 周期统计 → 最近行程 |
| 行程 | 周期统计（周 / 月 / 年 / 总计）→ 行程卡片流（轨迹、起终点、里程、花费）→ 行程详情遥测 |
| 补能 | 充电 + 加油统一账本 → 单笔详情（充电含功率曲线）→ 电价与家充桩设置 |
| 车辆 | 状态账本条 → 胎压 / 电池健康 / 保养台账 |
| 控车 | 安全 / 舒适 / 补能分组的控制面板（PIN 保护） |

---

## 快速开始

### 方式一：Docker Compose（推荐）

```bash
git clone https://github.com/nnkk000023/LeapPulse.git
cd LeapPulse
docker compose up -d --build
```

启动后访问 `http://localhost:4000`（或你的服务器 IP:4000），使用零跑账号登录即可。中国区默认 `MATE_REGION=CN`、时区 `Asia/Shanghai`，数据保存在 `./data` 目录。

### 方式二：Demo 模式（无账号体验）

```bash
git clone https://github.com/nnkk000023/LeapPulse.git
cd LeapPulse
MATE_DEMO=1 docker compose up -d --build
```

访问 `http://localhost:4000` 即是带示例数据的完整界面，不连接任何真实车辆。

### 方式三：本地开发运行

```bash
# 1. 构建前端（产物输出至 web/static_v2/）
cd frontend
npm install
npm run build
cd ..

# 2. 准备 Python 环境并启动（本地脚本默认中国区模式）
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\Activate.ps1
pip install -r poller/requirements.txt -r web/requirements.txt
python scripts/run_local_cn.py

# 本地 Demo 模式：
MATE_DEMO=1 python scripts/run_local_cn.py
```

### 部署须知

1. **建议使用「亲友共享」副账号**登录，避免主账号手机 App 与自部署实例并发互踢。
2. **避免短时间频繁请求短信验证码**：中国区接口触发风控后会冷却约 15 分钟。
3. **切勿泄露 `data/` 目录**：内含 SQLite 数据库与加密密钥，已被 `.gitignore` 默认排除，不要提交或分享。

---

## 工作原理

```
零跑云端 (CN / INTL) ──► Poller (状态机切分行程 / 充电) ──► 本地 SQLite ──► FastAPI (/api/v2 + SSE) ──► React 19 SPA
```

- **被动轮询，不唤醒车辆**：驻车约 30 秒、行驶约 10 秒轮询一次云端已上报数据，车辆休眠时不主动唤醒，不消耗 12V 小电瓶。
- 行程费用为**分摊估算口径**（按已付库存均价分摊到每趟行程），与补能账本的**实付口径**不同，两者不可直接相加，页面上均有标注。

## 项目结构

```
frontend/   React 19 + TypeScript 前端（五区 SPA，构建产物输出 web/static_v2/）
web/        FastAPI 后端（/api/v2 接口、SSE 推送、静态资源服务）
poller/     云端轮询器（状态机、行程 / 充电切分、Demo 种子数据）
docs/       用户手册与专题文档（见 docs/README.md 索引）
tests/      Python 测试套件（pytest）
```

## 技术栈

- 前端：React 19、TypeScript、Tailwind CSS v4、Apache ECharts 5、Vite、Vitest
- 后端：Python 3.12、FastAPI、SQLite（WAL）、SSE 实时推送
- 部署：Docker 多阶段构建 / docker compose；可作为 PWA 安装到手机主屏幕

## 数据与隐私

- 数据来源只有**车主本人账号**名下车辆由零跑云端上报的遥测数据；LeapPulse 不收集、不上传任何数据到第三方。
- 全部数据（数据库、证书、密钥）只保存在你部署机器的 `data/` 目录中。
- Demo 模式使用仓库内置的**虚构示例数据**，与任何真实车辆无关。

## 文档

- [文档索引](docs/README.md)
- [中国区自部署指南](docs/CHINA-SELF-HOSTED-GUIDE.md)
- [英文用户手册](docs/USER-MANUAL-EN.md)

## 致谢与上游

LeapPulse 基于以下开源项目二次开发，修改说明见 [NOTICE](NOTICE)：

| 项目 | 协议 | 说明 |
|---|---|---|
| [ProtossBlaster/leapmotor-mate](https://github.com/ProtossBlaster/leapmotor-mate) | `AGPL-3.0` | 核心车联网轮询状态机、SQLite 数据模型、能耗 / 电池健康算法与远程控车架构 |
| [MiRaToo/ha-leapmotor-cn](https://github.com/MiRaToo/ha-leapmotor-cn) | `AGPL-3.0` | 中国大陆区零跑云端协议、HKDF/AES-GCM/ECDSA-P256 加解密与短信认证流程参考 |
| [MiRaToo/LeapMore](https://github.com/MiRaToo/LeapMore) | `GPL-3.0` | 国服零跑车型电池包规格参数与本土化交互参考 |

## 许可证

本项目以 **[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)** 发布。

---

## English Summary

**LeapPulse** is a self-hosted data ledger for Leapmotor owners — *every trip, every kWh and every litre, in one readable book.* It is a data-first trip/energy review product (remote control comes second): a five-area React 19 + TypeScript SPA (Overview with a live weather stage, Trips ledger, Energy ledger for charging + fuel, Vehicle health, Control) over a FastAPI `/api/v2` + SSE backend and a local SQLite database. Supports Mainland China (`REGION=CN`, SMS login, GCJ-02/AMap) and international accounts, BEV & REEV models (C11/C10/C16/C01/B10/B05/T03), and a no-account Demo Mode (`MATE_DEMO=1`). All data stays on your own machine. Licensed under AGPL-3.0; see [NOTICE](NOTICE) for upstream attribution.
