# A股牛市逃顶指数系统（Bull Top Index Dashboard）

一个面向 A 股**跨周期大级别顶部风险识别**的量化监控与自动化更新系统。采用 **V2 双层逃顶指数模型**（慢变量大周期水位 × 快变量短期拥挤 + 趋势方向门控 + 防未来函数），结合 Docker 化全自动数据管道（含抖音指数扫码同步与 QQ 推送）和 React + TypeScript + ECharts 5 专业金融终端看板，经 Git 推送自动部署至 Vercel。

---

## 在线入口

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| **生产看板（Vercel）** | `https://bull-top-index.cuijunyu.win` | 公网主域名，自动跟随 `master` 构建发布 |
| **Vercel 默认域名** | `https://bull-top-index-dashboard.vercel.app` | Vercel 备用访问地址 |
| **局域网自动化控制台** | `http://192.168.2.250:8095` | 查看调度状态、最新指标、待扫码二维码、日志与手动触发 |
| **noVNC 远程浏览器** | `http://192.168.2.250:6080/vnc.html?autoconnect=true&resize=scale` | 需要人工操作浏览器或重新扫码登录抖音时使用 |

---

## 核心特性

- **V2 双层量化模型**：将「慢变量大周期水位（60%）」与「快变量短期交易拥挤（40% 经水位门控）」解耦，彻底修复旧版“牛市启动误喊逃顶”和“跨年慢牛高位钝化”问题。
- **7 大数据源全自动同步**：沪深300、中证全指、上证指数（腾讯增量源防东财限流）、融资融券（仅取多头融资）、沪深300历史市盈率（含滚动 PE 与中位数 PE，保留日频历史）、中国 10 年期国债收益率（ERP 基础）以及抖音「a 股」关键词综合指数。
- **防未来函数 & 防踩坑设计**：两融与抖音数据严格执行 `T+1` 滞后对齐；仅对辅助低频序列执行 `ffill(limit=5)`；`robust_rolling_z` 在 `MAD <= 1e-9` 时返回 `NaN` 触发动态剔除。
- **丝滑的抖音登录态维护**：Playwright 持久化浏览器 Profile，空闲内存仅约 85 MiB（Chromium 用完即销毁）；登录态失效时自动截取二维码并通过自建 QQ 机器人以 `media_base64` 直接私聊发图，扫码后自动续跑。
- **Git 驱动零运维发布**：容器每日工作日 `20:30`（Asia/Shanghai）更新数据并通过质量门禁校验后自动 `git push`，触发 Vercel 自动重新部署，无需维护公网 API 服务器。
- **现代化金融终端 UI**：深浅双色自适应、ECharts 5 Canvas 高性能缩放、LTTB 降采样保尖顶、双层多因子归因拆解与 `Macro / Micro / Gate` 实时状态条、历史牛市一键跳转与 CSV 导出。

---

## 仓库目录结构

