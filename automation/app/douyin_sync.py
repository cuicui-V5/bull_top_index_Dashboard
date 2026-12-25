# -*- coding: utf-8 -*-
from __future__ import annotations

import csv
import logging
import os
import re
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Callable, Optional

from .config import Settings
from .notifier import QQNotifier

logger = logging.getLogger("automation.douyin")

SINGLETON_FILES = ("SingletonLock", "SingletonSocket", "SingletonCookie")


@dataclass
class MergeResult:
    added: int = 0
    total: int = 0
    latest_date: str = ""
    conflicts: list[str] = field(default_factory=list)


@dataclass
class DouyinSyncResult:
    status: str  # "ok" | "login_required" | "error"
    message: str = ""
    scraped_count: int = 0
    added: int = 0
    total: int = 0
    latest_date: str = ""
    conflicts: list[str] = field(default_factory=list)


def _build_tooltip_pattern(keyword: str = "a 股") -> re.Pattern[str]:
    kw_parts = [re.escape(part) for part in keyword.split() if part]
    kw_regex = r"\s*".join(kw_parts) if kw_parts else r"a\s*股"
    return re.compile(
        rf"(\d{{4}}-\d{{2}}-\d{{2}})[\s·]+关键词[\s·]+关键词综合指数[\s·]+{kw_regex}[\s·]+([\d,]+)",
        re.IGNORECASE,
    )


def parse_tooltip_text(text: str, keyword: str = "a 股") -> Optional[tuple[str, int]]:
    """解析抖音「关键词综合指数」tooltip 文本，返回 ('YYYYMMDD', int_value)。"""
    if not text:
        return None
    pattern = _build_tooltip_pattern(keyword)
    match = pattern.search(text)
    if not match:
        return None
    date_iso = match.group(1)
    value_raw = match.group(2).replace(",", "")
    try:
        datetime.strptime(date_iso, "%Y-%m-%d")
        val = int(value_raw)
    except ValueError:
        return None
    if val <= 0:
        return None
    return date_iso.replace("-", ""), val


