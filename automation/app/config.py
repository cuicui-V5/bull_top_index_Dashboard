# -*- coding: utf-8 -*-
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

DEFAULT_DOUYIN_URL = (
    "https://creator.douyin.com/creator-micro/creator-count/arithmetic-index/"
    "analysis?source=creator&keyword=a%20%E8%82%A1&appName=aweme"
)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        return int(raw.strip())
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    repo_dir: Path
    profile_dir: Path
    state_dir: Path
    qq_push_url: str
    qq_push_token: str
    lan_host: str
    web_port: int
    novnc_port: int
    public_base_url: str
    cron_expression: str
    douyin_url: str
    douyin_keyword: str
    douyin_login_wait_seconds: int
    git_auto_push: bool
    git_branch: str
    git_author_name: str
    git_author_email: str
    notify_on_no_change: bool

    @property
    def douyin_csv_path(self) -> Path:
        return self.repo_dir / "bullTopServer" / "data" / "抖音搜索指数.csv"

    @property
    def escape_csv_path(self) -> Path:
        return self.repo_dir / "bullTopServer" / "data" / "逃顶指数.csv"

    @property
    def dashboard_json_path(self) -> Path:
        return self.repo_dir / "bullTopDashboard" / "public" / "data" / "data.json"

    @property
    def calculator_dir(self) -> Path:
        return self.repo_dir / "bullTopServer"

    @property
    def qr_image_path(self) -> Path:
        return self.state_dir / "qr.png"

    @property
    def last_scrape_path(self) -> Path:
        return self.state_dir / "last_scrape.png"

    @property
    def status_path(self) -> Path:
        return self.state_dir / "status.json"

    @property
    def console_url(self) -> str:
        if self.public_base_url:
            return self.public_base_url
        return f"http://{self.lan_host}:{self.web_port}"

    @property
    def novnc_url(self) -> str:
        return f"http://{self.lan_host}:{self.novnc_port}/vnc.html?autoconnect=true&resize=scale"

    @classmethod
    def from_env(cls) -> "Settings":
        return cls(
            repo_dir=Path(os.getenv("REPO_DIR", "/workspace/repo")).expanduser(),
            profile_dir=Path(os.getenv("PROFILE_DIR", "/data/browser-profile")).expanduser(),
            state_dir=Path(os.getenv("STATE_DIR", "/data/state")).expanduser(),
            qq_push_url=os.getenv("QQ_PUSH_URL", "http://host.docker.internal:8090/api/push").strip(),
            qq_push_token=os.getenv("QQ_PUSH_TOKEN", "").strip(),
            lan_host=os.getenv("LAN_HOST", "192.168.2.250").strip(),
            web_port=_env_int("WEB_PORT", 8095),
            novnc_port=_env_int("NOVNC_PORT", 6080),
            public_base_url=os.getenv("PUBLIC_BASE_URL", "").strip().rstrip("/"),
            cron_expression=os.getenv("CRON_EXPRESSION", "30 20 * * mon-fri").strip(),
            douyin_url=os.getenv("DOUYIN_URL", DEFAULT_DOUYIN_URL).strip(),
            douyin_keyword=os.getenv("DOUYIN_KEYWORD", "a 股").strip(),
            douyin_login_wait_seconds=_env_int("DOUYIN_LOGIN_WAIT_SECONDS", 300),
            git_auto_push=_env_bool("GIT_AUTO_PUSH", True),
            git_branch=os.getenv("GIT_BRANCH", "master").strip(),
            git_author_name=os.getenv("GIT_AUTHOR_NAME", "cuicuiv5-ubuntu").strip(),
            git_author_email=os.getenv("GIT_AUTHOR_EMAIL", "cjy1943222010@qq.com").strip(),
            notify_on_no_change=_env_bool("NOTIFY_ON_NO_CHANGE", False),
        )
