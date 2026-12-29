# -*- coding: utf-8 -*-
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import httpx

AUTOMATION_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = AUTOMATION_DIR.parent
if str(AUTOMATION_DIR) not in sys.path:
    sys.path.insert(0, str(AUTOMATION_DIR))

from app.config import Settings
from app.douyin_sync import merge_douyin_csv, parse_tooltip_text
from app.notifier import QQNotifier
from app.pipeline import csv_to_compact_json, validate_dataset


def _make_settings(tmp_path: Path, **overrides) -> Settings:
    defaults = dict(
        repo_dir=tmp_path,
        profile_dir=tmp_path / "profile",
        state_dir=tmp_path / "state",
        qq_push_url="http://mock.local:8090/api/push",
        qq_push_token="secret-token",
        lan_host="192.168.2.250",
        web_port=8095,
        novnc_port=6080,
        public_base_url="",
        cron_expression="30 20 * * 1-5",
        douyin_url="https://creator.douyin.com/example",
        douyin_keyword="a 股",
        douyin_login_wait_seconds=60,
        git_auto_push=False,
        git_branch="master",
        git_author_name="test",
        git_author_email="test@example.com",
        notify_on_no_change=False,
    )
    defaults.update(overrides)
    return Settings(**defaults)


def test_parse_tooltip_text_variants():
    t1 = (
        "关键词综合指数\n"
        "2026-12-24\n"
        "  关键词\n"
        "  关键词综合指数\n"
        "  a 股\n"
        "  98,777"
    )
    assert parse_tooltip_text(t1, "a 股") == ("20261224", 98777)

    t2 = "2026-05-11 · 关键词 · 关键词综合指数 · a 股 · 95,088"
    assert parse_tooltip_text(t2, "a 股") == ("20260511", 95088)

    t3 = "2026-12-24 · 关键词 · 关键词搜索指数 · a 股 · 350,000"
    assert parse_tooltip_text(t3, "a 股") is None

    assert parse_tooltip_text("无效文本", "a 股") is None


def test_merge_douyin_csv_preserves_bom_crlf_and_idempotency(tmp_path: Path):
    csv_path = tmp_path / "抖音搜索指数.csv"
    csv_path.write_bytes("日期,搜索量\r\n20261222,128308\r\n20261223,117336\r\n".encode("utf-8-sig"))

    # 追加 1 条新记录 + 1 条重叠冲突 + 1 条未来日期 + 1 条非法 0 值
    res = merge_douyin_csv(
        csv_path,
        {
            "20261223": 999999,
            "20261224": 98777,
            "20990101": 12345,
            "20261221": 0,
            "bad-date": 100,
        },
        today_yyyymmdd="20261225",
    )
    assert res.added == 1
    assert res.total == 3
    assert res.latest_date == "20261224"
    assert len(res.conflicts) == 1
    assert "20261223" in res.conflicts[0]

    raw = csv_path.read_bytes()
    assert raw.startswith(b"\xef\xbb\xbf")
    text = raw.decode("utf-8-sig")
    assert "\r\n" in text
    assert "20261223,117336\r\n" in text
    assert "20261224,98777\r\n" in text
    assert "20990101" not in text

    # 二次合并完全幂等
    res2 = merge_douyin_csv(
        csv_path,
        {"20261224": 98777},
        today_yyyymmdd="20261225",
    )
    assert res2.added == 0
    assert res2.total == 3


def test_csv_to_compact_json_and_validate_real_dataset(tmp_path: Path):
    real_csv = REPO_ROOT / "bullTopServer" / "data" / "逃顶指数.csv"
    out_json = tmp_path / "data.json"
    payload = csv_to_compact_json(real_csv, out_json)

    assert payload["status"] == "success"
    assert payload["count"] == len(payload["data"])
    assert validate_dataset(payload) == []

    # 文件本身紧凑无缩进且列名无 BOM
    raw_text = out_json.read_text(encoding="utf-8")
    assert "\n" not in raw_text
    loaded = json.loads(raw_text)
    assert loaded["columns"][0] == "日期"

    # 拦截日期回退
    latest_date = payload["data"][-1][0]
    errs_regressed = validate_dataset(payload, previous_latest_date="2099-01-01")
    assert any("回退" in e for e in errs_regressed)

    # 拦截记录截断
    truncated = copy.deepcopy(payload)
    truncated["data"] = truncated["data"][:100]
    truncated["count"] = 100
    assert any("过少" in e for e in validate_dataset(truncated))

    # 拦截 NaN / 非法逃顶指数
    bad_val = copy.deepcopy(payload)
    esc_idx = bad_val["columns"].index("escape_index_0_100")
    bad_val["data"][-1][esc_idx] = "NaN"
    assert any("非法" in e for e in validate_dataset(bad_val, previous_latest_date=latest_date))


def test_qq_notifier_auth_and_502_fallback(tmp_path: Path):
    settings = _make_settings(tmp_path)
    calls: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer secret-token"
        body = json.loads(request.content.decode("utf-8"))
        calls.append(body)
        if "media_url" in body:
            return httpx.Response(502, json={"detail": "富媒体上传失败"})
        return httpx.Response(
            200,
            json={"success": True, "message_id": "ROBOT1.0_test", "timestamp": "2026-12-25 22:00:00"},
        )

    client = httpx.Client(transport=httpx.MockTransport(handler))
    notifier = QQNotifier(settings, client=client)

    res = notifier.send(
        title="测试告警",
        content="正文",
        level="warning",
        media_url="https://example.com/qr.png",
    )
    assert res["success"] is True
    assert res["message_id"] == "ROBOT1.0_test"
    assert len(calls) == 2
    assert "media_url" in calls[0]
    assert "media_url" not in calls[1]


