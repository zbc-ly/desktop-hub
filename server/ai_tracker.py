"""Today's earliest boot time helper and AI runtime tracker (Antigravity + Codex)."""
import datetime
import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path

import psutil

NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
DONE_HOLD_SECONDS = 60.0
AGY_ACTIVE_WINDOW = 240.0
CODEX_ACTIVE_WINDOW = 300.0
TAIL_BYTES = 262144  # 256 KB default tail
TAIL_MAX_BYTES = 2097152  # 2 MB fallback when a single JSONL line exceeds 256 KB

_THINK_KEYWORDS = ('思考', '规划', '推理', '分析', '读取', '检索', '查找', '搜索', '接收')
_EXEC_KEYWORDS = ('执行', '命令', '编辑', '写入', '修改', '调度', '推进', '输出', '工具')


def classify_activity(status, detail='', duration=0, step=0):
    """Derive a concrete UI activity strictly from real status/detail/duration/step."""
    st = str(status or 'idle').lower()
    if st in ('offline', 'idle', 'done', 'error', 'waiting'):
        return st
    if st != 'running':
        return 'idle'
    if int(duration or 0) >= 45 or int(step or 0) >= 6:
        return 'sprinting'
    text = str(detail or '')
    if any(k in text for k in _EXEC_KEYWORDS):
        return 'executing'
    if any(k in text for k in _THINK_KEYWORDS):
        return 'thinking'
    return 'executing'

_boot_cache_day = None
_boot_cache_val = None
_boot_lock = threading.Lock()

_STEP_LABELS = {
    'PLANNER_RESPONSE': '思考与规划',
    'RUN_COMMAND': '执行命令',
    'VIEW_FILE': '读取文件',
    'READ_FILE': '读取文件',
    'EDIT_FILE': '编辑代码',
    'WRITE_FILE': '写入文件',
    'GREP_SEARCH': '检索代码',
    'FIND_BY_NAME': '查找文件',
    'SEARCH_WEB': '搜索资料',
    'INVOKE_SUBAGENT': '调度子任务',
    'USER_INPUT': '接收新指令',
}

_TOOL_LABELS = {
    'run_command': '执行命令',
    'read_file': '读取文件',
    'edit_file': '编辑代码',
    'write_file': '写入文件',
    'search_web': '搜索资料',
    'invoke_subagent': '调度子任务',
    'shell': '执行命令',
    'shell_command': '执行命令',
    'exec_command': '执行命令',
    'apply_patch': '修改代码',
}


def _parse_iso_ts(text):
    if not text or not isinstance(text, str):
        return None
    s = text.strip()
    if s.endswith('Z'):
        s = s[:-1] + '+00:00'
    s = re.sub(r'(\.\d{6})\d+', r'\1', s)
    try:
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.timestamp()
    except ValueError:
        return None


def today_earliest_boot():
    """Return earliest boot/wake time for today as {'label': 'HH:MM', 'ts': int}."""
    global _boot_cache_day, _boot_cache_val

    local_now = datetime.datetime.now().astimezone()
    today_key = local_now.strftime('%Y-%m-%d')
    with _boot_lock:
        if _boot_cache_day == today_key and _boot_cache_val is not None:
            return dict(_boot_cache_val)

    midnight_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    midnight_utc = midnight_local.astimezone(datetime.timezone.utc)
    utc_str = midnight_utc.strftime('%Y-%m-%dT%H:%M:%S.000Z')

    candidates = []
    boot_ts = psutil.boot_time()
    if boot_ts >= midnight_local.timestamp():
        candidates.append(boot_ts)

    query = f"*[System[(EventID=12 or EventID=6005 or EventID=1) and TimeCreated[@SystemTime>='{utc_str}']]]"
    try:
        res = subprocess.run(
            ['wevtutil', 'qe', 'System', f'/q:{query}', '/f:xml', '/c:40'],
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
            timeout=3.0,
            creationflags=NO_WINDOW,
        )
        if res.returncode == 0 and res.stdout:
            for match in re.findall(r"SystemTime='([^']+)'", res.stdout):
                ts = _parse_iso_ts(match)
                if ts is not None and ts >= midnight_local.timestamp():
                    candidates.append(ts)
    except Exception:
        pass

    if candidates:
        earliest = min(candidates)
        dt = datetime.datetime.fromtimestamp(earliest).astimezone()
        result = {'label': dt.strftime('%H:%M'), 'ts': int(earliest)}
    else:
        dt = datetime.datetime.fromtimestamp(boot_ts).astimezone()
        result = {'label': dt.strftime('%m-%d %H:%M'), 'ts': int(boot_ts)}

    with _boot_lock:
        _boot_cache_day = today_key
        _boot_cache_val = result
    return dict(result)


