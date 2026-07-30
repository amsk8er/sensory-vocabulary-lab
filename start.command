#!/bin/zsh
set -e
cd -- "${0:A:h}"
if ! python3 -c 'import server; raise SystemExit(0 if server.api_key() else 1)'; then
  echo "尚未配置 AIGoCode Key。先运行："
  echo "  python3 scripts/configure_aigocode.py"
  echo
  echo "也可以继续使用内置演示词包。"
fi
python3 server.py
