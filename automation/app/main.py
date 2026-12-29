# -*- coding: utf-8 -*-
from __future__ import annotations

import logging
import threading
from contextlib import asynccontextmanager
from typing import Optional

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from .config import Settings
from .notifier import QQNotifier
from .pipeline import UpdatePipeline

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("automation.main")

settings = Settings.from_env()
notifier = QQNotifier(settings)
pipeline = UpdatePipeline(settings, notifier)
scheduler = BackgroundScheduler(timezone="Asia/Shanghai")


def _scheduled_job() -> None:
    logger.info("触发定时任务 (%s)", settings.cron_expression)
    pipeline.run_update(dry_run=False, skip_douyin=False, trigger="cron")


def _get_next_run_time() -> Optional[str]:
    job = scheduler.get_job("daily_update")
    if job and job.next_run_time:
        return job.next_run_time.strftime("%Y-%m-%d %H:%M:%S %Z")
    return None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings.state_dir.mkdir(parents=True, exist_ok=True)
    settings.profile_dir.mkdir(parents=True, exist_ok=True)
    try:
        trigger = CronTrigger.from_crontab(settings.cron_expression, timezone="Asia/Shanghai")
        scheduler.add_job(
            _scheduled_job,
            trigger=trigger,
            id="daily_update",
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        scheduler.start()
        logger.info("定时调度器已启动: %s (Asia/Shanghai)", settings.cron_expression)
    except Exception:
        logger.exception("定时调度器启动失败")
    yield
    if scheduler.running:
        scheduler.shutdown(wait=False)


app = FastAPI(title="A股逃顶指数自动更新服务", lifespan=lifespan)


class RunRequest(BaseModel):
    dry_run: bool = False
    skip_douyin: bool = False
    wait_for_login: Optional[int] = None


class LoginRequest(BaseModel):
    wait_seconds: Optional[int] = None
    auto_sync_after_login: bool = True


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "busy": pipeline.is_busy(),
        "next_run": _get_next_run_time(),
    }


@app.get("/api/status")
def api_status() -> dict:
    data = pipeline.get_status()
    data["next_run"] = _get_next_run_time()
    return data


@app.get("/qr.png")
def get_qr():
    if not settings.qr_image_path.exists():
        raise HTTPException(status_code=404, detail="当前没有待扫码二维码")
    return FileResponse(
        settings.qr_image_path,
        media_type="image/png",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )


@app.get("/last_scrape.png")
def get_last_scrape():
    if not settings.last_scrape_path.exists():
        raise HTTPException(status_code=404, detail="暂无抓取截图")
    return FileResponse(
        settings.last_scrape_path,
        media_type="image/png",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )


@app.post("/api/run")
def trigger_run(req: Optional[RunRequest] = None) -> dict:
    if pipeline.is_busy():
        raise HTTPException(status_code=409, detail="已有任务正在运行")
    body = req or RunRequest()
    t = threading.Thread(
        target=pipeline.run_update,
        kwargs={
            "dry_run": body.dry_run,
            "skip_douyin": body.skip_douyin,
            "wait_for_login": body.wait_for_login,
            "trigger": "manual",
        },
        daemon=True,
    )
    t.start()
    return {"accepted": True, "dry_run": body.dry_run, "skip_douyin": body.skip_douyin}


@app.post("/api/login")
def trigger_login(req: Optional[LoginRequest] = None) -> dict:
    if pipeline.is_busy():
        raise HTTPException(status_code=409, detail="已有任务正在运行")
    body = req or LoginRequest()
    t = threading.Thread(
        target=pipeline.start_login_session,
        kwargs={
            "wait_seconds": body.wait_seconds,
            "auto_sync_after_login": body.auto_sync_after_login,
        },
        daemon=True,
    )
    t.start()
    return {"accepted": True, "novnc_url": settings.novnc_url}


@app.post("/api/test-push")
def test_push() -> dict:
    res = notifier.send(
        title="逃顶指数服务连通测试",
        content=(
            "> pve ubuntu Docker 自动化服务已就绪。\n\n"
            f"- **控制台**: [{settings.console_url}]({settings.console_url})\n"
            f"- **noVNC**: [{settings.novnc_url}]({settings.novnc_url})\n"
            f"- **定时策略**: {settings.cron_expression} (Asia/Shanghai)\n"
            "- **在线看板**: [bull-top-index.cuijunyu.win](https://bull-top-index.cuijunyu.win)"
        ),
        level="info",
        markdown=True,
    )
    if not res.get("success"):
        raise HTTPException(status_code=502, detail=res.get("detail", "推送失败"))
    return res