```text
stock_data/
├── bullTopDashboard/              # 前端终端 (React 18 + TypeScript + Vite 5 + ECharts 5 + Tailwind)
│   ├── public/data/data.json      # 生产构建使用的紧凑列式 JSON 数据集（5,339+ 条，43 列）
│   ├── src/
│   │   ├── components/            # K线/逃顶主图、双层因子拆解面板、情绪温度计、风险研判、关于弹窗等
│   │   ├── config/indicators.ts   # 指标配置、V2 双层权重与风险阈值（单一真源）
│   │   ├── types/market.ts        # 市场数据点与配置 TypeScript 类型定义
│   │   ├── utils/                 # UTC 无偏移解析、LTTB 降采样、周期聚合、CSV 导出与单元测试
│   │   └── services/dataService.ts
│   └── update-data.js             # 构建前置脚本（拉取旧 :3001 失败时自动回退本地 data.json）
│
├── bullTopServer/                 # 数据采集、V2 指数计算引擎与兼容 API
│   ├── complete_bull_top_escape_calculator.py   # V2 双层算法与 7 大数据源采集一体化脚本
│   ├── data/                      # 7 份原始数据源 CSV + 计算输出 逃顶指数.csv
│   └── serverHttps.js             # 历史保留的 Node.js Express HTTPS CSV 服务（生产已切静态 JSON）
│
├── automation/                    # Docker 化自动更新服务（部署在 pve ubuntu: 192.168.2.250）
│   ├── app/
│   │   ├── config.py              # 环境变量配置
│   │   ├── douyin_sync.py         # Playwright 抖音扫码检测、二维码裁剪、弹窗关闭与指数扫描
│   │   ├── main.py                # FastAPI 控制台 + APScheduler 工作日定时调度
│   │   ├── notifier.py            # 自建 QQ 机器人推送客户端（支持 media_base64 直传）
│   │   └── pipeline.py            # 单飞锁流水线、紧凑 JSON 转换、数据质量门禁与 Git 自动推送
│   ├── tests/test_automation.py   # 自动化模块、MAD=0 保护与历史回测基线 pytest 用例
│   ├── Dockerfile / entrypoint.sh / docker-compose.yml / deploy.sh
│   └── README.md                  # 控制台与 API 简明说明
│
├── docs/
│   └── ARCHITECTURE_AND_ALGORITHM.md   # 详尽技术文档：系统架构、V2 数学公式、43 列契约与接手排障手册
└── README.md
```

---

## 快速开始

### 1. 前端开发与构建

```bash
cd bullTopDashboard
npm install
npm run dev       # 本地开发预览
npm run test      # 运行 Vitest 单元测试
npx tsc --noEmit  # TypeScript 类型检查
npm run build     # 生成 dist/ 生产产物
```

### 2. 本地重算 V2 逃顶指数

推荐使用 `uv`（无需手动管理虚拟环境）：

```bash
cd bullTopServer
# 基于现有 CSV 重算（不覆盖已补全的日频 PE）
uv run --with akshare --with pandas --with numpy python complete_bull_top_escape_calculator.py --skip-fetch

# 联网增量拉取最新行情、两融、PE 与国债收益率并重算
uv run --with akshare --with pandas --with numpy python complete_bull_top_escape_calculator.py --force-refresh
```

### 3. 运行自动化与算法回归测试

```bash
# 在 stock_data 根目录执行
uv run --with pytest --with httpx --with pandas --with numpy --with fastapi --with apscheduler --with playwright pytest automation/tests/test_automation.py -v
```

### 4. 服务器一键部署（`pve ubuntu`）

```bash
cd /home/cuicui/bull-top-index/automation
bash deploy.sh
```

> 详细部署说明与接口参数见 [automation/README.md](automation/README.md)。

---

## 风险分级参考

| 分数区间 | 等级 | 含义 |
| --- | --- | --- |
| `>= 85` | **极度警戒** | 历史前约 2.1% 极端大顶区间，多因子共振过热 |
| `75 – 84` | **强警戒** | 历史前约 7.9% 高风险区间，建议控制回撤、分批兑现 |
| `60 – 74` | **警惕** | 大周期与情绪升温，保持中性偏谨慎 |
| `35 – 59` | **相对安全** | 市场处于正常区间，系统性顶部风险较低 |
| `< 35` | **极低风险** | 情绪冰冷或低估值区间，逆向布局窗口 |

---

## 文档导航

- 📘 **[系统架构、V2 算法详解与维护接手手册](docs/ARCHITECTURE_AND_ALGORITHM.md)** — 一年后回来维护项目请优先看这份文档（含完整 Mermaid 架构图、7 大数据源、V2 数学公式与代码映射、43 列数据契约、2005–2026 回测基线及排障速查）。
- 🐳 **[自动更新服务 README](automation/README.md)** — Docker 部署、控制台入口与 API 文档。

---

## 注意事项

- 本仓库根路径为 `stock_data/`（对应 GitHub `cuicui-V5/bull_top_index_Dashboard`，分支 `master`）。若外层父目录存在其他仓库，请务必在 `stock_data/` 内执行 Git 操作。
- 本项目所有数据来源于公开网络，指标与分级仅用于量化研究与个人学习交流，不构成任何投资建议。