def _read_tail_lines(path, max_bytes=TAIL_BYTES):
    try:
        size = path.stat().st_size
        window = max_bytes
        while True:
            with path.open('rb') as f:
                if size > window:
                    f.seek(size - window)
                    f.readline()
                raw = f.read().decode('utf-8', errors='replace')
            lines = [ln for ln in raw.splitlines() if ln.strip()]
            if lines or size <= window or window >= TAIL_MAX_BYTES:
                return lines
            window = min(TAIL_MAX_BYTES, window * 4)
    except OSError:
        return []


def _running_process_names():
    names = set()
    try:
        for proc in psutil.process_iter(['name']):
            n = (proc.info.get('name') or '').lower()
            if n:
                names.add(n)
    except Exception:
        pass
    return names


def _recent_files(roots, pattern, limit=6, exclude_names=()):
    found = []
    seen = set()
    for root in roots:
        if not root or not root.exists():
            continue
        try:
            for p in root.rglob(pattern):
                if p.name in exclude_names:
                    continue
                key = str(p).lower()
                if key in seen:
                    continue
                seen.add(key)
                try:
                    mt = p.stat().st_mtime
                    found.append((mt, p))
                except OSError:
                    continue
        except OSError:
            continue
    found.sort(key=lambda item: item[0], reverse=True)
    return found[:limit]


def _inspect_antigravity_file(path, mtime, now):
    age = max(0.0, now - mtime)
    lines = _read_tail_lines(path)
    events = []
    for ln in lines[-80:]:
        try:
            events.append(json.loads(ln))
        except ValueError:
            continue
    if not events:
        return None

    last = events[-1]
    step_type = str(last.get('type', '')).upper()
    step_status = str(last.get('status', '')).upper()

    turn_start_ts = 0
    turn_steps = 0
    for ev in reversed(events):
        turn_steps += 1
        if str(ev.get('type', '')).upper() == 'USER_INPUT':
            turn_start_ts = int(_parse_iso_ts(ev.get('created_at')) or mtime)
            break

    waiting_user = (
        step_type in ('ASK_QUESTION', 'REQUEST_FEEDBACK', 'WAIT_USER')
        and step_status not in ('DONE', 'COMPLETED', 'CANCELED', 'CANCELLED', 'ERROR')
        and age < AGY_ACTIVE_WINDOW
    )
    in_flight = waiting_user or (
        (step_status not in ('DONE', 'COMPLETED', 'CANCELED', 'CANCELLED', 'ERROR', '') and age < AGY_ACTIVE_WINDOW)
        or (step_type in ('USER_INPUT', 'GENERIC', 'RUN_COMMAND', 'VIEW_FILE', 'READ_FILE', 'EDIT_FILE', 'WRITE_FILE') and age < AGY_ACTIVE_WINDOW)
        or (step_type == 'PLANNER_RESPONSE' and bool(last.get('tool_calls')) and age < AGY_ACTIVE_WINDOW)
        or (age < 4.0)
    )

    tail_types = [f"{ev.get('type')}:{ev.get('status', '')}" for ev in events[-6:]]
    return {
        'path': path.name,
        'age': round(age, 1),
        'mtime': mtime,
        'in_flight': in_flight,
        'waiting_user': waiting_user,
        'step_type': step_type,
        'turn_steps': max(1, turn_steps),
        'turn_start_ts': turn_start_ts,
        'tail_types': tail_types,
    }


