"""Read-only CC-Switch SQLite token usage reader with 10-minute caching.

Reads today's and this week's (Monday 00:00 local time) token totals directly
from ``~/.cc-switch/cc-switch.db`` in SQLite read-only mode so it never blocks
or interferes with a running CC-Switch desktop app.
"""
from __future__ import annotations

import datetime
import os
import sqlite3
import threading
import time
from pathlib import Path
from urllib.parse import quote

CACHE_TTL_SECONDS = 600.0  # 10 minutes
_SQLITE_TIMEOUT = 2.0


def default_db_path(home: Path | None = None) -> Path:
    env_path = os.environ.get('CC_SWITCH_DB', '').strip()
    if env_path and home is None:
        return Path(env_path)
    base = Path(home) if home is not None else Path.home()
    return base / '.cc-switch' / 'cc-switch.db'


def _sqlite_ro_uri(path: Path) -> str:
    resolved = path.resolve()
    posix = resolved.as_posix()
    if not posix.startswith('/'):
        posix = '/' + posix
    return f'file://{quote(posix, safe="/:")}?mode=ro'


def _time_bounds(now: datetime.datetime | None = None) -> tuple[int, str, int, str]:
    dt = now if now is not None else datetime.datetime.now()
    today_dt = dt.replace(hour=0, minute=0, second=0, microsecond=0)
    week_dt = today_dt - datetime.timedelta(days=today_dt.weekday())
    return (
        int(today_dt.timestamp()),
        today_dt.strftime('%Y-%m-%d'),
        int(week_dt.timestamp()),
        week_dt.strftime('%Y-%m-%d'),
    )


def _table_columns(cur: sqlite3.Cursor, table: str) -> set[str]:
    try:
        rows = cur.execute(f'PRAGMA table_info("{table}")').fetchall()
        return {str(r[1]) for r in rows}
    except sqlite3.Error:
        return set()


def _total_expr(cols: set[str]) -> str:
    """SQL expression matching CC-Switch input_token_semantics normalization.

    input_token_semantics:
      2 -> fresh input (excludes cache_read & cache_creation)
      1 -> total-inclusive (input includes both cache_read & cache_creation)
      0 -> legacy (input includes cache_read, excludes cache_creation)
    """
    if 'input_token_semantics' in cols:
        return (
            'CASE COALESCE(input_token_semantics, 0) '
            'WHEN 2 THEN COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0) '
            '+ COALESCE(cache_read_tokens, 0) + COALESCE(cache_creation_tokens, 0) '
            'WHEN 1 THEN MAX(COALESCE(input_tokens, 0), '
            'COALESCE(cache_read_tokens, 0) + COALESCE(cache_creation_tokens, 0)) '
            '+ COALESCE(output_tokens, 0) '
            'ELSE MAX(COALESCE(input_tokens, 0), COALESCE(cache_read_tokens, 0)) '
            '+ COALESCE(cache_creation_tokens, 0) + COALESCE(output_tokens, 0) '
            'END'
        )
    return (
        'COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0) '
        '+ COALESCE(cache_read_tokens, 0) + COALESCE(cache_creation_tokens, 0)'
    )


