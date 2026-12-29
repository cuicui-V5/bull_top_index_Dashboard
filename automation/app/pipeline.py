# -*- coding: utf-8 -*-
from __future__ import annotations

import csv
import json
import logging
import math
import os
import subprocess
import sys
import threading
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from .config import Settings
from .douyin_sync import DouyinScraper, DouyinSyncResult
from .notifier import QQNotifier

logger = logging.getLogger("automation.pipeline")

REQUIRED_COLUMNS = (
    "日期",
    "hs300_close",
    "shanghai_close",
    "escape_index_0_100",
    "escape_level",
    "douyin_search",
    "hs300_pe_ttm",
    "margin_total",
)


def _to_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def csv_to_compact_json(csv_path: Path, json_path: Path) -> dict[str, Any]:
    """将逃顶指数.csv 转换为与前端/serverHttps.js 一致的紧凑列式 JSON。"""
    with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
        reader = csv.reader(f)
        rows = list(reader)
    if len(rows) < 2:
        raise ValueError(f"CSV 数据为空或缺少数据行: {csv_path}")

    columns = [col.replace("\ufeff", "").strip() for col in rows[0]]
    data = [row for row in rows[1:] if len(row) == len(columns)]

    payload = {
        "status": "success",
        "columns": columns,
        "data": data,
        "count": len(data),
    }

    json_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = json_path.with_suffix(".json.tmp")
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    tmp_path.write_text(serialized, encoding="utf-8")
    os.replace(tmp_path, json_path)
    return payload


def extract_latest_summary(payload: dict[str, Any]) -> dict[str, Any]:
    columns = payload.get("columns", [])
    rows = payload.get("data", [])
    if not columns or not rows:
        return {}
    last = rows[-1]
    idx = {col: i for i, col in enumerate(columns)}

    def get(col: str) -> Any:
        i = idx.get(col)
        if i is None or i >= len(last):
            return None
        return last[i]

    return {
        "latest_date": get("日期"),
        "count": len(rows),
        "escape_index": _to_float(get("escape_index_0_100")),
        "escape_level": get("escape_level"),
        "hs300_close": _to_float(get("hs300_close")),
        "shanghai_close": _to_float(get("shanghai_close")),
        "hs300_pe_ttm": _to_float(get("hs300_pe_ttm")),
        "erp_pct": _to_float(get("erp_pct")),
        "csi_turnover_amt": _to_float(get("csi_turnover_amt")),
        "margin_total": _to_float(get("margin_total")),
        "douyin_search": _to_float(get("douyin_search")),
        "macro_score": _to_float(get("macro_score")),
        "micro_z": _to_float(get("micro_z")),
        "dir_gate": _to_float(get("dir_gate")),
    }


def validate_dataset(
    payload: dict[str, Any],
    previous_latest_date: Optional[str] = None,
    min_rows: int = 5000,
) -> list[str]:
    """数据质量校验门禁，返回错误列表（为空表示校验通过）。"""
    errors: list[str] = []
    columns = payload.get("columns")
    data = payload.get("data")
    count = payload.get("count", 0)

    if not isinstance(columns, list) or not isinstance(data, list):
        return ["JSON 缺少 columns 或 data 数组"]

    if any("\ufeff" in str(c) for c in columns):
        errors.append("列名包含未清除的 BOM 字符")

    missing = [col for col in REQUIRED_COLUMNS if col not in columns]
    if missing:
        errors.append(f"缺少必需列: {', '.join(missing)}")
        return errors

    if count < min_rows or len(data) < min_rows:
        errors.append(f"记录总数过少: {len(data)} < {min_rows}")
        return errors

    col_idx = {col: i for i, col in enumerate(columns)}
    date_i = col_idx["日期"]
    prev_date = ""
    for row_num, row in enumerate(data):
        d = str(row[date_i]).strip()
        if not d:
            errors.append(f"第 {row_num} 行日期为空")
            break
        if prev_date and d <= prev_date:
            errors.append(f"日期未严格递增: {prev_date} -> {d} (行 {row_num})")
            break
        prev_date = d

    latest_date = str(data[-1][date_i]).strip()
    if previous_latest_date and latest_date < previous_latest_date:
        errors.append(f"最新日期发生回退: {latest_date} < {previous_latest_date}")

    last = data[-1]
    esc = _to_float(last[col_idx["escape_index_0_100"]])
    if esc is None or not (0.0 <= esc <= 100.0):
        errors.append(f"最新逃顶指数非法: {last[col_idx['escape_index_0_100']]}")

    sh_close = _to_float(last[col_idx["shanghai_close"]])
    if sh_close is None or sh_close <= 1000:
        errors.append(f"最新上证指数异常: {last[col_idx['shanghai_close']]}")

    hs_close = _to_float(last[col_idx["hs300_close"]])
    if hs_close is None or hs_close <= 1000:
        errors.append(f"最新沪深300异常: {last[col_idx['hs300_close']]}")

    dy = _to_float(last[col_idx["douyin_search"]])
    if dy is None or dy <= 0:
        errors.append(f"最新抖音指数异常: {last[col_idx['douyin_search']]}")

    return errors


