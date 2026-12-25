# A股牛市逃顶指数系统：架构、V2 算法详尽说明与维护接手手册

> **写给一年后的自己**：本文档完整记录了本系统的工程架构、数据来源、V2 双层量化算法的数学定义与代码映射、自动化运行链路、历史回测基线以及高频排障命令，确保隔了很久再打开仓库也能在 5 分钟内接手维护。
>
> **最后更新**：2026-12-26（对应 V2 双层算法重构，提交 `99b6332` / `5ba9714`）

---

## 1. 系统全景架构

本项目采用**「内网 Docker 自动采集计算 + Git 自动推送 + Vercel 纯静态全球分发」**的零公网后端运维架构：

```mermaid
flowchart LR
    subgraph Sources["外部数据源"]
        TX["腾讯行情 API (index_zh_daily_tx)"]
        EM["东方财富/乐咕 (两融 / PE / 国债收益率)"]
        DY["抖音创作者中心 (关键词综合指数: a 股)"]
    end

    subgraph Server["pve ubuntu (192.168.2.250)"]
        subgraph Container["Docker: bull-top-updater"]
            SCH["APScheduler\n工作日 20:30 CST (mon-fri)"]
            API["FastAPI Web 控制台\n:8095"]
            VNC["Xvfb + fluxbox + x11vnc\n+ noVNC (:6080)"]
            PW["Playwright 持久化浏览器\n(用完即销毁, 空闲 ~85MiB)"]
            CALC["V2 Python 计算器\ncomplete_bull_top_escape_calculator.py"]
            GATE["数据质量门禁\ncsv_to_compact_json + validate_dataset"]
        end
        VOL["宿主机持久化卷\n~/bull-top-data/{browser-profile,state}\n~/bull-top-index (/workspace/repo)"]
        QQ["自建 QQ 机器人\n~/qqBot (:8090 POST /api/push)"]
    end

    subgraph Cloud["GitHub & Vercel"]
        GH["GitHub\ncuicui-V5/bull_top_index_Dashboard\n(master)"]
        VC["Vercel 生产环境\nbull-top-index-dashboard\nhttps://bull-top-index.cuijunyu.win"]
    end

    USER["用户 (浏览器 / 手机 QQ)"]

    SCH -->|"触发更新"| PW
    PW <-->|"扫码/读取 Canvas"| DY
    PW -.->|"登录失效: 裁剪二维码\nmedia_base64 直推"| QQ
    VNC -.->|"人工介入扫码"| USER
    PW --> CALC
    TX --> CALC
    EM --> CALC
    CALC -->|"逃顶指数.csv"| GATE
    GATE -->|"data.json (紧凑列式)"| GH
    GH -->|"Webhook 自动构建"| VC
    VC --> USER
    GATE -->|"每日摘要 / 异常告警"| QQ
    QQ --> USER
    API <--> VOL
    Container <--> VOL
```

### 核心组件与资源位置清单

