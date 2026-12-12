"""Run from backend with its environment; no DB connection needed."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.main import create_app

out = ROOT / "contracts/openapi.json"
out.write_text(
    json.dumps(create_app().openapi(), ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
    newline="\n",
)
print(out)