def _probe_antigravity_logs(home, proc_names, prev_state, now):
    is_open = any(n in proc_names for n in ('antigravity.exe', 'antigravity'))
    brain = home / '.gemini' / 'antigravity' / 'brain'
    files = _recent_files([brain], 'transcript.jsonl', limit=4)
    if not files:
        return {
            'status': 'idle' if is_open else 'offline',
            'detail': '当前空闲 · 等待任务' if is_open else '应用未启动',
            'step': 0,
            'progress': 0,
            'startedAt': 0,
            'finishedAt': prev_state.get('finishedAt', 0),
            'duration': prev_state.get('duration', 0),
            'source': 'process',
        }

    inspected = []
    for mt, p in files:
        info = _inspect_antigravity_file(p, mt, now)
        if info:
            inspected.append(info)

    if not inspected:
        return {
            'status': 'idle' if is_open else 'offline',
            'detail': '当前空闲 · 等待任务' if is_open else '应用未启动',
            'step': 0,
            'progress': 0,
            'startedAt': 0,
            'finishedAt': prev_state.get('finishedAt', 0),
            'duration': 0,
            'source': 'log',
        }

    running_list = [i for i in inspected if i['in_flight']]
    if running_list:
        cur = running_list[0]
        started_at = prev_state.get('startedAt') or cur['turn_start_ts'] or int(cur['mtime'])
        dur = max(0, int(now - started_at))
        if cur.get('waiting_user'):
            return {
                'status': 'waiting',
                'activity': 'waiting',
                'detail': '等待用户确认 · 点击处理',
                'step': cur['turn_steps'],
                'progress': min(95, 20 + cur['turn_steps'] * 10),
                'startedAt': int(started_at),
                'finishedAt': prev_state.get('finishedAt', 0),
                'duration': dur,
                'source': 'log',
            }
        label = _STEP_LABELS.get(cur['step_type'], '处理任务')
        extra = f' ({len(running_list)} 会话)' if len(running_list) > 1 else ''
        pct = min(94, 15 + cur['turn_steps'] * 12)
        detail = f"{label} · 第 {cur['turn_steps']} 步{extra}"
        return {
            'status': 'running',
            'activity': classify_activity('running', detail, dur, cur['turn_steps']),
            'detail': detail,
            'step': cur['turn_steps'],
            'progress': pct,
            'startedAt': int(started_at),
            'finishedAt': prev_state.get('finishedAt', 0),
            'duration': dur,
            'source': 'log',
        }

    latest = inspected[0]
    finished_at = int(latest['mtime'])
    if latest['age'] <= DONE_HOLD_SECONDS and (prev_state.get('status') in ('running', 'done') or latest['step_type'] == 'PLANNER_RESPONSE'):
        started_at = prev_state.get('startedAt') or latest['turn_start_ts'] or finished_at
        duration = prev_state.get('duration') if prev_state.get('status') == 'done' else max(1, int(finished_at - started_at))
        return {
            'status': 'done',
            'detail': f"本轮已完成 · 共 {latest['turn_steps']} 步",
            'step': latest['turn_steps'],
            'progress': 100,
            'startedAt': 0,
            'finishedAt': finished_at,
            'duration': duration,
            'source': 'log',
        }

    last_done = prev_state.get('finishedAt') or finished_at
    return {
        'status': 'idle' if is_open else 'offline',
        'detail': '空闲待命' if is_open else '应用未启动',
        'step': 0,
        'progress': 0,
        'startedAt': 0,
        'finishedAt': last_done,
        'duration': 0,
        'source': 'log',
    }