def merge_douyin_csv(
    csv_path: Path,
    scraped: dict[str, int],
    today_yyyymmdd: Optional[str] = None,
) -> MergeResult:
    """幂等合并抖音综合指数 CSV，保持 UTF-8 BOM 与 CRLF 行尾。"""
    today_str = today_yyyymmdd or datetime.now().strftime("%Y%m%d")
    records: dict[str, int] = {}

    if csv_path.exists():
        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
            reader = csv.reader(f)
            for row in reader:
                if len(row) < 2:
                    continue
                d_raw = row[0].strip().replace("-", "")
                v_raw = row[1].strip().replace(",", "")
                if not re.fullmatch(r"\d{8}", d_raw):
                    continue
                try:
                    datetime.strptime(d_raw, "%Y%m%d")
                    val = int(round(float(v_raw)))
                except ValueError:
                    continue
                if val > 0:
                    records[d_raw] = val

    added = 0
    conflicts: list[str] = []
    for d_key, val in scraped.items():
        d_clean = str(d_key).strip().replace("-", "")
        if not re.fullmatch(r"\d{8}", d_clean):
            continue
        try:
            datetime.strptime(d_clean, "%Y%m%d")
        except ValueError:
            continue
        if d_clean > today_str:
            continue
        if not isinstance(val, (int, float)) or int(val) <= 0:
            continue
        ival = int(round(val))
        if d_clean in records:
            if records[d_clean] != ival:
                conflicts.append(f"{d_clean}: csv={records[d_clean]} vs web={ival}")
            continue
        records[d_clean] = ival
        added += 1

    sorted_dates = sorted(records.keys())
    latest_date = sorted_dates[-1] if sorted_dates else ""

    if added > 0 or not csv_path.exists():
        csv_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = csv_path.with_suffix(".csv.tmp")
        with tmp_path.open("w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f, lineterminator="\r\n")
            writer.writerow(["日期", "搜索量"])
            for d_clean in sorted_dates:
                writer.writerow([d_clean, records[d_clean]])
        os.replace(tmp_path, csv_path)

    return MergeResult(
        added=added,
        total=len(sorted_dates),
        latest_date=latest_date,
        conflicts=conflicts,
    )


def cleanup_chromium_locks(profile_dir: Path) -> None:
    profile_dir.mkdir(parents=True, exist_ok=True)
    for name in SINGLETON_FILES:
        target = profile_dir / name
        if target.exists() or target.is_symlink():
            try:
                target.unlink()
            except OSError:
                pass


class DouyinScraper:
    """使用 Playwright 持久化浏览器上下文抓取抖音创作者中心关键词综合指数。"""

    def __init__(
        self,
        settings: Settings,
        notifier: QQNotifier,
        on_state_change: Optional[Callable[[dict], None]] = None,
        log_fn: Optional[Callable[[str], None]] = None,
    ):
        self.settings = settings
        self.notifier = notifier
        self.on_state_change = on_state_change
        self.log_fn = log_fn or (lambda msg: logger.info("%s", msg))

    def _emit_state(self, **kwargs) -> None:
        if self.on_state_change:
            self.on_state_change(kwargs)

    def _is_logged_in(self, page) -> bool:
        try:
            body_text = page.locator("body").inner_text(timeout=3000)
        except Exception:
            return False
        if self._is_login_wall(page):
            return False
        if "关键词综合指数" in body_text:
            return True
        cur_url = (page.url or "").lower()
        if any(
            seg in cur_url
            for seg in ("/creator-micro/home", "/creator-micro/content", "/creator-micro/data")
        ):
            return True
        creator_markers = ("作品发布", "内容管理", "数据中心", "创作服务", "粉丝指数")
        return sum(1 for m in creator_markers if m in body_text) >= 2

    def _has_analysis_chart(self, page) -> bool:
        try:
            return "关键词综合指数" in page.locator("body").inner_text(timeout=3000)
        except Exception:
            return False

    def _ensure_analysis_page(self, page, timeout_s: int = 20) -> bool:
        if self._has_analysis_chart(page):
            return True
        self.log_fn("已登录创作者中心，正在跳转至算术指数分析页...")
        page.goto(self.settings.douyin_url, wait_until="domcontentloaded", timeout=30000)
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if self._has_analysis_chart(page):
                return True
            time.sleep(1.0)
        return self._has_analysis_chart(page)

    def _is_login_wall(self, page) -> bool:
        try:
            body_text = page.locator("body").inner_text(timeout=3000)
        except Exception:
            return False
        markers = ("扫码登录", "验证码登录", "密码登录", "如何扫码")
        return any(m in body_text for m in markers)

    def _wait_for_qr_ready(self, page, timeout_s: int = 12) -> None:
        """等待登录卡片中的二维码图片或 canvas 真正渲染完成。"""
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            try:
                ready = page.evaluate(
                    """() => {
                        const root = document.querySelector('article') || document.body;
                        const imgs = Array.from(root.querySelectorAll('img'));
                        for (const img of imgs) {
                            const r = img.getBoundingClientRect();
                            if (r.width >= 120 && r.height >= 120 && img.complete && img.naturalWidth >= 100) {
                                return true;
                            }
                        }
                        const canvases = Array.from(root.querySelectorAll('canvas'));
                        for (const c of canvases) {
                            const r = c.getBoundingClientRect();
                            if (r.width >= 120 && r.height >= 120) {
                                return true;
                            }
                        }
                        return false;
                    }"""
                )
                if ready:
                    time.sleep(1.0)
                    return
            except Exception:
                pass
            time.sleep(0.5)

    def _capture_qr(self, page, ensure_rendered: bool = False) -> None:
        self.settings.state_dir.mkdir(parents=True, exist_ok=True)
        tmp_path = self.settings.qr_image_path.with_name("qr.tmp.png")
        if ensure_rendered:
            self._wait_for_qr_ready(page, timeout_s=12)

        attempts = 3 if ensure_rendered else 1
        for attempt in range(attempts):
            saved = False
            cropped_left = False
            try:
                article = page.locator("article").first
                if article.count() > 0 and article.is_visible(timeout=1000):
                    box = article.bounding_box()
                    if box and box["width"] > 500 and box["height"] > 150:
                        clip = {
                            "x": box["x"],
                            "y": box["y"],
                            "width": box["width"] * 0.495,
                            "height": box["height"],
                        }
                        page.screenshot(path=str(tmp_path), type="png", clip=clip)
                        saved = True
                        cropped_left = True
                    elif box and box["width"] > 150 and box["height"] > 150:
                        article.screenshot(path=str(tmp_path), type="png")
                        saved = True
            except Exception:
                pass
            if not saved:
                page.screenshot(path=str(tmp_path), type="png", full_page=False)

            size = tmp_path.stat().st_size if tmp_path.exists() else 0
            # 真实二维码高熵点阵图片通常 > 20KB，未加载完成的白框约 8–12KB
            if not ensure_rendered or not cropped_left or size >= 18000 or attempt == attempts - 1:
                break
            self.log_fn(f"二维码图片偏小（{size} 字节），可能尚未渲染完成，2 秒后重截...")
            time.sleep(2.0)

        os.replace(tmp_path, self.settings.qr_image_path)

    def _clear_qr(self) -> None:
        if self.settings.qr_image_path.exists():
            try:
                self.settings.qr_image_path.unlink()
            except OSError:
                pass

    def _wait_for_page_state(self, page, timeout_s: int = 18) -> str:
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if self._is_logged_in(page):
                return "logged_in"
            if self._is_login_wall(page):
                return "login_required"
            time.sleep(1.0)
        return "unknown"

    def _dismiss_popups(self, page, rounds: int = 2, wait_between: float = 1.5) -> None:
        """关闭升级公告/新手引导等可能遮挡图表的弹窗（支持延迟弹窗二次复查）。"""
        for r in range(max(1, rounds)):
            clicked = False
            for label in ("确认", "知道了", "跳过", "我知道了"):
                try:
                    btn = page.get_by_role("button", name=label)
                    if btn.count() > 0 and btn.first.is_visible(timeout=500):
                        self.log_fn(f"检测到弹窗，自动点击「{label}」关闭")
                        btn.first.click(timeout=3000)
                        clicked = True
                        time.sleep(0.6)
                except Exception:
                    pass
            if not clicked and r < rounds - 1:
                time.sleep(wait_between)

    def _extract_composite_series(self, page) -> dict[str, int]:
        self._dismiss_popups(page, rounds=2, wait_between=1.5)
        heading = page.get_by_text("关键词综合指数", exact=True).first
        if heading.count() == 0:
            heading = page.get_by_text("关键词综合指数").first
        heading.scroll_into_view_if_needed(timeout=8000)
        time.sleep(1.2)

        # 查找包含关键词综合指数标题且含大 canvas 的卡片容器
        card = None
        canvas = None
        for ancestor in (
            heading.locator("xpath=ancestor::div[.//canvas][1]"),
            heading.locator("xpath=ancestor::div[.//canvas][2]"),
            heading.locator("xpath=ancestor::div[.//canvas][3]"),
        ):
            if ancestor.count() == 0:
                continue
            cand_canvases = ancestor.locator("canvas")
            count = cand_canvases.count()
            best_c = None
            best_area = 0.0
            for i in range(count):
                c = cand_canvases.nth(i)
                box = c.bounding_box()
                if not box:
                    continue
                if box["width"] > 400 and box["height"] > 150:
                    area = box["width"] * box["height"]
                    if area >= best_area:
                        best_area = area
                        best_c = c
            if best_c is not None:
                card = ancestor
                canvas = best_c
                break

        if canvas is None:
            all_canvases = page.locator("canvas")
            candidates = []
            for i in range(all_canvases.count()):
                c = all_canvases.nth(i)
                box = c.bounding_box()
                if box and box["width"] > 400 and box["height"] > 150:
                    candidates.append((box["y"], i, c))
            if not candidates:
                raise RuntimeError("未找到抖音关键词综合指数图表 canvas")
            candidates.sort(key=lambda item: item[0])
            canvas = candidates[-1][2]
            card = page.locator("body")

        canvas.scroll_into_view_if_needed(timeout=5000)
        time.sleep(0.5)
        box = canvas.bounding_box()
        if not box:
            raise RuntimeError("无法获取图表 canvas bounding_box")

        def sweep(y_ratio: float, steps: int) -> dict[str, int]:
            collected: dict[str, int] = {}
            x_start = box["x"] + 15
            x_end = box["x"] + box["width"] - 10
            y = box["y"] + box["height"] * y_ratio
            span = max(x_end - x_start, 1.0)
            for idx in range(steps + 1):
                x = x_start + span * (idx / steps)
                page.mouse.move(x, y)
                txt = card.inner_text(timeout=1500)
                parsed = parse_tooltip_text(txt, self.settings.douyin_keyword)
                if parsed:
                    collected[parsed[0]] = parsed[1]
            return collected

        data = sweep(0.50, 120)
        if len(data) < 20:
            self.log_fn(f"首次扫描仅获取 {len(data)} 条抖音数据，复查弹窗并加密重试...")
            self._dismiss_popups(page, rounds=1)
            data.update(sweep(0.42, 200))

        self.settings.state_dir.mkdir(parents=True, exist_ok=True)
        try:
            page.screenshot(path=str(self.settings.last_scrape_path), type="png", full_page=False)
        except Exception:
            pass

        return data

    def sync(
        self,
        wait_seconds: Optional[int] = None,
        send_login_alert: bool = True,
        login_only: bool = False,
        dry_run: bool = False,
    ) -> DouyinSyncResult:
        from playwright.sync_api import sync_playwright

        effective_wait = (
            self.settings.douyin_login_wait_seconds
            if wait_seconds is None
            else max(0, int(wait_seconds))
        )
        cleanup_chromium_locks(self.settings.profile_dir)

        try:
            with sync_playwright() as p:
                context = p.chromium.launch_persistent_context(
                    user_data_dir=str(self.settings.profile_dir),
                    headless=False,
                    viewport={"width": 1280, "height": 900},
                    locale="zh-CN",
                    timezone_id="Asia/Shanghai",
                    args=[
                        "--no-sandbox",
                        "--disable-dev-shm-usage",
                        "--disable-blink-features=AutomationControlled",
                        "--window-position=0,0",
                        "--window-size=1280,900",
                    ],
                )
                try:
                    page = context.pages[0] if context.pages else context.new_page()
                    self.log_fn("正在打开抖音创作者中心算术指数页面...")
                    page.goto(self.settings.douyin_url, wait_until="domcontentloaded", timeout=30000)

                    state = self._wait_for_page_state(page, timeout_s=20)
                    if state != "logged_in":
                        self.log_fn("检测到抖音需要扫码登录，正在等待二维码渲染并截取...")
                        self._capture_qr(page, ensure_rendered=True)
                        self._emit_state(
                            douyin_login_required=True,
                            qr_updated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                        )
                        if send_login_alert:
                            push_res = self.notifier.notify_login_required(effective_wait)
                            self.log_fn(f"已发送 QQ 扫码提醒: success={push_res.get('success')}")

                        if effective_wait <= 0:
                            return DouyinSyncResult(
                                status="login_required",
                                message="抖音登录已失效，未等待扫码",
                            )

                        self.log_fn(f"等待用户扫码登录抖音（最长 {effective_wait} 秒）...")
                        deadline = time.monotonic() + effective_wait
                        last_qr_refresh = time.monotonic()
                        logged_in = False
                        while time.monotonic() < deadline:
                            time.sleep(3.0)
                            if self._is_logged_in(page):
                                logged_in = True
                                break
                            if time.monotonic() - last_qr_refresh >= 15:
                                try:
                                    self._capture_qr(page)
                                    self._emit_state(
                                        douyin_login_required=True,
                                        qr_updated_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                                    )
                                except Exception:
                                    pass
                                last_qr_refresh = time.monotonic()

                        if not logged_in:
                            return DouyinSyncResult(
                                status="login_required",
                                message=f"等待扫码超时（{effective_wait}s），请稍后在控制台重试",
                            )

                        self._clear_qr()
                        self._emit_state(douyin_login_required=False, qr_updated_at=None)
                        self.log_fn("检测到抖音登录成功！")
                        self.notifier.notify_login_restored()

                    self._clear_qr()
                    self._emit_state(douyin_login_required=False, qr_updated_at=None)

                    if login_only:
                        return DouyinSyncResult(status="ok", message="抖音登录已确认有效")

                    if not self._ensure_analysis_page(page, timeout_s=25):
                        return DouyinSyncResult(
                            status="error",
                            message="已登录创作者中心，但未能打开算术指数分析页",
                        )

                    time.sleep(2.5)
                    self.log_fn("正在扫描「关键词综合指数」图表数据...")
                    scraped = self._extract_composite_series(page)
                    if not scraped:
                        return DouyinSyncResult(
                            status="error",
                            message="未能从图表提取到任何抖音综合指数数据",
                        )

                    self.log_fn(f"从网页提取到 {len(scraped)} 天抖音综合指数")
                    if dry_run:
                        sorted_keys = sorted(scraped.keys())
                        return DouyinSyncResult(
                            status="ok",
                            message=f"DRY-RUN 提取 {len(scraped)} 天（未写入 CSV）",
                            scraped_count=len(scraped),
                            added=0,
                            total=len(scraped),
                            latest_date=sorted_keys[-1],
                        )

                    merge_res = merge_douyin_csv(self.settings.douyin_csv_path, scraped)
                    if merge_res.conflicts:
                        self.log_fn(
                            f"抖音历史值有 {len(merge_res.conflicts)} 条差异（已保留原 CSV 值）: "
                            + "; ".join(merge_res.conflicts[:5])
                        )
                    return DouyinSyncResult(
                        status="ok",
                        message=f"同步完成，新增 {merge_res.added} 天（总计 {merge_res.total} 天）",
                        scraped_count=len(scraped),
                        added=merge_res.added,
                        total=merge_res.total,
                        latest_date=merge_res.latest_date,
                        conflicts=merge_res.conflicts,
                    )
                finally:
                    context.close()
        except Exception as exc:
            logger.exception("抖音指数同步异常")
            return DouyinSyncResult(status="error", message=str(exc))
