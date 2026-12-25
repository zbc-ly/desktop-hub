"""Lightweight Antigravity lifecycle hook reporter.

Reads hook JSON payload from stdin, posts a fast non-blocking update to the
local Desktop Hub endpoint, and always prints `{}` so it never blocks the agent.
"""
import json
import os
import sys
import urllib.request


def main():
    port = os.environ.get('HUB_AI_PORT', '8789').strip()
    url = f'http://127.0.0.1:{port}/api/ai/event'
    try:
        raw = sys.stdin.read()
        data = json.loads(raw) if raw.strip() else {}
    except Exception:
        data = {}

    event = data.get('hookEventName', '')
    tool = ''
    if isinstance(data.get('toolCall'), dict):
        tool = str(data['toolCall'].get('name', ''))

    step = None
    if 'stepIdx' in data and isinstance(data['stepIdx'], int):
        step = data['stepIdx']
    elif 'invocationNum' in data and isinstance(data['invocationNum'], int):
        step = data['invocationNum'] + 1

    reason = str(data.get('terminationReason', ''))
    error = str(data.get('error', ''))
    if event == 'Stop' and reason in ('ERROR', 'MAX_INVOCATIONS', 'MAX_TOKEN_BUDGET_EXCEEDED') and not error:
        error = f'执行结束: {reason}'

    payload = {
        'app': 'antigravity',
        'event': event,
        'detail': tool,
        'step': step,
        'error': error,
    }

    try:
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        req = urllib.request.Request(
            url,
            data=body,
            headers={
                'Content-Type': 'application/json',
                'Origin': f'http://127.0.0.1:{port}',
            },
            method='POST',
        )
        with opener.open(req, timeout=0.35):
            pass
    except Exception:
        pass

    sys.stdout.write('{}\n')


if __name__ == '__main__':
    main()
