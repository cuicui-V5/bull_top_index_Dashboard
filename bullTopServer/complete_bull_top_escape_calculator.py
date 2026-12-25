# -*- coding: utf-8 -*-
"""
完整的牛市逃顶指数计算器 — 数据获取 + 指数计算一体化

功能特点：
1. 自动获取所有必要的数据源
2. 计算优化的逃顶指数
3. 包含上证指数收盘价数据
4. 完善的错误处理和数据验证
5. 详细的数据输出和日志记录
"""
import argparse
import warnings
import time
import os
import sys
import numpy as np
import pandas as pd

# 尝试导入akshare，如果失败则提示安装
try:
    import akshare as ak

    AKSHARE_AVAILABLE = True
except ImportError:
    AKSHARE_AVAILABLE = False
    print("警告：未安装akshare库，将无法自动获取数据。请运行：pip install akshare")

warnings.filterwarnings("ignore")

# 默认文件配置
DEFAULT_FILES = {
    "hs300": "./data/沪深300历史数据.csv",
    "csiall": "./data/中证全指历史数据.csv",
    "shanghai": "./data/上证指数历史数据.csv",  # 新增上证指数
    "margin": "./data/融资融券历史数据.csv",
    "douyin": "./data/抖音搜索指数.csv",
    "pe": "./data/沪深300历史市盈率.csv",
    "bond": "./data/中国国债收益率10年.csv",
}
DEFAULT_OUTPUT = "./data/逃顶指数.csv"


def log_message(message, level="INFO"):
    """统一的日志输出"""
    timestamp = time.strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{timestamp}] {level}: {message}")


def check_file_exists(file_path):
    """检查文件是否存在且不为空"""
    if not os.path.exists(file_path):
        return False
    try:
        return os.path.getsize(file_path) > 0
    except:
        return False


# ========== 数据获取模块 ==========
def get_margin_data():
    """获取融资融券历史数据"""
    if not AKSHARE_AVAILABLE:
        log_message("akshare不可用，跳过融资融券数据获取", "WARNING")
        return False

    log_message("正在获取融资融券历史数据...")
    try:
        df_margin = ak.stock_margin_account_info()
        if df_margin.empty:
            log_message("融资融券数据为空", "ERROR")
            return False

        file_path = DEFAULT_FILES["margin"]
        df_margin.to_csv(file_path, index=False, encoding="utf-8-sig")
        log_message(f"融资融券历史数据已保存至 {file_path} (共{len(df_margin)}条记录)")
        return True
    except Exception as e:
        log_message(f"获取融资融券历史数据失败: {e}", "ERROR")
        return False


def get_pe_data():
    """获取沪深300历史市盈率数据（保留已有日频历史并合并最新记录）"""
    if not AKSHARE_AVAILABLE:
        log_message("akshare不可用，跳过市盈率数据获取", "WARNING")
        return False

    log_message("正在获取沪深300历史市盈率数据...")
    try:
        df_pe = ak.stock_index_pe_lg(symbol="沪深300")
        if df_pe.empty:
            log_message("市盈率数据为空", "ERROR")
            return False

        file_path = DEFAULT_FILES["pe"]
        if check_file_exists(file_path):
            try:
                old_pe = pd.read_csv(file_path, encoding="utf-8-sig")
                if "日期" in old_pe.columns and "日期" in df_pe.columns:
                    old_pe["日期"] = old_pe["日期"].astype(str).str.strip()
                    df_pe["日期"] = df_pe["日期"].astype(str).str.strip()
                    # Only append/update dates newer than existing last date, or fill gaps
                    existing_dates = set(old_pe["日期"])
                    new_rows = df_pe[~df_pe["日期"].isin(existing_dates)]
                    if len(new_rows) > 0:
                        df_pe = (
                            pd.concat([old_pe, new_rows], ignore_index=True)
                            .sort_values("日期")
                            .reset_index(drop=True)
                        )
                    else:
                        df_pe = old_pe
                    log_message(
                        f"合并已有日频PE历史，新增 {len(new_rows)} 条记录（总计{len(df_pe)}条）"
                    )
            except Exception as merge_err:
                log_message(f"合并旧PE数据失败，直接使用新数据: {merge_err}", "WARNING")

        df_pe.to_csv(file_path, index=False, encoding="utf-8-sig")
        log_message(f"沪深300历史市盈率数据已保存至 {file_path} (共{len(df_pe)}条记录)")
        return True
    except Exception as e:
        log_message(f"获取沪深300历史市盈率数据失败: {e}", "ERROR")
        return False