| 组件 | 位置 / 端口 | 职责与说明 |
| --- | --- | --- |
| 代码仓库（本地） | `d:\myProject\股市逃顶\stock_data` | **独立 Git 仓库根目录**，远程 `cuicui-V5/bull_top_index_Dashboard` (`master`) |
| 代码仓库（服务器） | `/home/cuicui/bull-top-index` | 挂载至容器内 `/workspace/repo`；容器内改动会直接写回宿主机仓库并提交推送 |
| 持久化状态卷 | `/home/cuicui/bull-top-data/browser-profile` | 抖音 Chromium 持久化登录态（Cookie / LocalStorage / IndexedDB） |
| 运行状态与截图 | `/home/cuicui/bull-top-data/state` | `status.json`、`qr.png`（待扫码裁剪图）、`last_scrape.png`（最近抓取快照） |
| SSH Git 密钥 | 宿主机 `~/.ssh/` → 容器 `/ssh_mount` | `entrypoint.sh` 启动时复制到 `/tmp/ssh` 并 `chmod 600`，配置 `GIT_SSH_COMMAND` |
| Web 控制台 | `http://192.168.2.250:8095` | FastAPI 单页控制台，实时状态、二维码展示、手动触发与最近 80 条日志 |
| noVNC 远程桌面 | `http://192.168.2.250:6080/vnc.html?autoconnect=true&resize=scale` | 转发容器内 Xvfb `:99`，用于人工查看或操作抖音页面 |
| 自建 QQ 机器人 | `http://host.docker.internal:8090/api/push` | 宿主机 `~/qqBot` 服务，支持 `Authorization: Bearer <TOKEN>` 与 `media_base64` 图片直推 |
| 环境变量文件 | `/home/cuicui/bull-top-index/automation/.env` | **已被 `.gitignore` 忽略**；部署脚本会从 `~/qqBot/.env` 自动导入 `PUSH_API_TOKEN`（不回显） |
| Vercel 项目 | `bull-top-index-dashboard` (`cuicuiv5s-projects`) | Project ID: `prj_jeBwGbUkwLQd1Qq8EuhGCaLXi9KM`，绑定域名 `bull-top-index.cuijunyu.win` |
| 历史兼容后端 | `bullTopServer/serverHttps.js` (`:3001`) | 旧架构的 Express HTTPS CSV 服务；**现已停用**，仅作为历史代码保留 |

---

## 2. 七大数据源规范与容错设计

所有原始 CSV 存放在 `bullTopServer/data/`，统一使用 `utf-8-sig` 读取（兼容 Excel BOM）。

| # | 文件名 | 内容与起始日期 | 采集接口 | 关键列与单位 | 披露延迟 / 容错策略 |
| --- | --- | --- | --- | --- | --- |
| 1 | `沪深300历史数据.csv` | 沪深300日线（2005-01-04 起） | 优先腾讯 `ak.index_zh_daily_tx`（备用东财 `index_zh_hist_em`） | 收盘、成交额(元)、振幅(%)、涨跌幅(%)、换手率(%) | 收盘当日可得；回溯 15 天增量拼接，规避东财 `push2` IP 限流 |
| 2 | `中证全指历史数据.csv` | 中证全指日线（2011-08-02 起） | 同上 | 同上（V2 新增读取 `换手率` → `csi_turnover_rate`） | 同上；全市场换手率代表性远优于单看沪深300 |
| 3 | `上证指数历史数据.csv` | 上证综指日线（1990-12-19 起） | 同上 | 收盘、振幅(%)、涨跌幅(%) | 同上；主要用于前端右轴叠加与参考 |
| 4 | `融资融券历史数据.csv` | 全市场两融（2012-09-27 起） | `ak.stock_margin_account_info()` | `融资余额`(亿元)、`融资买入额`(亿元) | **T+1 盘前公布**，模型内强制 `.shift(1)`；V2 剔除 `融券余额` |
| 5 | `沪深300历史市盈率.csv` | 沪深300 PE（2005-04-08 起） | `ak.stock_index_pe_lg(symbol="沪深300")` | `滚动市盈率`、`滚动市盈率中位数` | 增量保留已有日频历史（**不可直接全量覆盖**，详见 §6） |
| 6 | `中国国债收益率10年.csv` | 中美国债收益率（2005-01-03 起） | `ak.bond_zh_us_yield_em`（兼容旧名 `bond_zh_us_rate`） | `中国国债收益率10年`(%) | V2 新增，用于计算股债性价比 `ERP`；增量合并防抖动丢历史 |
| 7 | `抖音搜索指数.csv` | 关键词「a 股」综合指数（2021-01-01 起） | Playwright 抓取创作者中心 Canvas Tooltip | `日期`(YYYYMMDD)、`搜索量`(综合指数) | **T+1 延迟**，模型内强制 `.shift(1)`；幂等合并，严格保持 UTF-8 BOM + `\r\n` |

