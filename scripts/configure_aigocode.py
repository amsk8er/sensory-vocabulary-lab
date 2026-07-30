#!/usr/bin/env python3
"""Safely configure one AIGoCode key for both text and image generation."""

from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
import tempfile
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))

import server  # noqa: E402


def verify_key(key: str) -> tuple[bool, str]:
    request = Request(
        f"{server.AIGOCODE_API_BASE}/models",
        headers={
            "Authorization": f"Bearer {key}",
            "Accept": "application/json",
            "User-Agent": server.CLIENT_USER_AGENT,
        },
    )
    try:
        with urlopen(request, timeout=30) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        return False, f"AIGoCode 返回 HTTP {exc.code}，请检查 Key 是否有效、分组是否可用。"
    except (URLError, TimeoutError):
        return False, "暂时无法连接 AIGoCode，请检查网络后重试。"
    except (UnicodeDecodeError, json.JSONDecodeError):
        return False, "AIGoCode 返回了无法读取的模型列表。"

    models = {
        str(item.get("id") or "")
        for item in payload.get("data", [])
        if isinstance(item, dict)
    }
    missing = [
        model
        for model in (server.AIGOCODE_TEXT_MODEL, server.AIGOCODE_IMAGE_MODEL)
        if model not in models
    ]
    if missing:
        return False, "这个 Key 的模型分组缺少：" + "、".join(missing)
    return True, "Key 有效，文本与生图模型均可用。"


def write_private(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        path.parent.chmod(0o700)
    except OSError:
        pass
    descriptor, temporary_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        dir=path.parent,
        text=True,
    )
    temporary = Path(temporary_name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(content)
        os.chmod(temporary, 0o600)
        os.replace(temporary, path)
        try:
            path.chmod(0o600)
        except OSError:
            pass
    finally:
        temporary.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="把 AIGoCode Key 安全保存到当前用户的私有配置目录。"
    )
    parser.add_argument(
        "--skip-check",
        action="store_true",
        help="不联网验证模型权限，只保存配置。",
    )
    args = parser.parse_args()

    print("AIGoCode Key 不会显示在屏幕上，也不会写入项目或 Git。")
    key = getpass.getpass("请粘贴 AIGoCode API Key：").strip()
    if len(key) < 20 or any(character.isspace() for character in key):
        print("Key 格式看起来不正确，未保存。", file=sys.stderr)
        return 1

    if not args.skip_check:
        valid, message = verify_key(key)
        print(message)
        if not valid:
            print("未保存任何凭证。", file=sys.stderr)
            return 1

    config = {
        "provider": "aigocode",
        "api_base": server.AIGOCODE_API_BASE,
        "text_model": server.AIGOCODE_TEXT_MODEL,
        "image_model": server.AIGOCODE_IMAGE_MODEL,
        "image_endpoint": "images/generations",
        "image_size": "1536x1024",
        "image_quality": "medium",
    }
    write_private(
        server.config_path(),
        json.dumps(config, ensure_ascii=False, indent=2) + "\n",
    )
    write_private(server.key_path(), key + "\n")

    print(f"配置已保存：{server.config_path()}")
    print(f"Key 已保存到私有文件：{server.key_path()}")
    print("现在运行：python3 server.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