def get_bond_yield_data():
    """获取中国10年期国债收益率历史数据（兼容新旧 akshare 并保留已有历史增量合并）"""
    if not AKSHARE_AVAILABLE:
        log_message("akshare不可用，跳过国债收益率数据获取", "WARNING")
        return False

    log_message("正在获取中国10年期国债收益率历史数据...")
    try:
        fetch_fn = getattr(ak, "bond_zh_us_yield_em", None) or getattr(
            ak, "bond_zh_us_rate", None
        )
        if fetch_fn is None:
            raise RuntimeError("当前 akshare 版本缺少 bond_zh_us_yield_em / bond_zh_us_rate")

        df_bond = fetch_fn(start_date="20050101")
        if df_bond is None or df_bond.empty:
            log_message("国债收益率数据为空", "ERROR")
            return False

        if "日期" not in df_bond.columns or "中国国债收益率10年" not in df_bond.columns:
            raise ValueError(f"国债收益率返回缺少必需列，实际列: {list(df_bond.columns)}")

        df_bond = df_bond.copy()
        df_bond["日期"] = pd.to_datetime(df_bond["日期"], errors="coerce").dt.strftime("%Y-%m-%d")
        df_bond = df_bond.dropna(subset=["日期"]).sort_values("日期").reset_index(drop=True)

        file_path = DEFAULT_FILES["bond"]
        if check_file_exists(file_path):
            try:
                old_bond = pd.read_csv(file_path, encoding="utf-8-sig")
                if "日期" in old_bond.columns and "中国国债收益率10年" in old_bond.columns:
                    old_bond["日期"] = pd.to_datetime(
                        old_bond["日期"].astype(str).str.strip(), errors="coerce"
                    ).dt.strftime("%Y-%m-%d")
                    old_bond = old_bond.dropna(subset=["日期"])
                    # 保留已有历史，新拉取的有效记录覆盖同日缺失或补充新日期
                    merged = (
                        pd.concat([old_bond, df_bond], ignore_index=True)
                        .drop_duplicates(subset=["日期"], keep="last")
                        .sort_values("日期")
                        .reset_index(drop=True)
                    )
                    added = len(merged) - len(old_bond)
                    df_bond = merged
                    log_message(f"合并已有国债收益率历史，新增 {max(0, added)} 条（总计{len(df_bond)}条）")
            except Exception as merge_err:
                log_message(f"合并旧国债收益率数据失败，直接使用新数据: {merge_err}", "WARNING")

        df_bond.to_csv(file_path, index=False, encoding="utf-8-sig")
        log_message(f"中国10年期国债收益率已保存至 {file_path} (共{len(df_bond)}条记录)")
        return True
    except Exception as e:
        log_message(f"获取中国10年期国债收益率失败: {e}", "ERROR")
        return False


def _normalize_tx_index_df(tx_df):
    """将 ak.index_zh_daily_tx 返回的 DataFrame 转换为与历史 CSV 完全一致的列与单位"""
    df = tx_df.copy()
    df["date"] = df["date"].astype(str).str.strip()
    df = df.sort_values("date").reset_index(drop=True)
    prev_close = df["close"].shift(1)
    out = pd.DataFrame(
        {
            "日期": df["date"],
            "开盘": df["open"].round(2),
            "收盘": df["close"].round(2),
            "最高": df["high"].round(2),
            "最低": df["low"].round(2),
            "成交量": (df["volume"] / 100.0).round().astype("int64"),
            "成交额": df["amount"].round(1),
            "振幅": (((df["high"] - df["low"]) / prev_close) * 100.0)
            .fillna(0.0)
            .round(2),
            "涨跌幅": (((df["close"] - prev_close) / prev_close) * 100.0)
            .fillna(0.0)
            .round(2),
            "涨跌额": (df["close"] - prev_close).fillna(0.0).round(2),
            "换手率": (df["turnover"] * 100.0).round(2),
        }
    )
    return out


def get_index_data(symbol, name, file_key):
    """获取指定指数的历史行情数据（优先腾讯源增量更新，避开东财限流）"""
    if not AKSHARE_AVAILABLE:
        log_message(f"akshare不可用，跳过{name}数据获取", "WARNING")
        return False

    file_path = DEFAULT_FILES[file_key]
    log_message(f"正在获取{name}({symbol})历史行情数据...")

    # 1. Prefer Tencent daily source (fast, reliable, no eastmoney push2 rate limit)
    tx_fn = getattr(ak, "index_zh_daily_tx", None)
    if tx_fn is not None:
        try:
            tx_symbol = f"sh{symbol}" if not symbol.startswith(("sh", "sz")) else symbol
            old_df = None
            start_date = "20050101"
            if check_file_exists(file_path):
                old_df = pd.read_csv(file_path, encoding="utf-8-sig")
                old_df["日期"] = old_df["日期"].astype(str).str.strip()
                last_dt = pd.to_datetime(old_df["日期"].max())
                start_date = (last_dt - pd.Timedelta(days=15)).strftime("%Y%m%d")

            end_date = time.strftime("%Y%m%d")
            tx_raw = tx_fn(symbol=tx_symbol, start_date=start_date, end_date=end_date)
            if not tx_raw.empty:
                tx_norm = _normalize_tx_index_df(tx_raw)
                if old_df is not None and len(old_df) > 0:
                    last_existing = old_df["日期"].max()
                    new_rows = tx_norm[tx_norm["日期"] > last_existing]
                    merged = (
                        pd.concat([old_df, new_rows], ignore_index=True)
                        .sort_values("日期")
                        .reset_index(drop=True)
                    )
                    log_message(
                        f"{name}已通过腾讯源增量更新：新增 {len(new_rows)} 条（总计{len(merged)}条，最新 {merged['日期'].iloc[-1]}）"
                    )
                else:
                    merged = tx_norm
                    log_message(
                        f"{name}已通过腾讯源全量获取：{len(merged)} 条（最新 {merged['日期'].iloc[-1]}）"
                    )
                merged.to_csv(file_path, index=False, encoding="utf-8-sig")
                return True
        except Exception as tx_err:
            log_message(f"腾讯源获取{name}失败，尝试东财备用源: {tx_err}", "WARNING")

    # 2. Fallback to EastMoney
    try:
        fetch_fn = getattr(ak, "index_zh_hist_em", None) or getattr(
            ak, "index_zh_a_hist", None
        )
        if fetch_fn is None:
            raise RuntimeError("当前 akshare 版本缺少 index_zh_hist_em / index_zh_a_hist")
        df_index = fetch_fn(
            symbol=symbol, period="daily", start_date="19700101", end_date="22220101"
        )
        if df_index.empty:
            log_message(f"{name}数据为空", "ERROR")
            return False

        df_index.to_csv(file_path, index=False, encoding="utf-8-sig")
        log_message(f"{name}历史数据已保存至 {file_path} (共{len(df_index)}条记录)")
        return True
    except Exception as e:
        log_message(f"获取{name}历史数据失败: {e}", "ERROR")
        return False


