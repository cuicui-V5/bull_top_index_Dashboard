# A股逃顶指数自动更新服务（Docker）

部署在 `pve ubuntu` 上，负责每日自动：
1. 通过 Playwright（持久化浏览器 Profile + Xvfb/noVNC）同步抖音创作者中心「a 股」**关键词综合指数**；若登录失效则截取二维码并通过自建 QQ 机器人推送提醒。
2. 调用 `bullTopServer/complete_bull_top_escape_calculator.py --force-refresh` 刷新全市场行情（腾讯增量源 + 融资融券 + 市盈率合并）并重算逃顶指数。
3. 生成紧凑 JSON 并执行数据质量校验门禁（防空/防截断/防日期回退/防 BOM）。
4. 自动 `git commit && git push` 到 `master` 触发 Vercel 重新部署。
5. 通过 QQ 机器人推送每日摘要或异常告警。

## 一键部署

```bash
cd /home/cuicui/bull-top-index/automation
bash deploy.sh
```

`deploy.sh` 会自动：
- 在 `.env` 不存在时从 `.env.example` 生成，并静默读取 `~/qqBot/.env` 中的 `PUSH_API_TOKEN`；
- 兼容 `docker compose` 与纯 `docker build + docker run`（无需 `sudo`）；
- 持久化浏览器登录态到 `~/bull-top-data/browser-profile`，状态与截图到 `~/bull-top-data/state`。

## 访问入口

- Web 控制台（实时状态 / 二维码 / 手动触发 / 日志）：`http://192.168.2.250:8095`
- noVNC 远程浏览器（直接操作扫码）：`http://192.168.2.250:6080/vnc.html?autoconnect=true&resize=scale`

## 常用 API

- `GET /health`：健康检查
- `GET /api/status`：完整运行状态与最新指标摘要
- `GET /qr.png`：待扫码二维码图片
- `POST /api/run`：`{"dry_run": true, "skip_douyin": true}` 触发更新
- `POST /api/login`：打开抖音扫码会话并推送 QQ 提醒
- `POST /api/test-push`：测试 QQ 推送连通性
