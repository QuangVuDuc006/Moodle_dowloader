import json
import os
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / "extension"
DIST_DIR = ROOT / "dist"
ZIP_PATH = DIST_DIR / "moodle-edge-downloader.zip"

EXCLUDED_NAMES = {".ds_store", "thumbs.db", "desktop.ini"}


def should_exclude(path: Path) -> bool:
    name = path.name.lower()
    if name in EXCLUDED_NAMES:
        return True
    if name.endswith(".test.js") or name.endswith(".test.mjs"):
        return True
    return False


def main() -> int:
    manifest_path = EXT_DIR / "manifest.json"
    if not manifest_path.is_file():
        print(f"ERROR: Missing {manifest_path}", file=sys.stderr)
        return 1

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    DIST_DIR.mkdir(parents=True, exist_ok=True)

    archived_files: list[str] = []
    with zipfile.ZipFile(ZIP_PATH, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(EXT_DIR.rglob("*")):
            if not file_path.is_file() or should_exclude(file_path):
                continue
            rel = file_path.relative_to(EXT_DIR).as_posix()
            zf.write(file_path, arcname=rel)
            archived_files.append(rel)

    # Verify ZIP contents
    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        names = set(zf.namelist())
        assert "manifest.json" in names, "manifest.json must be at ZIP root"
        required = [
            manifest["action"]["default_popup"],
            manifest["background"]["service_worker"],
            *manifest.get("icons", {}).values(),
            *manifest["action"].get("default_icon", {}).values(),
        ]
        for req in required:
            assert req in names, f"Missing referenced file in ZIP: {req}"

    size_kb = ZIP_PATH.stat().st_size / 1024
    print(f"Packaged {len(archived_files)} files -> {ZIP_PATH} ({size_kb:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