def fetch_all_data(force_refresh=False):
    """获取所有必要的数据"""
    log_message("开始数据获取流程...")

    # 检查是否需要获取数据
    if not force_refresh:
        existing_files = [f for f in DEFAULT_FILES.values() if check_file_exists(f)]
        if len(existing_files) >= 4:  # 至少需要4个核心文件
            log_message(f"发现现有数据文件: {existing_files}")
            log_message("使用现有数据文件，如需重新获取请使用 --force-refresh 参数")
            return True

    if not AKSHARE_AVAILABLE:
        log_message("akshare不可用，无法获取数据", "ERROR")
        return False

    success_count = 0

    # 获取融资融券数据
    if get_margin_data():
        success_count += 1
    time.sleep(3)

    # 获取市盈率数据
    if get_pe_data():
        success_count += 1
    time.sleep(3)

    # 获取中国10年期国债收益率数据（ERP 股债性价比）
    if get_bond_yield_data():
        success_count += 1
    time.sleep(3)

    # 获取指数数据
    index_configs = [
        ("000300", "沪深300", "hs300"),
        ("000985", "中证全指", "csiall"),
        ("000001", "上证指数", "shanghai"),  # 新增上证指数
    ]

    for symbol, name, key in index_configs:
        if get_index_data(symbol, name, key):
            success_count += 1
        time.sleep(3)

    log_message(
        f"数据获取完成，成功获取 {success_count}/{len(index_configs) + 3} 个数据源"
    )
    return success_count >= 3  # 至少需要3个数据源才能继续


# ========== 数据处理模块 ==========
def try_read_csv(path, **kwargs):
    """尝试多种编码读取CSV文件"""
    if not check_file_exists(path):
        raise FileNotFoundError(f"文件不存在: {path}")

    encodings = ["utf-8", "utf-8-sig", "gbk", "gb2312"]
    last_err = None
    for enc in encodings:
        try:
            df = pd.read_csv(path, encoding=enc, **kwargs)
            if df.empty:
                raise ValueError(f"文件为空: {path}")
            return df
        except Exception as e:
            last_err = e
    raise last_err


def parse_date_series(series):
    """智能解析日期列"""
    s = series.astype(str).str.strip()
    try:
        return pd.to_datetime(s, errors="raise")
    except Exception:
        pass
    try:
        return pd.to_datetime(s, format="%Y%m%d", errors="raise")
    except Exception:
        pass
    return pd.to_datetime(s, errors="coerce")


def to_numeric(df, cols):
    """将指定列转换为数值型"""
    for c in cols:
        if c in df.columns:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    return df


