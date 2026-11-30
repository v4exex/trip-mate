"""Stop 훅: 끝내기 전에 backend/에서 uv run pytest를 돌린다.

- 통과하면 그대로 끝낸다.
- 실패하면 끝내지 못하게 막고, 실패 내용을 Claude에게 돌려준다.
- 직전과 같은 실패(FAILED/ERROR 줄이 같음)면 더 막지 않고 끝낸다 — 무한 반복 방지.
"""
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    data = json.load(sys.stdin)
except Exception:
    data = {}

session = str(data.get("session_id", "default"))
state = Path(tempfile.gettempdir()) / f"trip-mate-pytest-{session}.txt"

try:
    proc = subprocess.run(
        ["uv", "run", "pytest", "-q"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    code, output = proc.returncode, proc.stdout + proc.stderr
except subprocess.TimeoutExpired:
    code, output = 1, "pytest가 300초 안에 끝나지 않았다."

if code == 0:
    state.unlink(missing_ok=True)
    sys.exit(0)

# 같은 실패인지 비교할 열쇠: 시간 같은 흔들리는 값을 뺀 FAILED/ERROR 줄
key_lines = [l for l in output.splitlines() if l.startswith(("FAILED", "ERROR"))]
key = hashlib.sha256("\n".join(key_lines or output[-2000:].splitlines()).encode()).hexdigest()

if state.exists() and state.read_text() == key:
    # 같은 실패가 반복됨 → 막지 않고 끝낸다
    print(json.dumps({"systemMessage": "pytest가 같은 이유로 계속 실패해 더 막지 않고 끝냅니다."}))
    sys.exit(0)

state.write_text(key)
print(json.dumps({
    "decision": "block",
    "reason": "uv run pytest -q 가 실패했다. 아래 실패 내용을 보고 고친 뒤 끝내라.\n\n" + output[-4000:],
}, ensure_ascii=False))