> **辅助序列注意**：`bullTopServer/data/沪深300市盈率.csv` 为 2025-08 的旧备份文件，当前计算器仅读取 `沪深300历史市盈率.csv`。
> **前向填充限制**：V2 已移除全局无上限 `merged.ffill()`，仅对低频/延迟辅助列 `["hs300_pe_ttm", "hs300_pe_median", "cn10y_yield", "margin_total", "margin_buy_amt", "douyin_search"]` 执行 `ffill(limit=5)`，防止某个源断更后被拉成直线而污染滚动统计量。

---

## 3. V2 双层逃顶算法详尽解析

核心实现文件：[complete_bull_top_escape_calculator.py](file:///d:/myProject/股市逃顶/stock_data/bullTopServer/complete_bull_top_escape_calculator.py)

### 3.1 为什么从 V1 重构为 V2？

旧版 V1（单层 9 因子 + 60/120 日窗口 + 252 日去趋势）本质上是一个**中短期波段情绪脉冲指标**，存在 5 个结构性错配：

1. **短窗口 + 252 日去趋势废掉了“绝对水位锚”**：熊市底部放量急弹（如 2024 年 9·24）会瞬间打满 Z 分数冲到 91.64 误喊逃顶；而跨年慢牛在高位横盘超过 1 年后，基准中位数上移会导致高位钝化（2007 年大顶甚至只有 46.49）。
2. **无方向因子占比过高（43.2%）**：抖音搜索、成交额、换手率、振幅在暴跌踩踏时同样飙升，导致 2020 年 2 月疫情急跌、2024 年初微盘股踩踏时仍维持高警戒分。
3. **多重共线与特征瑕疵**：60 日内成交额与换手率高度共线（重复计权）；`融资余额 + 融券余额` 把做空力量算进了多头狂热；旧版 `price_accel_z` 实际是 10 日累计涨幅（一阶速度而非二阶加速度）。
4. **Logistic 阈值偏宽松 + 10 日 EMA 滞后**：`k=1.2, x0=0.0` 使得略高于中位数即进入警惕区，10 日 EMA 在 2015 年这类尖顶急跌中滞后 4–5 个交易日。
5. **隐蔽工程风险**：两融与抖音未做 `shift(1)` 存在未来函数；全局 `ffill` 在停更时可能使 `MAD = 0` 触发除零。

### 3.2 V2 双层算法数学定义与代码映射

V2 核心思想：**先由慢变量（大周期水位）决定“有没有资格谈逃顶”，再由经过方向门控的快变量（短期拥挤）捕捉“最后疯狂”。**

#### 第 0 步：防未来函数对齐（T+1 Shift）

对所有 T+1 披露的数据统一滞后 1 个交易日：

```text
margin_balance_t1(t) = margin_total(t - 1)       # 仅取融资余额，剔除融券余额
margin_buy_amt_t1(t) = margin_buy_amt(t - 1)
douyin_search_t1(t)  = douyin_search(t - 1)
margin_buy_ratio(t)  = margin_buy_amt_t1(t) / (csi_turnover_amt(t - 1) / 1e8) * 100
```

> `margin_buy_ratio` 分子（亿元）与分母（全市场成交额换算亿元）严格同属 `t - 1` 交易日。

#### 通用算子

- **5 年滚动历史分位 `rolling_pct_rank(s, window=1250, min_periods=120)`**（绝不做 252 日去趋势）：
  $$\text{Pct}_t = \frac{\#\{x_i \le x_t, \; i \in [t-W+1, t-1]\} + 0.5}{n}$$
- **分位 → 伪 Z-Score 映射 `pct_to_z(p)`**：
  $$z = \text{clip}\bigl((p - 0.5) \times 4.5, \; -3.0, \; +3.0\bigr)$$
- **稳健滚动 Z-Score `robust_rolling_z(s, window=60)`**（严格防除零）：
  $$\text{std\_est} = \begin{cases} 1.4826 \times \text{MAD}_W, & \text{MAD}_W > 10^{-9} \\ \text{NaN}, & \text{otherwise} \end{cases}, \qquad z = \text{clip}\left(\frac{s - \text{Med}_W}{\text{std\_est}}, -3, +3\right)$$
  当序列长时间不变导致 `MAD == 0` 时严格返回 `NaN`，在加权合成函数 `_weighted_row_mean` 中被自动剔除并对其余可用因子重新归一化。

#### 第一层：慢变量层（Macro Regime，综合权重 60%）

全部采用 **5 年 / 1250 交易日滚动分位**，不做短期去趋势：

| 因子 | 计算公式 | 输出 Z 列 | 慢层内部权重 | 折合总权重 |
| --- | --- | --- | :---: | :---: |
| **PE 估值分位** | `mean(Pct(hs300_pe_ttm), Pct(hs300_pe_median))` | `pe_valuation_z` | `0.35` | `21%` |
| **股债性价比风险** | `ERP = 100 / hs300_pe_ttm - cn10y_yield`，取 `Pct(-ERP)` | `erp_risk_z` | `0.25` | `15%` |
| **融资杠杆热度 (T+1)** | `mean(Pct(Med_20(margin_buy_ratio)), Pct(margin_balance_t1))` | `margin_heat_z` | `0.20` | `12%` |
| **大周期换手水位** | `mkt_tr = csi_turnover_rate.combine_first(hs300_turnover_rate)`，取 `Pct(Med_60(mkt_tr))` | `macro_turnover_z` | `0.20` | `12%` |

合成慢变量水位：
$$\text{macro\_pct} = \sum_{\text{可用}} w_i \cdot \text{pct}_i \in [0, 1], \qquad \text{macro\_score} = 100 \times \text{macro\_pct}$$
$$\text{macro\_z} = \text{pct\_to\_z}(\text{macro\_pct})$$

#### 趋势方向门控（Directional Gate）

构造全市场代理价格 `mkt_close_proxy = csi_close.combine_first(hs300_close)` 与其 20 日均线 `mkt_ma20`，以及双指数等权近 10 日复利收益 `ret_10d`：

$$\text{dir\_gate} = \begin{cases} 1.00, & \text{close} \ge \text{MA20} \;\text{且}\; \text{ret}_{10d} \ge 0\% \quad \text{（上行放行）} \\ 0.00, & \text{close} < \text{MA20} \;\text{且}\; \text{ret}_{10d} < -1.5\% \quad \text{（下跌拦截）} \\ 0.45, & \text{其他过渡状态} \end{cases}$$

门控算子仅衰减正值，避免破坏负值（冷清信号）：
$$\text{apply\_dir\_gate}(z, g) = \begin{cases} z \times g, & z > 0 \\ z, & z \le 0 \end{cases}$$

#### 第二层：快变量层（Micro Crowding，综合权重 40% 经水位门控）

| 因子 | 计算公式与标准化 | 是否方向门控 | 快层内部权重 | 折合总权重 |
| --- | --- | :---: | :---: | :---: |
| **双指数均线乖离** | `mean(HS300/MA200 - 1, CSI/MA200 - 1)`，**500 日**稳健 Z（防慢牛钝化） | 否（自带方向） | `0.30` | `12%` |
| **换手拥挤度** | `log1p(mkt_tr)`，60 日稳健 Z（合并原成交额与换手率去共线） | **是** | `0.25` | `10%` |
| **振幅热度** | `mean(hs300_amplitude, csi_amplitude)`，60 日稳健 Z | **是** | `0.15` | `6%` |
| **真实价格加速度** | `ret_10d - ret_10d.shift(10)`（真二阶导），60 日稳健 Z | 否（自带方向） | `0.15` | `6%` |
| **抖音搜索热度 (T+1)** | `log1p(douyin_search_t1)`，60 日稳健 Z | **是** | `0.15` | `6%` |

合成快变量拥挤度：按可用因子动态归一化加权得 `micro_z`。
> 注：`turnover_rate_heat_z`（复制自 `turnover_heat_z`）与 `up_ratio / up_ratio_z` 仅保留在输出 CSV 中用于向下兼容旧图表/导出，不参与 V2 加权。

#### 第三层：双层门控合成、校准映射与平滑

```text
regime_gate   = clip((macro_pct - 0.45) / 0.35, 0.0, 1.0)
gated_micro_z = micro_z * (0.15 + 0.85 * regime_gate)   if micro_z > 0
                micro_z * 0.60                           if micro_z <= 0

crowding_z    = weighted_mean(macro_z: 0.60, gated_micro_z: 0.40)

score_raw     = 100 / (1 + exp(-1.60 * (crowding_z - 0.45)))
escape_index  = EMA(score_raw, span=4, adjust=False)
```

- **水位门控效果**：当 `macro_pct <= 45%`（低估值底部）时，即使 `micro_z = +3.0σ`，其正向贡献也会被压缩到原来的 `15%`，彻底杜绝底部启动误喊逃顶。
- **平滑缩短**：EMA 窗口从 `10` 日缩短至 **`4` 日**，降低尖顶急跌时的逃生滞后。
- **风险分级**：`>= 85` 极度警戒；`75–84` 强警戒（`escape_signal = 1`）；`60–74` 警惕；`< 60` 相对安全（前端细分为 `35–59` 相对安全、`0–34` 极低风险）。

### 3.3 2005–2026 历史回测基线对比（V1 vs V2）

| 历史关键区间 | V1 旧模型最高分 | **V2 新模型最高分** | 评估结论 |
| --- | :---: | :---: | --- |
| 2007 超级牛市顶 | 46.49（0天 ≥75） | **80.56**（23天 ≥75） | 修复历史高位漏报 |
| 2015 杠杆牛尖顶 | 74.46（4月，5–6月漏报） | **89.28**（2015-06-01，51天 ≥75 / 23天 ≥85） | 精准命中尖顶（6·12 当日 83.84） |
| 2020.7 快速拉升顶 | 93.82 | **90.89**（24天 ≥75 / 6天 ≥85） | 保持高位灵敏识别 |
| 2021.2 核心资产慢牛顶 | 81.21 | **88.38**（38天 ≥75 / 12天 ≥85） | 消除跨年慢牛高位钝化 |
| **2024 9·24 底部反转** | **91.64（10天 ≥85 严重误报）** | **42.86（0天 ≥75）** | **低水位脉冲被有效压制** |
| 2020.2 疫情急跌 | 73.43 | **38.75（0天 ≥75）** | 方向门控拦截恐慌放量 |
| 2024.1–2 微盘踩踏 | 65.71 | **12.66（0天 ≥75）** | 准确识别为极低风险区间 |
| 最新（2026-12-25） | 38.06（相对安全） | **28.80（相对安全）** | `Macro=52.74, Micro=-0.80σ, Gate=0%` |

- **全局分位校准（5,339 交易日）**：`≥ 75` 占比 **`7.85%`**（目标 5–10%）；`≥ 85` 占比 **`2.10%`**（目标 2–3%）。
- 历史回归断言已固化在 [automation/tests/test_automation.py](file:///d:/myProject/股市逃顶/stock_data/automation/tests/test_automation.py) 中。

### 3.4 输出数据契约（43 列）

`bullTopServer/data/逃顶指数.csv` 与 `bullTopDashboard/public/data/data.json` 字段完全一致。`data.json` 采用紧凑列式格式以大幅压缩体积：

```json
{"status":"success","columns":["日期","hs300_close","..."],"data":[["2005-01-04","982.79","..."]],"count":5339}
```

| 分组 | 列名清单 |
| --- | --- |
| **基础与估值（10 列）** | `日期`, `hs300_close`, `hs300_pe_ttm`, `hs300_pe_median`, `cn10y_yield`, `erp_pct`, `hs300_ret`, `hs300_turnover_log`, `hs300_amplitude`, `hs300_turnover_rate` |
| **宽基与情绪原始值（12 列）** | `csi_close`, `csi_ret`, `csi_turnover_log`, `csi_turnover_amt`, `csi_amplitude`, `csi_turnover_rate`, `shanghai_close`, `shanghai_ret`, `shanghai_amplitude`, `margin_total`（纯融资余额，亿）, `margin_buy_ratio`（T-1 融资买入占比，%）, `douyin_search` |
| **慢变量层因子（5 列）** | `pe_valuation_z`, `erp_risk_z`, `margin_heat_z`, `macro_turnover_z`, `macro_score`（0–100） |
| **快变量层与门控（8 列）** | `turnover_heat_z`, `amplitude_heat_z`, `ma_spread`, `ma_spread_z`, `price_accel_z`, `search_heat_z`, `micro_z`, `dir_gate`（0 / 0.45 / 1） |
| **兼容保留旧列（3 列）** | `turnover_rate_heat_z`, `up_ratio`, `up_ratio_z`（不参与 V2 加权） |
| **综合输出（5 列）** | `crowding_z`, `escape_index_raw`, `escape_index_0_100`, `escape_signal`（0/1）, `escape_level` |

---

## 4. 前端终端架构（`bullTopDashboard`）

- **技术栈**：React 18 + TypeScript + Vite 5 + ECharts 5 (Canvas) + Tailwind CSS + Lucide Icons + Vitest (`v2.1.9`)。
- **关键设计**：
  - **单一真源**：所有叠加指标定义、V2 双层权重表（`FACTOR_DIMENSIONS`）以及统一风险等级配色/建议函数 `getRiskTier()` 均集中在 [indicators.ts](file:///d:/myProject/股市逃顶/stock_data/bullTopDashboard/src/config/indicators.ts)。
  - **零时区偏移日期解析与保峰降采样**：[dataTransform.ts](file:///d:/myProject/股市逃顶/stock_data/bullTopDashboard/src/utils/dataTransform.ts) 使用 `Date.UTC` 解析 `YYYY-MM-DD`，并使用 LTTB（Largest-Triangle-Three-Buckets）算法降采样，确保长周期缩放时不会削平牛市尖顶。
  - **周期聚合口径**：`aggregateByPeriod` 按周/月/年聚合时，收盘价/PE/国债收益率/ERP/融资余额取周期末有效值，热度/换手率/Z-Score/水位分/门控值取均值，`escape_signal` 取逻辑或（`some`）。
  - **双层归因面板**：[FactorBreakdownPanel.tsx](file:///d:/myProject/股市逃顶/stock_data/bullTopDashboard/src/components/FactorBreakdownPanel.tsx) 顶部展示 `大周期水位 (Macro)`、`短期拥挤 (Micro)`、`方向门控 (Gate)` 摘要条；当 `Macro < 60` 且 `Micro > 0.8` 时自动弹出提示“短期脉冲已门控衰减”。
  - **Vercel 构建流程**：`npm run build` 会执行 `node update-data.js && tsc --noEmit && vite build`。`update-data.js` 会尝试请求已停用的旧 `:3001` API，超时失败后打印“使用现有的本地数据继续构建...”并直接打包 Git 仓库中的 `public/data/data.json`——**这是正常预期行为，并非构建异常**。

---

## 5. 自动化运维架构（`automation/`）

容器 `bull-top-updater` 启动流程（`entrypoint.sh`）：
1. 复制 `/ssh_mount` 密钥至 `/tmp/ssh` 并设权限 `600`，配置 `GIT_SSH_COMMAND`。
2. 启动虚拟显示与远程桌面：`Xvfb :99` → `fluxbox` → `x11vnc` → `websockify (6080 -> noVNC)`。
3. 启动 `uvicorn app.main:app --host 0.0.0.0 --port 8095`。

关键模块职责：
- **`config.py`**：全部配置通过环境变量注入，含路径、QQ 推送地址/Token、Cron 表达式、抖音 URL 与关键词。
- **`douyin_sync.py`**：
  - 每次执行时启动持久化 Chromium（`headless=False` 渲染到 `:99`），清理残留 `Singleton*` 锁，**任务结束后彻底销毁浏览器进程**（空闲内存仅 ~85 MiB）。
  - `_is_logged_in()` 兼容识别跳转后的 `/creator-micro/home` 与分析页侧边栏标记；若未登录，`_wait_for_qr_ready()` 等待二维码渲染完成（附带 `< 18KB` 空白图重试保护），并仅裁剪左侧扫码区域（约 `359×358`）生成 `qr.png`。
  - `_dismiss_popups()` 执行两轮+重试前检查，自动关闭「巨量算数已升级为抖音指数」等延迟挂载公告弹窗，防止遮挡 Canvas hover。
  - 扫描「关键词综合指数」折线图 Tooltip，通过 `merge_douyin_csv()` 幂等合并并保留 UTF-8 BOM + `\r\n`。
- **`notifier.py`**：封装自建 QQ 机器人 `POST /api/push`。待扫码通知直接读取本地 `qr.png` 编码为 `data:image/png;base64,...` 随 `media_base64` 发送（无需公网图床）；若带图返回 502 自动降级为纯文本重发；正确处理单位换算（`csi_turnover_amt / 1e12` 万亿，`margin_total / 1e4` 万亿）。
- **`pipeline.py`**：
  - 使用 `threading.Lock()` 实现单飞锁，防止定时与手动任务并发踩踏。
  - 完整链路：`git pull --rebase` → 抖音同步 → `complete_bull_top_escape_calculator.py --force-refresh` → `csv_to_compact_json` → `validate_dataset`（校验必需列、无 BOM、行数 `>= 5000`、日期严格递增无回退、最新逃顶指数/上证/沪深300/抖音值合法）→ `git commit & push` → QQ 日报推送。
- **`main.py`**：
  - 定时任务使用 APScheduler 3.11 + `Asia/Shanghai` 时区，Cron 表达式为 **`30 20 * * mon-fri`**（**坑**：APScheduler 中 `1-5` 易触发周二到周六，务必保持 `mon-fri`！）。

---

## 6. 一年后瞬间接手与排障手册（Runbook）

### 6.1 日常维护速查命令

在 `pve ubuntu`（`192.168.2.250`，用户 `cuicui`，**无需 `sudo`**）上执行：

```bash
# 1. 查看容器健康状态与内存占用
docker ps --filter name=bull-top-updater
docker stats --no-stream bull-top-updater

# 2. 查看控制台 API 状态与最近日志
curl -sS http://127.0.0.1:8095/health | python3 -m json.tool
curl -sS http://127.0.0.1:8095/api/status | python3 -c "import sys,json; s=json.load(sys.stdin); print(s['last_run']); print('\n'.join(s['logs'][-20:]))"

# 3. 手动触发 DRY-RUN（注意必须使用 JSON body，而非 URL query 参数！）
curl -sS -X POST http://127.0.0.1:8095/api/run \
  -H "Content-Type: application/json" \
  -d '{"dry_run": true, "skip_douyin": false}'

# 4. 手动触发完整真实更新（并推送 GitHub -> Vercel）
curl -sS -X POST http://127.0.0.1:8095/api/run \
  -H "Content-Type: application/json" \
  -d '{"dry_run": false, "skip_douyin": false}'

# 5. 手动打开抖音扫码会话并推送 QQ 二维码
curl -sS -X POST http://127.0.0.1:8095/api/login

# 6. 测试 QQ 机器人推送连通性
curl -sS -X POST http://127.0.0.1:8095/api/test-push

# 7. 更新代码（仅改 Python/前端文件通常只需 pull，无需重建镜像）
cd /home/cuicui/bull-top-index && git pull --rebase origin master
# 若改了 Dockerfile / requirements.txt / entrypoint.sh，再执行：
cd /home/cuicui/bull-top-index/automation && bash deploy.sh
```

> **提示**：查看配置时切勿在终端或聊天中 `cat` 输出 `automation/.env` 或 `~/qqBot/.env`，以防泄露 `PUSH_API_TOKEN`。

### 6.2 高频故障排查表

| 症状 / 问题 | 常见原因 | 解决方案 |
| --- | --- | --- |
| 抖音抓取提示 `login_required` 或 0 条 | Cookie 过期，或平台弹出新改版引导弹窗 | 手机 QQ 直接扫收到的二维码；或打开 `http://192.168.2.250:6080/vnc.html?autoconnect=true&resize=scale` 查看现场并登录；若是新弹窗遮挡，更新 `douyin_sync.py` 的 `_dismiss_popups()` |
| 某 `akshare` 接口报 `AttributeError` 或空数据 | `akshare` 升级后接口改名或数据源限流（如 2026 年 `bond_zh_us_rate` 更名为 `bond_zh_us_yield_em`） | 在容器内运行 `docker exec bull-top-updater python -c "import akshare as ak; print(ak.__version__)"` 排查新接口名，并在 `complete_bull_top_escape_calculator.py` 中用 `getattr` 做好新旧兼容 |
| 沪深300 PE 突然变成一月一行 | `ak.stock_index_pe_lg` 上游接口在 2025-10 后只返月频 | `get_pe_data()` 已做增量保留，**切勿删掉或全量覆盖** `沪深300历史市盈率.csv`；如需补缺日频，可用 `指数 / PE` 隐含 EPS 线性插值 × 日收盘价重建 |
| Vercel 构建日志打印 `更新本地数据失败: fetch failed` | `update-data.js` 访问了已停用的旧 `:3001` API | **正常现象**，脚本会自动回退使用仓库提交的 `public/data/data.json`，只要 Vercel 部署状态为 `READY` 即可 |
| 定时任务跑到周二至周六 | APScheduler 3.11 对 `1-5` 数字周几解析有偏差 | 保持 `.env` 和 `config.py` 中 `CRON_EXPRESSION` 为 `30 20 * * mon-fri` |
| `git status` 出现奇怪的 `video_ai_rename` 文件 | 在外层父目录 `D:\myProject` 误执行了 git 命令 | 所有 git 命令必须先 `cd "d:\myProject\股市逃顶\stock_data"` |
| `.sh` 脚本在 Linux 下报 `\r: command not found` | Windows 编辑器将 LF 改为了 CRLF | 将 `automation/*.sh` 转回 LF 行尾后再提交推送 |
| `POST /api/run` 明明传了 `?dry_run=true` 却真跑了 | 接口接收的是 JSON Body 而非 Query String | 务必使用 `-H "Content-Type: application/json" -d '{"dry_run": true}'` |
| 宿主机 `git pull` 报 `.git/objects` 权限不足 | 容器以 `root` 身份自动 commit，写入了 root 属主的 Git 对象文件 | 先执行 `docker exec bull-top-updater chown -R 1000:1000 /workspace/repo/.git /workspace/repo/bullTopServer/data /workspace/repo/bullTopDashboard/public/data/data.json`，再在宿主机 `git pull --rebase` |

### 6.3 改动算法或前端后的标准验收清单

1. 本地运行 V2 计算器并检查 `逃顶指数.csv` 无异常 `NaN`、最新日期正确。
2. 运行后端/自动化回归测试：`pytest automation/tests/test_automation.py -v`（确认 `MAD == 0` 保护及 2015 / 2021 / 2024 9·24 / 2024.2 历史基线全部通过）。
3. 前端修改后在 `bullTopDashboard/` 运行 `npm run test`、`npx tsc --noEmit` 与 `npm run build`（确保零错误）。
4. 确认 `git status` 干净无 `.env` / 临时文件，提交并推送到 `origin/master`。
5. 在 `pve ubuntu` 上 `git pull --rebase` 并用 JSON body 触发一次 `dry_run: true` 验证容器运行正常。
6. 确认 Vercel 最新 Deployment 状态为 **`READY`** 并抽查线上 `https://bull-top-index.cuijunyu.win` 显示无误。