# ========== 数据加载模块 ==========
def load_hs300(path):
    """加载沪深300数据"""
    log_message(f"加载沪深300数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns:
        raise ValueError("沪深300数据缺少'日期'列")

    df["日期"] = parse_date_series(df["日期"])
    possible_turnover_cols = [
        c for c in df.columns if str(c).strip() in ["换手率", "换手"]
    ]
    turnover_col = possible_turnover_cols[0] if possible_turnover_cols else None

    df = to_numeric(
        df,
        ["收盘", "成交额", "振幅", "涨跌幅"] + ([turnover_col] if turnover_col else []),
    )
    df = df.sort_values("日期").reset_index(drop=True)

    df.rename(
        columns={
            "收盘": "hs300_close",
            "成交额": "hs300_turnover_amt",
            "振幅": "hs300_amplitude",
            "涨跌幅": "hs300_pct_chg",
        },
        inplace=True,
    )

    df["hs300_ret"] = df["hs300_close"].pct_change()
    df["hs300_turnover_log"] = (
        np.log1p(df["hs300_turnover_amt"])
        if "hs300_turnover_amt" in df.columns
        else np.nan
    )

    if turnover_col:
        df["hs300_turnover_rate"] = df[turnover_col]
        if df["hs300_turnover_rate"].max(skipna=True) > 10:
            df["hs300_turnover_rate"] = df["hs300_turnover_rate"] / 100.0
    else:
        df["hs300_turnover_rate"] = np.nan

    log_message(f"沪深300数据加载完成，共{len(df)}条记录")
    return df[
        [
            "日期",
            "hs300_close",
            "hs300_ret",
            "hs300_turnover_log",
            "hs300_amplitude",
            "hs300_turnover_rate",
        ]
    ]


def load_csiall(path):
    """加载中证全指数据"""
    log_message(f"加载中证全指数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns:
        raise ValueError("中证全指数据缺少'日期'列")

    df["日期"] = parse_date_series(df["日期"])
    possible_turnover_cols = [
        c for c in df.columns if str(c).strip() in ["换手率", "换手"]
    ]
    turnover_col = possible_turnover_cols[0] if possible_turnover_cols else None

    df = to_numeric(
        df,
        ["收盘", "成交额", "振幅", "涨跌幅"] + ([turnover_col] if turnover_col else []),
    )
    df = df.sort_values("日期").reset_index(drop=True)

    df.rename(
        columns={
            "收盘": "csi_close",
            "成交额": "csi_turnover_amt",
            "振幅": "csi_amplitude",
            "涨跌幅": "csi_pct_chg",
        },
        inplace=True,
    )

    df["csi_ret"] = df["csi_close"].pct_change()
    df["csi_turnover_log"] = (
        np.log1p(df["csi_turnover_amt"]) if "csi_turnover_amt" in df.columns else np.nan
    )

    if turnover_col:
        df["csi_turnover_rate"] = df[turnover_col]
        if df["csi_turnover_rate"].max(skipna=True) > 20:
            df["csi_turnover_rate"] = df["csi_turnover_rate"] / 100.0
    else:
        df["csi_turnover_rate"] = np.nan

    log_message(f"中证全指数据加载完成，共{len(df)}条记录")
    return df[
        [
            "日期",
            "csi_close",
            "csi_ret",
            "csi_turnover_amt",
            "csi_turnover_log",
            "csi_amplitude",
            "csi_turnover_rate",
        ]
    ]


def load_shanghai(path):
    """加载上证指数数据"""
    log_message(f"加载上证指数数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns:
        raise ValueError("上证指数数据缺少'日期'列")

    df["日期"] = parse_date_series(df["日期"])
    df = to_numeric(df, ["收盘", "成交额", "振幅", "涨跌幅"])
    df = df.sort_values("日期").reset_index(drop=True)

    df.rename(
        columns={
            "收盘": "shanghai_close",
            "成交额": "shanghai_turnover_amt",
            "振幅": "shanghai_amplitude",
            "涨跌幅": "shanghai_pct_chg",
        },
        inplace=True,
    )

    df["shanghai_ret"] = df["shanghai_close"].pct_change()

    log_message(f"上证指数数据加载完成，共{len(df)}条记录")
    return df[["日期", "shanghai_close", "shanghai_ret", "shanghai_amplitude"]]


def load_margin(path):
    """加载融资融券数据（V2：仅取融资余额作为多头杠杆指标，剔除融券做空余额）"""
    log_message(f"加载融资融券数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns:
        raise ValueError("融资融券数据缺少'日期'列")

    df["日期"] = parse_date_series(df["日期"])
    df = to_numeric(df, ["融资余额", "融资买入额"])
    df = df.sort_values("日期").reset_index(drop=True)

    df["margin_total"] = df.get("融资余额", np.nan)
    df["margin_buy_amt"] = df.get("融资买入额", np.nan)
    df["margin_total_log"] = (
        np.log1p(df["margin_total"]) if "margin_total" in df.columns else np.nan
    )

    log_message(f"融资融券数据加载完成，共{len(df)}条记录")
    return df[["日期", "margin_total", "margin_buy_amt", "margin_total_log"]]


def load_douyin(path):
    """加载抖音搜索数据"""
    log_message(f"加载抖音搜索数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns:
        raise ValueError("抖音搜索数据缺少'日期'列")

    search_col = next(
        (
            c
            for c in df.columns
            if str(c).strip().replace(" ", "")
            in ["搜索量", "搜索指数", "Search", "search", "index"]
        ),
        None,
    )

    if search_col is None:
        search_col = df.columns[1] if len(df.columns) >= 2 else "搜索量"

    df["日期"] = parse_date_series(df["日期"])
    df = to_numeric(df, [search_col])
    df = df.sort_values("日期").reset_index(drop=True)
    df.rename(columns={search_col: "douyin_search"}, inplace=True)
    df["douyin_search_log"] = (
        np.log1p(df["douyin_search"]) if "douyin_search" in df.columns else np.nan
    )

    log_message(f"抖音搜索数据加载完成，共{len(df)}条记录")
    return df[["日期", "douyin_search", "douyin_search_log"]]


def load_pe_data(path):
    """加载沪深300历史市盈率数据（含滚动市盈率及滚动市盈率中位数）"""
    log_message(f"加载市盈率数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns:
        raise ValueError("市盈率数据缺少'日期'列")
    if "滚动市盈率" not in df.columns:
        raise ValueError("市盈率数据缺少'滚动市盈率'列")

    df["日期"] = parse_date_series(df["日期"])
    num_cols = ["滚动市盈率"]
    if "滚动市盈率中位数" in df.columns:
        num_cols.append("滚动市盈率中位数")
    df = to_numeric(df, num_cols)
    df.rename(columns={"滚动市盈率": "hs300_pe_ttm"}, inplace=True)
    if "滚动市盈率中位数" in df.columns:
        df.rename(columns={"滚动市盈率中位数": "hs300_pe_median"}, inplace=True)
    else:
        df["hs300_pe_median"] = np.nan

    log_message(f"市盈率数据加载完成，共{len(df)}条记录")
    return df[["日期", "hs300_pe_ttm", "hs300_pe_median"]]


def load_bond_yield(path):
    """加载中国10年期国债收益率数据"""
    log_message(f"加载国债收益率数据: {path}")
    df = try_read_csv(path)
    if "日期" not in df.columns or "中国国债收益率10年" not in df.columns:
        raise ValueError("国债收益率数据缺少'日期'或'中国国债收益率10年'列")

    df["日期"] = parse_date_series(df["日期"])
    df = to_numeric(df, ["中国国债收益率10年"])
    df.rename(columns={"中国国债收益率10年": "cn10y_yield"}, inplace=True)
    df = df.dropna(subset=["cn10y_yield"]).sort_values("日期").reset_index(drop=True)

    log_message(f"国债收益率数据加载完成，共{len(df)}条记录")
    return df[["日期", "cn10y_yield"]]


# ========== 特征工程模块 ==========
def rolling_pct_rank(series, window=1250, min_periods=120):
    """计算历史滚动分位 [0, 1]（默认 5 年 / 1250 交易日，不做短期去趋势）"""
    return series.rolling(window, min_periods=min_periods).apply(
        lambda x: (np.sum(x[:-1] <= x[-1]) + 0.5) / len(x), raw=True
    )


def pct_to_z(p):
    """将 [0, 1] 分位数线性映射到 [-2.25, +2.25] 伪 Z-Score 空间"""
    return ((p - 0.5) * 4.5).clip(-3.0, 3.0)


def robust_rolling_z(series, window=60, trend_window=None, min_periods=None):
    """稳健 rolling Z分数计算（MAD == 0 时严格输出 NaN，防止除零或伪造 0）"""
    if min_periods is None:
        min_periods = max(10, window // 2)
    s = series.copy()
    if trend_window:
        trend = s.rolling(trend_window, min_periods=min_periods).median()
        resid = s - trend
    else:
        resid = s
    med = resid.rolling(window, min_periods=min_periods).median()
    mad = (resid - med).abs().rolling(window, min_periods=min_periods).median()
    std_est = (mad * 1.4826).where(mad > 1e-9, np.nan)
    z = (resid - med) / std_est
    z = z.replace([np.inf, -np.inf], np.nan)
    return z


def clip_series(s, low=-3.0, high=3.0):
    """截断Z分数"""
    return s.clip(lower=low, upper=high)


def apply_dir_gate(z_series, gate):
    """方向门控：仅衰减正值，避免恐慌暴跌放量触发逃顶误报"""
    z = pd.Series(z_series, index=gate.index if hasattr(gate, "index") else None)
    return pd.Series(
        np.where(z.isna(), np.nan, np.where(z > 0, z * gate, z)),
        index=z.index,
    )


def logistic_to_0_100(x, k=1.60, x0=0.45):
    """将合成拥挤度映射到 0-100 区间"""
    z = np.clip((x - x0) * k, -50, 50)
    return 100.0 / (1.0 + np.exp(-z))


def _weighted_row_mean(df, weight_map):
    """按可用因子动态归一化加权平均（全缺失行输出 NaN）"""
    cols = list(weight_map.keys())
    mat = df[cols]
    w = pd.Series(weight_map, index=cols, dtype=float)
    w_df = pd.DataFrame(
        np.tile(w.values, (len(df), 1)), index=df.index, columns=cols
    )
    w_df = w_df.where(~mat.isna(), np.nan)
    w_sum = w_df.sum(axis=1)
    w_df = w_df.div(w_sum.replace(0, np.nan), axis=0)
    return (mat * w_df).sum(axis=1, min_count=1)


def build_features(merged):
    """V2 双层特征工程：慢变量大周期水位 × 快变量短期拥挤 + 方向门控 + T+1防未来函数"""
    log_message("开始 V2 双层特征工程...")
    out = merged.copy().sort_values("日期").reset_index(drop=True)

    # 严格 T+1 防未来函数：两融与抖音数据统一滞后 1 个交易日对齐
    margin_bal_raw = out["margin_total"] if "margin_total" in out.columns else pd.Series(np.nan, index=out.index)
    margin_buy_raw = out["margin_buy_amt"] if "margin_buy_amt" in out.columns else pd.Series(np.nan, index=out.index)
    douyin_raw = out["douyin_search"] if "douyin_search" in out.columns else pd.Series(np.nan, index=out.index)
    csi_amt_raw = out["csi_turnover_amt"] if "csi_turnover_amt" in out.columns else pd.Series(np.nan, index=out.index)

    out["margin_balance_t1"] = margin_bal_raw.shift(1)
    out["margin_buy_amt_t1"] = margin_buy_raw.shift(1)
    out["douyin_search_t1"] = douyin_raw.shift(1)
    # 分子分母严格同为 T-1 日，单位均为亿元
    out["margin_buy_ratio"] = (
        out["margin_buy_amt_t1"] / (csi_amt_raw.shift(1).replace(0, np.nan) / 1e8)
    ) * 100.0

    # ========== 一、慢变量层（大周期水位，5 年滚动分位，绝不做 252 日去趋势） ==========
    pe_ttm_col = out["hs300_pe_ttm"] if "hs300_pe_ttm" in out.columns else pd.Series(np.nan, index=out.index)
    pe_med_col = out["hs300_pe_median"] if "hs300_pe_median" in out.columns else pd.Series(np.nan, index=out.index)
    pe_ttm_pct = rolling_pct_rank(pe_ttm_col, window=1250, min_periods=120)
    pe_med_pct = rolling_pct_rank(pe_med_col, window=1250, min_periods=120)
    out["pe_pct"] = pd.concat([pe_ttm_pct, pe_med_pct], axis=1).mean(axis=1)
    out["pe_valuation_z"] = pct_to_z(out["pe_pct"])

    # 股债性价比 ERP = 100/PE - 中国10年期国债收益率（ERP 越低代表股票相对越贵、风险越高）
    if "cn10y_yield" in out.columns:
        out["erp_pct"] = (100.0 / pe_ttm_col.replace(0, np.nan)) - out["cn10y_yield"]
        out["erp_risk_pct"] = rolling_pct_rank(-out["erp_pct"], window=1250, min_periods=120)
    else:
        out["erp_pct"] = np.nan
        out["erp_risk_pct"] = np.nan
    out["erp_risk_z"] = pct_to_z(out["erp_risk_pct"])

    # 两融杠杆热度：20日中位数融资买入占比 + 融资余额5年分位（均为 T-1）
    mg_buy_pct = rolling_pct_rank(
        out["margin_buy_ratio"].rolling(20, min_periods=10).median(),
        window=1250,
        min_periods=120,
    )
    mg_bal_pct = rolling_pct_rank(out["margin_balance_t1"], window=1250, min_periods=120)
    out["margin_pct"] = pd.concat([mg_buy_pct, mg_bal_pct], axis=1).mean(axis=1)
    out["margin_heat_z"] = pct_to_z(out["margin_pct"])

    # 全市场换手率大周期水位（优先中证全指，2011年前回退沪深300）
    csi_tr = out["csi_turnover_rate"] if "csi_turnover_rate" in out.columns else pd.Series(np.nan, index=out.index)
    hs_tr = out["hs300_turnover_rate"] if "hs300_turnover_rate" in out.columns else pd.Series(np.nan, index=out.index)
    out["mkt_turnover_rate"] = csi_tr.combine_first(hs_tr)
    out["macro_turnover_med60"] = out["mkt_turnover_rate"].rolling(60, min_periods=20).median()
    out["macro_turnover_pct"] = rolling_pct_rank(out["macro_turnover_med60"], window=1250, min_periods=120)
    out["macro_turnover_z"] = pct_to_z(out["macro_turnover_pct"])

    slow_weights = {
        "pe_pct": 0.35,
        "erp_risk_pct": 0.25,
        "margin_pct": 0.20,
        "macro_turnover_pct": 0.20,
    }
    out["macro_pct"] = _weighted_row_mean(out, slow_weights)
    out["macro_score"] = (out["macro_pct"] * 100.0).round(2)

    # ========== 二、趋势方向门控（阻止暴跌放量触发逃顶误报） ==========
    out["ret_mean"] = out[["hs300_ret", "csi_ret"]].mean(axis=1, skipna=True)
    out["ret_10d"] = (
        (1.0 + out["ret_mean"]).rolling(10, min_periods=5).apply(np.prod, raw=True) - 1.0
    )
    out["mkt_close_proxy"] = out["csi_close"].combine_first(out["hs300_close"])
    out["mkt_ma20"] = out["mkt_close_proxy"].rolling(20, min_periods=10).mean()
    cond_bull = (out["mkt_close_proxy"] >= out["mkt_ma20"]) & (out["ret_10d"] >= 0.0)
    cond_crash = (out["mkt_close_proxy"] < out["mkt_ma20"]) & (out["ret_10d"] < -0.015)
    out["dir_gate"] = pd.Series(
        np.where(cond_bull, 1.0, np.where(cond_crash, 0.0, 0.45)),
        index=out.index,
    )

    # ========== 三、快变量层（顶部交易拥挤，去共线 + 方向门控） ==========
    # 1. 换手拥挤度（合并原成交额与换手率去共线，方向门控）
    raw_turn_z = clip_series(robust_rolling_z(np.log1p(out["mkt_turnover_rate"]), window=60))
    out["turnover_heat_z"] = apply_dir_gate(raw_turn_z, out["dir_gate"])
    # 兼容保留旧字段名（不再单独参与加权）
    out["turnover_rate_heat_z"] = out["turnover_heat_z"]

    # 2. 振幅热度（双指数均值，方向门控）
    out["amplitude_mean"] = out[["hs300_amplitude", "csi_amplitude"]].mean(axis=1, skipna=True)
    raw_amp_z = clip_series(robust_rolling_z(out["amplitude_mean"], window=60))
    out["amplitude_heat_z"] = apply_dir_gate(raw_amp_z, out["dir_gate"])

    # 3. 均线偏离度（双指数 MA200 乖离 + 500 日长窗口防慢牛钝化）
    hs_ma200 = out["hs300_close"].rolling(200, min_periods=60).mean()
    csi_ma200 = out["csi_close"].rolling(200, min_periods=60).mean()
    hs_sp = out["hs300_close"] / hs_ma200.replace(0, np.nan) - 1.0
    csi_sp = out["csi_close"] / csi_ma200.replace(0, np.nan) - 1.0
    out["ma_spread"] = pd.concat([hs_sp, csi_sp], axis=1).mean(axis=1)
    out["ma_spread_z"] = clip_series(
        robust_rolling_z(out["ma_spread"], window=500, min_periods=60)
    )

    # 4. 真实价格加速度（二阶导：近10日涨幅 - 前10日涨幅）
    out["price_accel"] = out["ret_10d"] - out["ret_10d"].shift(10)
    out["price_accel_z"] = clip_series(robust_rolling_z(out["price_accel"], window=60))

    # 5. 抖音搜索热度（T+1 滞后 + 60日稳健Z + 方向门控）
    raw_search_z = clip_series(
        robust_rolling_z(np.log1p(out["douyin_search_t1"]), window=60)
    )
    out["search_heat_z"] = apply_dir_gate(raw_search_z, out["dir_gate"])

    # 辅助展示列（不参与加权，保持向后兼容）
    out["up_ratio"] = (out["hs300_ret"] > 0).rolling(20, min_periods=1).mean()
    out["up_ratio_z"] = clip_series(robust_rolling_z(out["up_ratio"], window=60))

    fast_weights = {
        "turnover_heat_z": 0.25,
        "amplitude_heat_z": 0.15,
        "ma_spread_z": 0.30,
        "price_accel_z": 0.15,
        "search_heat_z": 0.15,
    }
    out["micro_z"] = _weighted_row_mean(out, fast_weights)

    log_message("V2 双层特征工程完成")
    return out


# ========== 指数计算模块 ==========
def combine_to_escape_index(df, logistic_k=1.60, logistic_x0=0.45, signal_threshold=75):
    """V2 双层门控合成与校准：Macro 水位门控 Micro 拥挤度"""
    log_message("开始计算 V2 逃顶指数...")

    out = df.copy()
    macro_pct = out["macro_pct"]
    micro_z = out["micro_z"]

    regime_gate = np.clip((macro_pct - 0.45) / 0.35, 0.0, 1.0)
    macro_z = pct_to_z(macro_pct)
    gated_micro_z = pd.Series(
        np.where(
            micro_z.isna(),
            np.nan,
            np.where(
                micro_z > 0,
                micro_z * (0.15 + 0.85 * regime_gate.fillna(0.5)),
                micro_z * 0.60,
            ),
        ),
        index=out.index,
    )

    layer_df = pd.DataFrame({"macro_z": macro_z, "gated_micro_z": gated_micro_z})
    crowding_z = _weighted_row_mean(layer_df, {"macro_z": 0.60, "gated_micro_z": 0.40})
    score_raw = logistic_to_0_100(crowding_z, k=logistic_k, x0=logistic_x0)

    # 缩短至 4 日 EMA，兼顾平滑与尖顶急跌逃生灵敏度
    score_smoothed = pd.Series(score_raw, index=out.index).ewm(span=4, adjust=False).mean()

    out["crowding_z"] = crowding_z
    out["escape_index_raw"] = np.round(score_raw, 3)
    out["escape_index_0_100"] = np.round(score_smoothed, 2)
    out["escape_signal"] = (out["escape_index_0_100"] >= signal_threshold).astype(int)

    def label(s):
        if pd.isna(s):
            return "NA"
        if s >= 85:
            return "极度警戒"
        if s >= 75:
            return "强警戒"
        if s >= 60:
            return "警惕"
        return "相对安全"

    out["escape_level"] = out["escape_index_0_100"].apply(label)

    log_message("V2 逃顶指数计算完成")
    return out


# ========== 主函数 ==========
def main():
    """主函数"""
    parser = argparse.ArgumentParser(description="完整的牛市逃顶指数计算器")
    parser.add_argument("--force-refresh", action="store_true", help="强制重新获取数据")
    parser.add_argument(
        "--skip-fetch", action="store_true", help="跳过数据获取，使用现有文件"
    )
    parser.add_argument("--out", default=DEFAULT_OUTPUT, help="输出文件名")
    parser.add_argument("--signal", type=float, default=75.0, help="信号阈值")
    args = parser.parse_args()

    log_message("=== 牛市逃顶指数计算器启动 ===")

    # 步骤1: 数据获取
    if not args.skip_fetch:
        log_message("步骤1: 数据获取")
        if not fetch_all_data(force_refresh=args.force_refresh):
            log_message("数据获取失败，程序退出", "ERROR")
            return 1
    else:
        log_message("跳过数据获取，使用现有文件")

    # 步骤2: 数据加载和合并
    log_message("步骤2: 数据加载和合并")
    try:
        # 加载核心数据
        hs300 = load_hs300(DEFAULT_FILES["hs300"])
        csiall = load_csiall(DEFAULT_FILES["csiall"])
        merged = pd.merge(hs300, csiall, on="日期", how="outer")

        # 加载上证指数数据
        try:
            shanghai = load_shanghai(DEFAULT_FILES["shanghai"])
            merged = pd.merge(merged, shanghai, on="日期", how="left")
        except Exception as e:
            log_message(f"上证指数数据加载失败: {e}", "WARNING")

        # 加载可选数据
        optional_data = [
            ("margin", load_margin),
            ("douyin", load_douyin),
            ("pe", load_pe_data),
            ("bond", load_bond_yield),
        ]

        for data_key, loader_func in optional_data:
            try:
                data = loader_func(DEFAULT_FILES[data_key])
                merged = pd.merge(merged, data, on="日期", how="left")
                log_message(f"{data_key}数据合并成功")
            except Exception as e:
                log_message(f"{data_key}数据加载失败: {e}", "WARNING")

        # 仅对辅助低频/延迟序列执行受限前向填充（limit=5），避免停更拉成直线导致 MAD=0
        merged = merged.sort_values("日期").set_index("日期")
        bounded_ffill_cols = [
            "hs300_pe_ttm",
            "hs300_pe_median",
            "cn10y_yield",
            "margin_total",
            "margin_buy_amt",
            "douyin_search",
        ]
        for col in bounded_ffill_cols:
            if col in merged.columns:
                merged[col] = merged[col].ffill(limit=5)
        merged = merged.reset_index()

        log_message(f"数据合并完成，共{len(merged)}条记录")

    except Exception as e:
        log_message(f"数据加载失败: {e}", "ERROR")
        return 1

    # 步骤3: 特征工程
    log_message("步骤3: 特征工程")
    try:
        features = build_features(merged)
    except Exception as e:
        log_message(f"特征工程失败: {e}", "ERROR")
        return 1

    # 步骤4: 计算逃顶指数
    log_message("步骤4: 计算逃顶指数")
    try:
        result = combine_to_escape_index(features, signal_threshold=args.signal)
    except Exception as e:
        log_message(f"指数计算失败: {e}", "ERROR")
        return 1

    # 步骤5: 输出结果
    log_message("步骤5: 输出结果")
    try:
        # 选择输出列（保留既有核心列 + 新增 V2 双层列）
        output_cols = [
            "日期",
            "hs300_close",
            "hs300_pe_ttm",
            "hs300_pe_median",
            "cn10y_yield",
            "erp_pct",
            "hs300_ret",
            "hs300_turnover_log",
            "hs300_amplitude",
            "hs300_turnover_rate",
            "csi_close",
            "csi_ret",
            "csi_turnover_log",
            "csi_turnover_amt",
            "csi_amplitude",
            "csi_turnover_rate",
            "shanghai_close",
            "shanghai_ret",
            "shanghai_amplitude",
            "margin_total",
            "margin_buy_ratio",
            "douyin_search",
            "turnover_heat_z",
            "turnover_rate_heat_z",
            "price_accel_z",
            "amplitude_heat_z",
            "margin_heat_z",
            "search_heat_z",
            "pe_valuation_z",
            "erp_risk_z",
            "macro_turnover_z",
            "macro_score",
            "micro_z",
            "dir_gate",
            "ma_spread",
            "ma_spread_z",
            "up_ratio",
            "up_ratio_z",
            "crowding_z",
            "escape_index_raw",
            "escape_index_0_100",
            "escape_signal",
            "escape_level",
        ]

        # 只输出存在的列
        available_cols = [c for c in output_cols if c in result.columns]
        outdf = result[available_cols].sort_values("日期")

        outdf.to_csv(args.out, index=False, encoding="utf-8-sig")
        log_message(f"逃顶指数已输出到: {args.out}")

        # 输出统计信息
        latest = outdf.iloc[-1] if len(outdf) > 0 else None
        if latest is not None:
            log_message(f"最新日期: {latest['日期']}")
            log_message(f"最新逃顶指数: {latest.get('escape_index_0_100', 'N/A')}")
            log_message(f"警戒级别: {latest.get('escape_level', 'N/A')}")

        log_message("=== 计算完成 ===")
        return 0

    except Exception as e:
        log_message(f"结果输出失败: {e}", "ERROR")
        return 1


if __name__ == "__main__":
    sys.exit(main())