def _codex_roots(home):
    roots = []
    env_home = os.environ.get('CODEX_HOME', '').strip()
    if env_home:
        roots.append(Path(env_home) / 'sessions')
    roots.append(home / '.codex' / 'sessions')
    return roots


def _inspect_codex_file(path, mtime, now):
    age = max(0.0, now - mtime)
    lines = _read_tail_lines(path)
    events = []
    for ln in lines[-120:]:
        try:
            events.append(json.loads(ln))
        except ValueError:
            continue
    if not events:
        return None

    turn_active = False
    turn_completed = False
    turn_aborted = False
    turn_steps = 0
    turn_start_ts = 0
    last_action = '思考推理'
    tail_types = []

    for ev in events:
        ev_type = str(ev.get('type', ''))
        payload = ev.get('payload') if isinstance(ev.get('payload'), dict) else {}
        p_type = str(payload.get('type', ''))
        kind = f'{ev_type}:{p_type}' if p_type else ev_type
        tail_types.append(kind)
        ts = _parse_iso_ts(ev.get('timestamp')) or 0

        # Explicit turn completion / abort markers
        if (
            ev_type in ('task_complete', 'turn_complete', 'agent-turn-complete')
            or p_type in ('task_complete', 'turn_complete', 'agent-turn-complete')
        ):
            turn_active = False
            turn_completed = True
            turn_aborted = False
            continue
        if ev_type in ('turn_aborted', 'error') or p_type in ('turn_aborted', 'error'):
            turn_active = False
            turn_completed = False
            turn_aborted = True
            continue

        # Explicit turn start markers
        if (
            ev_type in ('task_started', 'turn_started', 'turn_context')
            or p_type in ('task_started', 'turn_started', 'user_message')
            or (ev_type == 'response_item' and p_type == 'message' and payload.get('role') == 'user')
        ):
            turn_active = True
            turn_completed = False
            turn_aborted = False
            if p_type in ('task_started', 'turn_started', 'user_message') or ev_type in ('task_started', 'turn_started'):
                turn_steps = max(1, turn_steps if turn_active and turn_steps else 1)
                if ts:
                    turn_start_ts = int(ts)
                last_action = '思考推理'
            continue

        # Mid-turn active progress markers
        if p_type in ('agent_reasoning', 'reasoning') or ev_type == 'reasoning':
            turn_active = True
            turn_completed = False
            turn_aborted = False
            turn_steps += 1
            last_action = '深度思考'
        elif p_type in (
            'function_call', 'custom_tool_call', 'local_shell_call', 'web_search_call',
            'exec_command_begin', 'patch_apply_begin', 'mcp_tool_call_begin', 'web_search_begin',
        ):
            turn_active = True
            turn_completed = False
            turn_aborted = False
            turn_steps += 1
            tool = str(payload.get('name', '') or p_type).lower()
            if 'exec_command' in tool or 'shell' in tool:
                last_action = '执行命令'
            elif 'patch' in tool:
                last_action = '修改代码'
            elif 'search' in tool:
                last_action = '搜索资料'
            else:
                last_action = _TOOL_LABELS.get(tool, f'执行 {tool}' if tool else '执行工具')
        elif p_type in (
            'function_call_output', 'custom_tool_call_output', 'local_shell_call_output',
            'exec_command_end', 'exec_command_output_delta', 'patch_apply_end',
            'mcp_tool_call_end', 'web_search_end', 'token_count', 'item_completed',
        ) or ev_type == 'token_usage_record':
            turn_active = True
            turn_completed = False
            turn_aborted = False
            if p_type == 'item_completed':
                turn_steps += 1
                last_action = '推进步骤'
            elif p_type != 'token_count' and ev_type != 'token_usage_record':
                last_action = '分析结果'
        elif ev_type == 'event_msg' and p_type == 'agent_message':
            # Agent streamed commentary/reply; keep active until explicit task_complete
            # (some Codex versions emit agent_message before final task_complete)
            if turn_active:
                last_action = '输出回复'

    return {
        'path': path.name,
        'age': round(age, 1),
        'mtime': mtime,
        'turn_active': turn_active,
        'turn_completed': turn_completed,
        'turn_aborted': turn_aborted,
        'turn_steps': max(1, turn_steps),
        'turn_start_ts': turn_start_ts,
        'last_action': last_action,
        'tail_types': tail_types[-8:],
    }