DASHBOARD_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230b0f19'/%3E%3Cpath d='M6 22l6-7 5 4 9-10' stroke='%2338bdf8' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
<title>逃顶指数自动更新控制台</title>
<style>
  :root {
    --bg: #0b0f19; --card: #111827; --border: #1f2937;
    --text: #e5e7eb; --muted: #9ca3af; --accent: #38bdf8;
    --ok: #34d399; --warn: #fbbf24; --err: #f87171;
  }
  * { box-sizing: border-box; }
  body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 20px 16px 40px; }
  header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; margin-bottom:18px; }
  h1 { margin:0; font-size:20px; font-weight:700; letter-spacing:.3px; }
  .badge { display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; background:#1f2937; color:var(--text); }
  .badge.ok { background:rgba(52,211,153,.15); color:var(--ok); }
  .badge.warn { background:rgba(251,191,36,.15); color:var(--warn); }
  .badge.err { background:rgba(248,113,113,.15); color:var(--err); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:12px; margin-bottom:16px; }
  .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px; }
  .label { font-size:12px; color:var(--muted); margin-bottom:6px; }
  .val { font-size:22px; font-weight:700; font-variant-numeric:tabular-nums; }
  .sub { font-size:12px; color:var(--muted); margin-top:4px; }
  .actions { display:flex; flex-wrap:wrap; gap:10px; margin-bottom:16px; }
  button, a.btn {
    border:1px solid var(--border); background:#1f2937; color:var(--text);
    padding:9px 14px; border-radius:8px; font-size:13px; font-weight:600;
    cursor:pointer; text-decoration:none; display:inline-flex; align-items:center; gap:6px;
  }
  button.primary { background:#0284c7; border-color:#0284c7; color:#fff; }
  button:disabled { opacity:.5; cursor:not-allowed; }
  .two { display:grid; grid-template-columns: 1fr 1.4fr; gap:12px; }
  @media (max-width: 820px) { .two { grid-template-columns: 1fr; } }
  .qr-box { text-align:center; padding:12px; min-height:240px; display:flex; flex-direction:column; justify-content:center; align-items:center; }
  .qr-box img { max-width:100%; max-height:360px; border-radius:8px; border:1px solid var(--border); background:#fff; }
  pre { margin:0; max-height:360px; overflow:auto; font-size:12px; line-height:1.5; color:#cbd5e1; white-space:pre-wrap; word-break:break-all; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; }
  #toast { position:fixed; right:16px; bottom:16px; padding:10px 14px; border-radius:8px; background:#1e293b; border:1px solid #334155; font-size:13px; display:none; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>📈 A股逃顶指数自动更新控制台</h1>
      <div class="sub">定时策略：<span id="cron">-</span>（Asia/Shanghai）｜下次运行：<span id="nextRun">-</span></div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <span id="runBadge" class="badge">状态加载中</span>
      <span id="dyBadge" class="badge">抖音未知</span>
    </div>
  </header>

  <div class="grid">
    <div class="card"><div class="label">最新逃顶指数</div><div class="val" id="escVal">-</div><div class="sub" id="escSub">-</div></div>
    <div class="card"><div class="label">上证 / 沪深300</div><div class="val" id="idxVal">-</div><div class="sub" id="peVal">PE-TTM: -</div></div>
    <div class="card"><div class="label">中证全指成交额</div><div class="val" id="amtVal">-</div><div class="sub" id="marginVal">两融余额: -</div></div>
    <div class="card"><div class="label">抖音综合指数</div><div class="val" id="dyVal">-</div><div class="sub" id="dyDate">最新日期: -</div></div>
  </div>

  <div class="actions">
    <button class="primary" id="btnRun" onclick="callApi('/api/run',{dry_run:false,skip_douyin:false},'已触发全量更新')">立即执行全量更新</button>
    <button id="btnLogin" onclick="callApi('/api/login',{auto_sync_after_login:true},'已打开抖音扫码窗口')">打开抖音扫码登录</button>
    <button onclick="callApi('/api/test-push',null,'测试推送已发送')">测试 QQ 推送</button>
    <a class="btn" id="novncLink" href="#" target="_blank" rel="noopener">打开 noVNC 远程浏览器 ↗</a>
  </div>

  <div class="two">
    <div class="card">
      <div class="label">抖音扫码二维码 / 最近状态</div>
      <div class="qr-box" id="qrBox">
        <div class="sub">当前没有待扫码二维码</div>
      </div>
      <div class="sub" id="qrTime" style="text-align:center"></div>
    </div>
    <div class="card">
      <div class="label">实时日志（最近 80 条）</div>
      <pre id="logs">加载中...</pre>
    </div>
  </div>
</div>
<div id="toast"></div>
<script>
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.display = 'block';
  setTimeout(() => { t.style.display = 'none'; }, 3500);
}
async function callApi(path, body, okMsg) {
  try {
    const opts = { method: 'POST', headers: {'Content-Type':'application/json'} };
    if (body !== null) opts.body = JSON.stringify(body);
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { showToast('失败: ' + (data.detail || res.status)); return; }
    showToast(okMsg);
    refresh();
  } catch (e) { showToast('请求异常: ' + e); }
}
function fmtNum(v, d=2) { return (v===null||v===undefined||Number.isNaN(Number(v))) ? '-' : Number(v).toFixed(d); }
function fmtTr(v) { return (v===null||v===undefined||Number.isNaN(Number(v))) ? '-' : (Number(v)/1e12).toFixed(2)+' 万亿'; }
function fmtYiTr(v) { return (v===null||v===undefined||Number.isNaN(Number(v))) ? '-' : (Number(v)/1e4).toFixed(2)+' 万亿'; }
async function refresh() {
  try {
    const res = await fetch('/api/status', { cache: 'no-store' });
    const s = await res.json();
    document.getElementById('cron').textContent = s.cron_expression || '-';
    document.getElementById('nextRun').textContent = s.next_run || '-';
    document.getElementById('novncLink').href = s.novnc_url || '#';
    const rb = document.getElementById('runBadge');
    const busy = !!s.busy;
    document.getElementById('btnRun').disabled = busy;
    document.getElementById('btnLogin').disabled = busy;
    if (busy) {
      rb.className = 'badge warn';
      rb.textContent = '运行中: ' + (s.current_task || '');
    } else if (s.last_run && s.last_run.status === 'error') {
      rb.className = 'badge err';
      rb.textContent = '上次失败: ' + (s.last_run.stage || '');
    } else {
      rb.className = 'badge ok';
      rb.textContent = '空闲待命';
    }
    const db = document.getElementById('dyBadge');
    if (s.douyin_login_required) {
      db.className = 'badge warn'; db.textContent = '抖音需扫码登录';
    } else {
      db.className = 'badge ok'; db.textContent = '抖音会话正常';
    }
    const m = s.latest_summary || {};
    document.getElementById('escVal').textContent = fmtNum(m.escape_index, 1);
    document.getElementById('escSub').textContent = (m.escape_level || '-') + ' · ' + (m.latest_date || '-');
    document.getElementById('idxVal').textContent = fmtNum(m.shanghai_close, 0) + ' / ' + fmtNum(m.hs300_close, 0);
    document.getElementById('peVal').textContent = 'PE-TTM: ' + fmtNum(m.hs300_pe_ttm, 2);
    document.getElementById('amtVal').textContent = fmtTr(m.csi_turnover_amt);
    document.getElementById('marginVal').textContent = '两融余额: ' + fmtYiTr(m.margin_total);
    document.getElementById('dyVal').textContent = m.douyin_search ? Number(m.douyin_search).toLocaleString() : '-';
    document.getElementById('dyDate').textContent = '最新日期: ' + (m.douyin_latest_date || '-');
    const qrBox = document.getElementById('qrBox');
    const qrTime = document.getElementById('qrTime');
    if (s.qr_exists) {
      qrBox.innerHTML = '<img src="/qr.png?t=' + Date.now() + '" alt="抖音登录二维码">';
      qrTime.textContent = '更新时间: ' + (s.qr_updated_at || '') + '（用抖音 APP 扫码，或点上方 noVNC 直接操作）';
    } else {
      qrBox.innerHTML = '<div class="sub">当前没有待扫码二维码</div>';
      qrTime.textContent = s.last_run ? ('上次运行: ' + (s.last_run.finished_at || '') + ' · ' + (s.last_run.git_status || '')) : '';
    }
    const logs = (s.logs || []).slice().reverse().join('\n') || '暂无日志';
    document.getElementById('logs').textContent = logs;
  } catch (e) {}
}
refresh();
setInterval(refresh, 5000);
</script>
</body>
</html>
"""


@app.get("/", response_class=HTMLResponse)
def index() -> HTMLResponse:
    return HTMLResponse(DASHBOARD_HTML)
