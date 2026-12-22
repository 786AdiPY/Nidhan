from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import uvicorn


def main() -> None:
    root = Path(__file__).resolve().parent
    dist_index = root / "frontend" / "dist" / "index.html"
    if not dist_index.exists():
        npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
        frontend_dir = root / "frontend"
        if not (frontend_dir / "node_modules").exists():
            print("Installing frontend dependencies...")
            subprocess.run([npm_cmd, "install"], cwd=str(frontend_dir), check=True)
        print("Building frontend bundle...")
        subprocess.run([npm_cmd, "run", "build"], cwd=str(frontend_dir), check=True)

    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    print(f"Starting SHAASTRA 2027 Incident Intelligence Platform at http://{host}:{port}")
    uvicorn.run("backend.main:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    main()