def _read_existing_latest_date(json_path: Path) -> Optional[str]:
    if not json_path.exists():
        return None
    try:
        payload = json.loads(json_path.read_text(encoding="utf-8"))
        cols = payload.get("columns", [])
        rows = payload.get("data", [])
        if "日期" in cols and rows:
            return str(rows[-1][cols.index("日期")]).strip()
    except Exception:
        return None
    return None


def _read_douyin_latest_date(csv_path: Path) -> str:
    if not csv_path.exists():
        return "N/A"
    try:
        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))
        for row in reversed(rows[1:]):
            if row and row[0].strip():
                d = row[0].strip()
                if len(d) == 8 and d.isdigit():
                    return f"{d[:4]}-{d[4:6]}-{d[6:8]}"
                return d
    except Exception:
        pass
    return "N/A"


class UpdatePipeline:
    def __init__(self, settings: Settings, notifier: QQNotifier):
        self.settings = settings
        self.notifier = notifier
        self._lock = threading.Lock()
        self._state_lock = threading.Lock()
        self._state: dict[str, Any] = self._load_state()
        self._bootstrap_summary()

    def _now(self) -> str:
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    def _load_state(self) -> dict[str, Any]:
        default_state: dict[str, Any] = {
            "busy": False,
            "current_task": None,
            "douyin_login_required": False,
            "qr_updated_at": None,
            "last_run": None,
            "latest_summary": {},
            "logs": [],
        }
        if self.settings.status_path.exists():
            try:
                loaded = json.loads(self.settings.status_path.read_text(encoding="utf-8"))
                default_state.update(loaded)
                default_state["busy"] = False
                default_state["current_task"] = None
            except Exception:
                pass
        return default_state

    def _bootstrap_summary(self) -> None:
        if not self._state.get("latest_summary") and self.settings.dashboard_json_path.exists():
            try:
                payload = json.loads(self.settings.dashboard_json_path.read_text(encoding="utf-8"))
                summary = extract_latest_summary(payload)
                summary["douyin_latest_date"] = _read_douyin_latest_date(
                    self.settings.douyin_csv_path
                )
                self._state["latest_summary"] = summary
            except Exception:
                pass

    def _save_state(self) -> None:
        self.settings.state_dir.mkdir(parents=True, exist_ok=True)
        tmp = self.settings.status_path.with_suffix(".json.tmp")
        tmp.write_text(
            json.dumps(self._state, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        os.replace(tmp, self.settings.status_path)

    def _update_state(self, updates: dict[str, Any]) -> None:
        with self._state_lock:
            self._state.update(updates)
            self._save_state()

    def log(self, message: str) -> None:
        entry = f"[{self._now()}] {message}"
        logger.info("%s", message)
        with self._state_lock:
            logs = list(self._state.get("logs", []))
            logs.append(entry)
            self._state["logs"] = logs[-80:]
            self._save_state()

    def get_status(self) -> dict[str, Any]:
        with self._state_lock:
            data = dict(self._state)
        data["qr_exists"] = self.settings.qr_image_path.exists()
        data["last_scrape_exists"] = self.settings.last_scrape_path.exists()
        data["console_url"] = self.settings.console_url
        data["novnc_url"] = self.settings.novnc_url
        data["cron_expression"] = self.settings.cron_expression
        data["git_auto_push"] = self.settings.git_auto_push
        return data

    def is_busy(self) -> bool:
        return self._lock.locked()

    def _run_cmd(
        self,
        cmd: list[str],
        cwd: Path,
        timeout: int = 300,
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            cmd,
            cwd=str(cwd),
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
        )

    def _git_pull(self) -> None:
        res = self._run_cmd(
            ["git", "pull", "--rebase", "origin", self.settings.git_branch],
            cwd=self.settings.repo_dir,
            timeout=60,
        )
        if res.returncode != 0:
            raise RuntimeError(f"git pull 失败: {(res.stderr or res.stdout).strip()}")
        self.log("git pull --rebase 完成")

    def _git_commit_and_push(self, latest_date: str) -> str:
        status = self._run_cmd(
            [
                "git",
                "status",
                "--porcelain",
                "bullTopServer/data",
                "bullTopDashboard/public/data/data.json",
            ],
            cwd=self.settings.repo_dir,
            timeout=30,
        )
        if status.returncode != 0:
            raise RuntimeError(f"git status 失败: {status.stderr.strip()}")
        if not status.stdout.strip():
            self.log("仓库数据无新增变更，跳过 commit/push")
            return "无变更"

        add_res = self._run_cmd(
            [
                "git",
                "add",
                "bullTopServer/data",
                "bullTopDashboard/public/data/data.json",
            ],
            cwd=self.settings.repo_dir,
            timeout=30,
        )
        if add_res.returncode != 0:
            raise RuntimeError(f"git add 失败: {add_res.stderr.strip()}")

        commit_msg = f"chore(data): 自动更新全市场与逃顶指数至 {latest_date}"
        commit_res = self._run_cmd(
            ["git", "commit", "-m", commit_msg],
            cwd=self.settings.repo_dir,
            timeout=30,
        )
        if commit_res.returncode != 0:
            raise RuntimeError(f"git commit 失败: {(commit_res.stderr or commit_res.stdout).strip()}")

        push_res = self._run_cmd(
            ["git", "push", "origin", self.settings.git_branch],
            cwd=self.settings.repo_dir,
            timeout=60,
        )
        if push_res.returncode != 0:
            raise RuntimeError(f"git push 失败: {(push_res.stderr or push_res.stdout).strip()}")

        self.log(f"已推送到 origin/{self.settings.git_branch}，Vercel 将自动构建")
        return f"已推送 ({self.settings.git_branch})"

    def run_update(
        self,
        dry_run: bool = False,
        skip_douyin: bool = False,
        wait_for_login: Optional[int] = None,
        trigger: str = "manual",
    ) -> dict[str, Any]:
        if not self._lock.acquire(blocking=False):
            return {"status": "busy", "message": "已有任务正在运行"}

        started_at = self._now()
        self._update_state({"busy": True, "current_task": f"update ({trigger})"})
        self.log(
            f"=== 开始更新任务 (trigger={trigger}, dry_run={dry_run}, skip_douyin={skip_douyin}) ==="
        )
        stage = "init"
        douyin_res = DouyinSyncResult(status="skipped", message="已跳过")

        try:
            if not dry_run and (self.settings.repo_dir / ".git").exists():
                stage = "git_pull"
                self._git_pull()

            previous_latest_date = _read_existing_latest_date(self.settings.dashboard_json_path)

            if not skip_douyin:
                stage = "douyin_sync"
                scraper = DouyinScraper(
                    settings=self.settings,
                    notifier=self.notifier,
                    on_state_change=self._update_state,
                    log_fn=self.log,
                )
                douyin_res = scraper.sync(
                    wait_seconds=wait_for_login,
                    send_login_alert=True,
                    dry_run=dry_run,
                )
                self.log(f"抖音指数结果: [{douyin_res.status}] {douyin_res.message}")

            stage = "calculator"
            self.log("正在运行逃顶指数计算器 (--force-refresh)...")
            calc_cmd = [
                sys.executable,
                "complete_bull_top_escape_calculator.py",
                "--force-refresh",
            ]
            calc_res = self._run_cmd(calc_cmd, cwd=self.settings.calculator_dir, timeout=300)
            if calc_res.stdout:
                tail = [line for line in calc_res.stdout.splitlines() if line.strip()][-6:]
                for line in tail:
                    self.log(f"[calc] {line}")
            if calc_res.returncode != 0:
                raise RuntimeError(
                    f"计算器退出码 {calc_res.returncode}: {(calc_res.stderr or calc_res.stdout)[-500:]}"
                )

            stage = "json_convert_and_validate"
            if dry_run:
                out_json = self.settings.state_dir / "dry_run_data.json"
            else:
                out_json = self.settings.dashboard_json_path.with_suffix(".json.staging")

            payload = csv_to_compact_json(self.settings.escape_csv_path, out_json)
            validation_errors = validate_dataset(
                payload,
                previous_latest_date=previous_latest_date,
            )
            if validation_errors:
                if not dry_run and out_json.exists():
                    out_json.unlink(missing_ok=True)
                raise RuntimeError("数据校验未通过: " + "; ".join(validation_errors))

            if not dry_run:
                os.replace(out_json, self.settings.dashboard_json_path)
            self.log(f"紧凑 JSON 校验通过（共 {payload['count']} 条）")

            summary = extract_latest_summary(payload)
            summary["douyin_status"] = douyin_res.status
            summary["douyin_added"] = douyin_res.added
            summary["douyin_latest_date"] = _read_douyin_latest_date(self.settings.douyin_csv_path)
            summary["dry_run"] = dry_run

            git_status = "跳过 (DRY-RUN)"
            if not dry_run:
                if self.settings.git_auto_push:
                    stage = "git_push"
                    git_status = self._git_commit_and_push(str(summary.get("latest_date", "")))
                else:
                    git_status = "已禁用自动推送"
            summary["git_status"] = git_status

            last_run = {
                "started_at": started_at,
                "finished_at": self._now(),
                "trigger": trigger,
                "dry_run": dry_run,
                "status": "success",
                "douyin_status": douyin_res.status,
                "douyin_message": douyin_res.message,
                "git_status": git_status,
                "message": "更新完成",
            }
            self._update_state({"last_run": last_run, "latest_summary": summary})

            should_notify = (
                trigger == "manual"
                or dry_run
                or git_status.startswith("已推送")
                or douyin_res.status == "login_required"
                or self.settings.notify_on_no_change
            )
            if should_notify:
                push_res = self.notifier.notify_daily_summary(summary)
                self.log(f"日报 QQ 推送: success={push_res.get('success')}")

            self.log("=== 更新任务完成 ===")
            return last_run
        except Exception as exc:
            err_msg = str(exc)
            self.log(f"任务在 [{stage}] 阶段失败: {err_msg}")
            last_run = {
                "started_at": started_at,
                "finished_at": self._now(),
                "trigger": trigger,
                "dry_run": dry_run,
                "status": "error",
                "stage": stage,
                "message": err_msg,
            }
            self._update_state({"last_run": last_run})
            self.notifier.notify_error(stage, err_msg)
            return last_run
        finally:
            self._update_state({"busy": False, "current_task": None})
            self._lock.release()

    def start_login_session(
        self,
        wait_seconds: Optional[int] = None,
        auto_sync_after_login: bool = True,
    ) -> dict[str, Any]:
        if not self._lock.acquire(blocking=False):
            return {"status": "busy", "message": "已有任务正在运行"}

        self._update_state({"busy": True, "current_task": "douyin_login"})
        self.log("=== 打开抖音扫码登录会话 ===")
        need_followup_sync = False
        try:
            scraper = DouyinScraper(
                settings=self.settings,
                notifier=self.notifier,
                on_state_change=self._update_state,
                log_fn=self.log,
            )
            res = scraper.sync(
                wait_seconds=wait_seconds,
                send_login_alert=True,
                login_only=True,
                dry_run=False,
            )
            self.log(f"抖音登录会话结束: [{res.status}] {res.message}")
            if res.status == "ok" and auto_sync_after_login:
                need_followup_sync = True
            return {"status": res.status, "message": res.message}
        finally:
            self._update_state({"busy": False, "current_task": None})
            self._lock.release()
            if need_followup_sync:
                self.log("抖音登录已确认，自动触发一次全量更新...")
                self.run_update(dry_run=False, skip_douyin=False, trigger="post_login")
