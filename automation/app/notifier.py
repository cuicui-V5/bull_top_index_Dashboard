# -*- coding: utf-8 -*-
from __future__ import annotations

import base64
import logging
from typing import Any, Optional

import httpx

from .config import Settings

logger = logging.getLogger("automation.notifier")


def _fmt_num(val: Any, digits: int = 2) -> str:
    try:
        if val is None or val == "":
            return "N/A"
        return f"{float(val):.{digits}f}"
    except (TypeError, ValueError):
        return str(val)


def _fmt_trillion(val: Any) -> str:
    try:
        if val is None or val == "":
            return "N/A"
        f = float(val)
        return f"{f / 1e12:.2f} 万亿"
    except (TypeError, ValueError):
        return str(val)


def _fmt_yi_to_trillion(val: Any) -> str:
    try:
        if val is None or val == "":
            return "N/A"
        f = float(val)
        return f"{f / 1e4:.2f} 万亿"
    except (TypeError, ValueError):
        return str(val)


def _fmt_int(val: Any) -> str:
    try:
        if val is None or val == "":
            return "N/A"
        return f"{int(round(float(val))):,}"
    except (TypeError, ValueError):
        return str(val)


class QQNotifier:
    """QQ 个人告警推送客户端 (POST /api/push)"""

    def __init__(self, settings: Settings, client: Optional[httpx.Client] = None):
        self.settings = settings
        self._external_client = client

    def _post(self, payload: dict[str, Any]) -> httpx.Response:
        headers = {
            "Authorization": f"Bearer {self.settings.qq_push_token}",
            "Content-Type": "application/json",
        }
        if self._external_client is not None:
            return self._external_client.post(
                self.settings.qq_push_url,
                headers=headers,
                json=payload,
                timeout=15.0,
            )
        with httpx.Client(timeout=15.0) as client:
            return client.post(
                self.settings.qq_push_url,
                headers=headers,
                json=payload,
            )

    def send(
        self,
        title: str,
        content: str,
        level: str = "info",
        media_url: Optional[str] = None,
        media_base64: Optional[str] = None,
        markdown: Optional[bool] = None,
    ) -> dict[str, Any]:
        if not self.settings.qq_push_url or not self.settings.qq_push_token:
            logger.warning("未配置 QQ_PUSH_URL 或 QQ_PUSH_TOKEN，跳过推送")
            return {"success": False, "skipped": True, "detail": "未配置 QQ 推送参数"}

        payload: dict[str, Any] = {
            "level": level,
            "title": title,
            "content": content,
        }
        if markdown is not None:
            payload["markdown"] = bool(markdown)
        clean_b64 = (media_base64 or "").strip()
        clean_media = (media_url or "").strip()
        if clean_b64:
            payload["media_base64"] = clean_b64
        elif clean_media.startswith(("http://", "https://")):
            payload["media_url"] = clean_media

        try:
            resp = self._post(payload)
            if resp.status_code == 502 and ("media_base64" in payload or "media_url" in payload):
                logger.warning("带图片推送返回 502，尝试降级为纯文本重发: %s", resp.text[:200])
                payload.pop("media_base64", None)
                payload.pop("media_url", None)
                resp = self._post(payload)

            data: dict[str, Any]
            try:
                data = resp.json()
            except ValueError:
                data = {"detail": resp.text[:300]}

            if resp.status_code == 200 and data.get("success"):
                return data

            return {
                "success": False,
                "status_code": resp.status_code,
                "detail": data.get("detail") or f"HTTP {resp.status_code}",
            }
        except Exception as exc:
            logger.exception("QQ 推送请求异常")
            return {"success": False, "detail": str(exc)}

    def notify_login_required(self, wait_seconds: int) -> dict[str, Any]:
        media_base64 = None
        media_url = None
        qr_path = self.settings.qr_image_path
        if qr_path.exists():
            try:
                raw_bytes = qr_path.read_bytes()
                if raw_bytes:
                    encoded = base64.b64encode(raw_bytes).decode("ascii")
                    media_base64 = f"data:image/png;base64,{encoded}"
            except OSError as exc:
                logger.warning("读取本地二维码失败，尝试回退 media_url: %s", exc)

        if not media_base64 and self.settings.public_base_url:
            import time

            media_url = f"{self.settings.public_base_url}/qr.png?t={int(time.time())}"

        wait_hint = (
            f"服务将在线等待扫码 {wait_seconds} 秒，扫码成功后自动继续更新。"
            if wait_seconds > 0
            else "本次跳过等待，A股行情仍正常更新；你可随时打开控制台扫码补录。"
        )
        qr_hint = (
            "可直接用抖音 APP 扫描下方二维码登录："
            if media_base64
            else "请打开控制台查看二维码："
        )
        content = "\n".join(
            [
                "抖音创作者中心登录态已失效，请重新扫码。",
                "",
                f"> {qr_hint}",
                "",
                f"- **控制台**: [{self.settings.console_url}]({self.settings.console_url})",
                f"- **noVNC 远程浏览器**: [{self.settings.novnc_url}]({self.settings.novnc_url})",
                "",
                wait_hint,
            ]
        )
        return self.send(
            title="抖音指数登录已失效",
            content=content,
            level="warning",
            media_url=media_url,
            media_base64=media_base64,
            markdown=True,
        )

    def notify_login_restored(self) -> dict[str, Any]:
        content = "\n".join(
            [
                "扫码登录成功，正在自动同步抖音综合指数并更新逃顶指数。",
                "",
                f"- **控制台**: [{self.settings.console_url}]({self.settings.console_url})",
            ]
        )
        return self.send(
            title="抖音登录已恢复",
            content=content,
            level="success",
            markdown=True,
        )

    def notify_daily_summary(self, summary: dict[str, Any]) -> dict[str, Any]:
        douyin_status = summary.get("douyin_status", "unknown")
        level = "warning" if douyin_status == "login_required" else "success"
        douyin_note = (
            f"**{_fmt_int(summary.get('douyin_search'))}**（最新 {summary.get('douyin_latest_date', 'N/A')}）"
        )
        if douyin_status == "login_required":
            douyin_note += " ⚠️待扫码"

        escape_val = _fmt_num(summary.get("escape_index"), 2)
        escape_lvl = summary.get("escape_level", "N/A")

        lines = [
            f"> 日期：{summary.get('latest_date', 'N/A')} · **逃顶指数 {escape_val} / 100（{escape_lvl}）**",
            "",
        ]
        macro_score = summary.get("macro_score")
        micro_z = summary.get("micro_z")
        dir_gate = summary.get("dir_gate")
        if macro_score is not None or micro_z is not None or dir_gate is not None:
            gate_pct = f"{float(dir_gate) * 100:.0f}%" if dir_gate is not None else "N/A"
            micro_str = f"{float(micro_z):+.2f}σ" if micro_z is not None else "N/A"
            lines.append(
                f"- **双层拆解**: 大周期水位 **{_fmt_num(macro_score, 1)}** | 短期拥挤 **{micro_str}** | 方向门控 **{gate_pct}**"
            )

        lines.extend(
            [
                f"- **指数收盘**: 上证 **{_fmt_num(summary.get('shanghai_close'))}** | 沪深300 **{_fmt_num(summary.get('hs300_close'))}**",
                f"- **估值指标**: PE-TTM **{_fmt_num(summary.get('hs300_pe_ttm'))}**"
                + (
                    f" | ERP **{_fmt_num(summary.get('erp_pct'))}%**"
                    if summary.get("erp_pct") is not None
                    else ""
                ),
                f"- **量能杠杆**: 成交额 **{_fmt_trillion(summary.get('csi_turnover_amt'))}** | 融资余额 **{_fmt_yi_to_trillion(summary.get('margin_total'))}**",
                f"- **抖音综合指数**: {douyin_note}",
            ]
        )
        if summary.get("douyin_added"):
            lines.append(f"- **本次补全抖音**: +{summary['douyin_added']} 天")

        lines.extend(
            [
                "***",
                f"- **Git 推送**: {summary.get('git_status', 'N/A')}",
                "- **在线看板**: [bull-top-index.cuijunyu.win](https://bull-top-index.cuijunyu.win)",
            ]
        )
        if summary.get("dry_run"):
            lines.append("- *模式: DRY-RUN（未修改仓库或推送）*")

        return self.send(
            title="A股逃顶指数日报",
            content="\n".join(lines),
            level=level,
            markdown=True,
        )

    def notify_error(self, stage: str, detail: str) -> dict[str, Any]:
        content = "\n".join(
            [
                f"- **阶段**: {stage}",
                f"> {detail[:500]}",
                "",
                f"- **控制台**: [{self.settings.console_url}]({self.settings.console_url})",
            ]
        )
        return self.send(
            title="逃顶指数更新异常",
            content=content,
            level="error",
            markdown=True,
        )