def query_cc_switch(db_path: Path | None = None, now: datetime.datetime | None = None) -> dict:
    """Query today's and this week's token totals directly from cc-switch.db."""
    path = Path(db_path) if db_path is not None else default_db_path()
    now_ts = int(now.timestamp()) if now is not None else int(time.time())
    if not path.is_file():
        return {
            'available': False,
            'today': 0,
            'week': 0,
            'updatedAt': now_ts,
        }

    today_ts, today_str, week_ts, week_str = _time_bounds(now)
    con = None
    try:
        con = sqlite3.connect(_sqlite_ro_uri(path), uri=True, timeout=_SQLITE_TIMEOUT)
        cur = con.cursor()
        tables = {
            r[0]
            for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }

        today_total = 0
        week_total = 0
        covered_dates: set[str] = set()

        if 'proxy_request_logs' in tables:
            cols = _table_columns(cur, 'proxy_request_logs')
            expr = _total_expr(cols)
            row = cur.execute(
                f'''
                SELECT
                    COALESCE(SUM(CASE WHEN created_at >= ? THEN ({expr}) ELSE 0 END), 0),
                    COALESCE(SUM({expr}), 0)
                FROM proxy_request_logs
                WHERE created_at >= ?
                ''',
                (today_ts, week_ts),
            ).fetchone()
            if row:
                today_total += int(row[0] or 0)
                week_total += int(row[1] or 0)

            for (d_str,) in cur.execute(
                '''
                SELECT DISTINCT date(created_at, 'unixepoch', 'localtime')
                FROM proxy_request_logs
                WHERE created_at >= ?
                ''',
                (week_ts,),
            ).fetchall():
                if d_str:
                    covered_dates.add(str(d_str))

        if 'usage_daily_rollups' in tables:
            rcols = _table_columns(cur, 'usage_daily_rollups')
            rexpr = _total_expr(rcols)
            for d_str, total in cur.execute(
                f'''
                SELECT date, COALESCE(SUM({rexpr}), 0)
                FROM usage_daily_rollups
                WHERE date >= ?
                GROUP BY date
                ''',
                (week_str,),
            ).fetchall():
                d_val = str(d_str or '')
                if not d_val or d_val in covered_dates:
                    continue
                val = int(total or 0)
                week_total += val
                if d_val == today_str:
                    today_total += val

        return {
            'available': True,
            'today': max(0, today_total),
            'week': max(0, week_total),
            'updatedAt': now_ts,
        }
    except sqlite3.Error:
        return {
            'available': False,
            'today': 0,
            'week': 0,
            'updatedAt': now_ts,
        }
    finally:
        if con is not None:
            try:
                con.close()
            except Exception:
                pass


def _db_signature(path: Path) -> tuple[int, int, int, int]:
    """Lightweight stat signature for cc-switch.db and its WAL file."""
    sig = []
    for p in (path, Path(str(path) + '-wal')):
        try:
            st = p.stat()
            sig.extend((int(st.st_mtime_ns), int(st.st_size)))
        except OSError:
            sig.extend((0, 0))
    return (sig[0], sig[1], sig[2], sig[3])


class TokenUsageReader:
    """Thread-safe 10-minute cached reader for local cc-switch.db."""

    def __init__(self, db_path: Path | None = None, ttl: float = CACHE_TTL_SECONDS):
        self.db_path = Path(db_path) if db_path is not None else None
        self.ttl = max(1.0, float(ttl))
        self._lock = threading.Lock()
        self._cached: dict | None = None
        self._cached_at = 0.0
        self._cached_day = ''
        self._cached_sig = (0, 0, 0, 0)

    def snapshot(self, force: bool = False) -> dict:
        now_mono = time.monotonic()
        today_str = datetime.date.today().isoformat()
        target = self.db_path if self.db_path is not None else default_db_path()
        sig = _db_signature(target)

        with self._lock:
            if (
                not force
                and self._cached is not None
                and self._cached_day == today_str
                and (now_mono - self._cached_at) < self.ttl
            ):
                # If initial read was 0/unavailable and cc-switch just synced the DB, refresh right away
                is_empty = (not self._cached.get('available')) or (
                    self._cached.get('today', 0) == 0 and self._cached.get('week', 0) == 0
                )
                if not (is_empty and sig != self._cached_sig):
                    return dict(self._cached)

        fresh = query_cc_switch(target)

        with self._lock:
            # Keep previous valid numbers if DB is momentarily locked during a write
            if (
                not fresh.get('available')
                and self._cached is not None
                and self._cached.get('available')
                and self._cached_day == today_str
            ):
                self._cached_at = now_mono - self.ttl + 30.0  # retry in 30s
                return dict(self._cached)
            self._cached = fresh
            self._cached_at = now_mono
            self._cached_day = today_str
            self._cached_sig = sig
            return dict(fresh)


default_reader = TokenUsageReader()


def snapshot(force: bool = False) -> dict:
    return default_reader.snapshot(force=force)