def test_qq_notifier_skips_when_token_missing(tmp_path: Path):
    settings = _make_settings(tmp_path, qq_push_token="")
    notifier = QQNotifier(settings)
    res = notifier.send(title="t", content="c")
    assert res["success"] is False
    assert res["skipped"] is True


def test_dashboard_html_script_has_escaped_newlines():
    import re
    from app.main import DASHBOARD_HTML

    match = re.search(r"<script>([\s\S]*?)</script>", DASHBOARD_HTML)
    assert match is not None
    script = match.group(1)
    assert r"join('\n')" in script
    assert "join('\n')" not in script
    assert "function refresh()" in script


def test_qq_notifier_login_required_sends_media_base64(tmp_path: Path):
    import base64

    settings = _make_settings(tmp_path)
    settings.state_dir.mkdir(parents=True, exist_ok=True)
    fake_png = b"\x89PNG\r\n\x1a\nfake-qr-bytes"
    settings.qr_image_path.write_bytes(fake_png)

    captured: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(200, json={"success": True, "media_sent": True})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    notifier = QQNotifier(settings, client=client)
    res = notifier.notify_login_required(wait_seconds=300)

    assert res["success"] is True
    assert res["media_sent"] is True
    assert len(captured) == 1
    b64_val = captured[0]["media_base64"]
    assert b64_val.startswith("data:image/png;base64,")
    assert base64.b64decode(b64_val.split(",", 1)[1]) == fake_png
    assert "media_url" not in captured[0]
    assert captured[0]["markdown"] is True
    assert "**控制台**" in captured[0]["content"]


def test_qq_notifier_markdown_flag_and_daily_summary(tmp_path: Path):
    settings = _make_settings(tmp_path)
    captured: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(200, json={"success": True})

    client = httpx.Client(transport=httpx.MockTransport(handler))
    notifier = QQNotifier(settings, client=client)

    # Default omits markdown key (lets server auto-detect)
    notifier.send(title="自动检测", content="普通文本")
    assert "markdown" not in captured[0]

    # Explicit False sends markdown=False
    notifier.send(title="纯文本", content="内容", markdown=False)
    assert captured[1]["markdown"] is False

    # Daily summary sends markdown=True with V2 dual-layer fields
    notifier.notify_daily_summary(
        {
            "latest_date": "2026-12-25",
            "escape_index": 28.8,
            "escape_level": "相对安全",
            "shanghai_close": 3557.74,
            "hs300_close": 3902.84,
            "hs300_pe_ttm": 12.66,
            "erp_pct": 6.35,
            "csi_turnover_amt": 1.18e12,
            "margin_total": 21845.35,
            "douyin_search": 98777,
            "douyin_latest_date": "2026-12-24",
            "douyin_status": "ok",
            "macro_score": 52.74,
            "micro_z": -0.80,
            "dir_gate": 0.0,
            "git_status": "已推送 (master)",
        }
    )
    assert captured[2]["markdown"] is True
    md = captured[2]["content"]
    assert "**双层拆解**" in md
    assert "52.7" in md
    assert "-0.80σ" in md
    assert "ERP **6.35%**" in md
    assert "融资余额 **2.18 万亿**" in md
    assert "***" in md


def test_robust_rolling_z_returns_nan_when_mad_zero():
    import numpy as np
    import pandas as pd

    server_dir = REPO_ROOT / "bullTopServer"
    if str(server_dir) not in sys.path:
        sys.path.insert(0, str(server_dir))
    import complete_bull_top_escape_calculator as calc

    const_series = pd.Series([100.0] * 100)
    z = calc.robust_rolling_z(const_series, window=60)
    assert z.isna().all()
    assert not np.isinf(z.fillna(0.0)).any()


def test_v2_escape_index_historical_regression_baselines():
    import pandas as pd

    csv_path = REPO_ROOT / "bullTopServer" / "data" / "逃顶指数.csv"
    df = pd.read_csv(csv_path, encoding="utf-8-sig")

    # Required V2 columns present
    for col in ("macro_score", "micro_z", "dir_gate", "erp_pct", "erp_risk_z", "macro_turnover_z"):
        assert col in df.columns

    # Global calibration bands
    pct_75 = (df["escape_index_0_100"] >= 75).mean() * 100
    pct_85 = (df["escape_index_0_100"] >= 85).mean() * 100
    assert 5.0 <= pct_75 <= 11.0, f">=75 pct out of range: {pct_75:.2f}%"
    assert 1.5 <= pct_85 <= 4.0, f">=85 pct out of range: {pct_85:.2f}%"

    def window_max(start: str, end: str) -> float:
        sub = df[(df["日期"] >= start) & (df["日期"] <= end)]
        assert not sub.empty
        return float(sub["escape_index_0_100"].max())

    # 2015 leverage peak & 2021 core-asset peak properly caught
    assert window_max("2015-04-15", "2015-07-15") >= 85.0
    assert window_max("2021-01-01", "2021-03-15") >= 80.0
    # 2024 9.24 bottom reversal not falsely flagged as top
    assert window_max("2024-09-20", "2024-10-25") < 65.0
    # 2024 Jan-Feb panic crash gated down
    assert window_max("2024-01-15", "2024-02-20") < 40.0