def _probe_codex_logs(home, proc_names, prev_state, now):
    is_open = any(n in ('codex.exe', 'codex') for n in proc_names)
    files = _recent_files(
        _codex_roots(home),
        '*.jsonl',
        limit=6,
        exclude_names=('session_index.jsonl', 'history.jsonl'),
    )
    if not files:
        return {
            'status': 'idle' if is_open else 'offline',
            'detail': '当前空闲 · 等待任务' if is_open else '应用未启动',
            'step': 0,
            'progress': 0,
            'startedAt': 0,
            'finishedAt': prev_state.get('finishedAt', 0),
            'duration': 0,
            'source': 'process',
        }

    inspected = []
    for mt, p in files:
        info = _inspect_codex_file(p, mt, now)
        if info:
            inspected.append(info)

    if not inspected:
        return {
            'status': 'idle' if is_open else 'offline',
            'detail': '空闲待命' if is_open else '应用未启动',
            'step': 0,
            'progress': 0,
            'startedAt': 0,
            'finishedAt': prev_state.get('finishedAt', 0),
            'duration': 0,
            'source': 'log',
        }

    # If ANY recent Codex session has an unfinished turn and Codex is alive, stay running up to 5 min
    max_window = CODEX_ACTIVE_WINDOW if is_open else 20.0
    running_list = [i for i in inspected if (i['turn_active'] and i['age'] < max_window) or i['age'] < 4.0]
    if running_list:
        cur = running_list[0]
        started_at = prev_state.get('startedAt') or cur['turn_start_ts'] or int(cur['mtime'])
        extra = f' ({len(running_list)} 会话)' if len(running_list) > 1 else ''
        pct = min(94, 15 + cur['turn_steps'] * 10)
        return {
            'status': 'running',
            'detail': f"{cur['last_action']} · 第 {cur['turn_steps']} 步{extra}",
            'step': cur['turn_steps'],
            'progress': pct,
            'startedAt': int(started_at),
            'finishedAt': prev_state.get('finishedAt', 0),
            'duration': max(0, int(now - started_at)),
            'source': 'log',
        }

    latest = inspected[0]
    finished_at = int(latest['mtime'])
    if (latest['turn_completed'] or latest['turn_aborted']) and latest['age'] <= DONE_HOLD_SECONDS:
        started_at = prev_state.get('startedAt') or latest['turn_start_ts'] or finished_at
        duration = prev_state.get('duration') if prev_state.get('status') in ('done', 'error') else max(1, int(finished_at - started_at))
        if latest['turn_aborted']:
            return {
                'status': 'error',
                'detail': '任务已中断',
                'step': latest['turn_steps'],
                'progress': 100,
                'startedAt': 0,
                'finishedAt': finished_at,
                'duration': duration,
                'source': 'log',
            }
        return {
            'status': 'done',
            'detail': f"本轮已完成 · 共 {latest['turn_steps']} 步",
            'step': latest['turn_steps'],
            'progress': 100,
            'startedAt': 0,
            'finishedAt': finished_at,
            'duration': duration,
            'source': 'log',
        }

    last_done = prev_state.get('finishedAt') or finished_at
    alive = is_open or latest['age'] < 1800
    return {
        'status': 'idle' if alive else 'offline',
        'detail': '空闲待命' if alive else '应用未启动',
        'step': 0,
        'progress': 0,
        'startedAt': 0,
        'finishedAt': last_done,
        'duration': 0,
        'source': 'log',
    }


class AiTracker:
    """Combines explicit hook events with automatic local log/process detection."""

    def __init__(self, apps=('antigravity',), home=None):
        self.apps = tuple(apps)
        self.home = Path(home) if home else Path.home()
        self._lock = threading.Lock()
        self._hook_states = {}
        self._last_states = {}
        self._acked_until = {}

    def record_event(self, app_id, event, detail='', step=None, progress=None, error=''):
        """Record an explicit lifecycle event from a hook (PreInvocation/PreToolUse/Stop)."""
        app_id = str(app_id or 'antigravity').lower()
        now = time.time()
        with self._lock:
            prev = dict(self._hook_states.get(app_id) or self._last_states.get(app_id) or {})
            ev = str(event or '').strip()

            if ev in ('PreInvocation', 'PreToolUse', 'PostToolUse', 'UserPromptSubmit', 'PreModelRequest', 'running', 'start'):
                started_at = prev.get('startedAt') if prev.get('status') == 'running' else int(now)
                next_step = int(step) if step is not None else int(prev.get('step', 0)) + (1 if ev in ('PreInvocation', 'PreToolUse', 'PreModelRequest') else 0)
                next_step = max(1, next_step)
                if detail:
                    label = _TOOL_LABELS.get(detail.lower(), detail)
                elif ev in ('PreInvocation', 'PreModelRequest', 'UserPromptSubmit'):
                    label = '思考与规划'
                else:
                    label = prev.get('detail') or '执行任务'
                pct = int(progress) if progress is not None else min(94, 15 + next_step * 12)
                state = {
                    'status': 'running',
                    'detail': f'{label} · 第 {next_step} 步',
                    'step': next_step,
                    'progress': max(5, min(98, pct)),
                    'startedAt': int(started_at),
                    'finishedAt': prev.get('finishedAt', 0),
                    'duration': max(0, int(now - started_at)),
                    'source': 'hook',
                    'updatedAt': now,
                }
            elif ev in ('waiting', 'wait_user', 'ask_user', 'AskQuestion', 'RequestFeedback'):
                started_at = prev.get('startedAt') or int(now)
                next_step = int(step) if step is not None else max(1, int(prev.get('step', 1)))
                pct = int(progress) if progress is not None else max(20, int(prev.get('progress', 50)))
                state = {
                    'status': 'waiting',
                    'activity': 'waiting',
                    'detail': detail or '等待用户确认',
                    'step': next_step,
                    'progress': max(5, min(98, pct)),
                    'startedAt': int(started_at),
                    'finishedAt': prev_state.get('finishedAt', 0) if False else prev.get('finishedAt', 0),
                    'duration': max(0, int(now - started_at)),
                    'source': 'hook',
                    'updatedAt': now,
                }
            elif ev in ('Stop', 'done', 'complete', 'agent-turn-complete', 'error'):
                is_err = ev == 'error' or bool(error)
                started_at = prev.get('startedAt') or int(now)
                duration = max(1, int(now - started_at))
                total_steps = max(1, int(step or prev.get('step', 1)))
                state = {
                    'status': 'error' if is_err else 'done',
                    'detail': (error or '任务执行异常') if is_err else (detail or f'本轮已完成 · 共 {total_steps} 步'),
                    'step': total_steps,
                    'progress': 100,
                    'startedAt': 0,
                    'finishedAt': int(now),
                    'duration': duration,
                    'source': 'hook',
                    'updatedAt': now,
                }
            else:
                state = {
                    'status': 'idle',
                    'detail': detail or '空闲待命',
                    'step': 0,
                    'progress': 0,
                    'startedAt': 0,
                    'finishedAt': prev.get('finishedAt', 0),
                    'duration': 0,
                    'source': 'hook',
                    'updatedAt': now,
                }

            self._hook_states[app_id] = state
            self._last_states[app_id] = state
            return dict(state)

    def acknowledge(self, app_id):
        """User tapped a Done/Error card to return it to Idle immediately."""
        app_id = str(app_id or '').lower()
        now = time.time()
        with self._lock:
            self._acked_until[app_id] = int(now) + 2
            cur = self._hook_states.get(app_id)
            if cur and cur.get('status') in ('done', 'error', 'waiting'):
                cur['status'] = 'idle'
                cur['detail'] = '空闲待命'
                cur['progress'] = 0
                cur['updatedAt'] = now

    def diagnostics(self):
        """Return safe metadata-only debug info (file names & event types, no chat text)."""
        now = time.time()
        proc_names = _running_process_names()
        info = {
            'codexProcs': sorted([n for n in proc_names if 'codex' in n]),
            'antigravityProcs': sorted([n for n in proc_names if 'antigravity' in n]),
            'codexFiles': [],
            'antigravityFiles': [],
        }
        for mt, p in _recent_files(_codex_roots(self.home), '*.jsonl', limit=3, exclude_names=('session_index.jsonl', 'history.jsonl')):
            insp = _inspect_codex_file(p, mt, now)
            if insp:
                info['codexFiles'].append({
                    'file': str(p.relative_to(p.parents[min(3, len(p.parents) - 1)])),
                    'ageSec': insp['age'],
                    'active': insp['turn_active'],
                    'completed': insp['turn_completed'],
                    'tailTypes': insp['tail_types'],
                })
        brain = self.home / '.gemini' / 'antigravity' / 'brain'
        for mt, p in _recent_files([brain], 'transcript.jsonl', limit=2):
            insp = _inspect_antigravity_file(p, mt, now)
            if insp:
                info['antigravityFiles'].append({
                    'file': p.parents[2].name if len(p.parents) > 2 else p.name,
                    'ageSec': insp['age'],
                    'inFlight': insp['in_flight'],
                    'tailTypes': insp['tail_types'],
                })
        return info

    def snapshot(self):
        now = time.time()
        proc_names = _running_process_names()
        result = {}
        with self._lock:
            for app_id in self.apps:
                hook = self._hook_states.get(app_id)
                prev = self._last_states.get(app_id, {})
                state = None

                if hook:
                    age = now - hook.get('updatedAt', 0)
                    st = hook.get('status')
                    if st in ('running', 'waiting') and age < 300:
                        state = dict(hook)
                        state['duration'] = max(0, int(now - (state.get('startedAt') or now)))
                    elif st in ('done', 'error') and age <= DONE_HOLD_SECONDS:
                        state = dict(hook)
                    elif st == 'idle' and age < 15:
                        state = dict(hook)

                if state is None:
                    if app_id == 'antigravity':
                        state = _probe_antigravity_logs(self.home, proc_names, prev, now)
                    elif app_id == 'codex':
                        state = _probe_codex_logs(self.home, proc_names, prev, now)
                    else:
                        state = {
                            'status': 'idle',
                            'detail': '空闲待命',
                            'step': 0,
                            'progress': 0,
                            'startedAt': 0,
                            'finishedAt': 0,
                            'duration': 0,
                            'source': 'none',
                        }

                acked = self._acked_until.get(app_id, 0)
                if state.get('status') in ('done', 'error') and state.get('finishedAt', 0) <= acked:
                    state = dict(state)
                    state['status'] = 'idle'
                    state['detail'] = '空闲待命'
                    state['progress'] = 0

                state['id'] = app_id
                state['name'] = 'Antigravity' if app_id == 'antigravity' else 'Codex (GPT)'
                state['activity'] = classify_activity(
                    state.get('status'),
                    state.get('detail'),
                    state.get('duration'),
                    state.get('step'),
                )
                state.pop('updatedAt', None)
                self._last_states[app_id] = state
                result[app_id] = state
        return result
