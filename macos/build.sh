#!/bin/zsh
set -eu
cd "${0:A:h:h}"
APP="dist/화장품 뉴스 스탠드.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" .build/cache
PY=""
for candidate in "$PWD/.venv/bin/python3" /opt/anaconda3/bin/python3 "$(command -v python3)"; do
  if [[ -x "$candidate" ]] && "$candidate" -c 'import sys,bs4,requests; assert sys.version_info >= (3,10)' 2>/dev/null; then
    PY="$candidate"
    break
  fi
done
if [[ -z "$PY" ]]; then
  python3 -m venv .venv
  PY="$PWD/.venv/bin/python3"
  "$PY" -m pip install -r shared/requirements.txt
fi
"$PY" macos/package_app.py "$@"
xcrun swiftc -O -module-cache-path .build/cache -target "$(uname -m)-apple-macosx14.0" -framework AppKit -framework WebKit macos/Stand.swift -o "$APP/Contents/MacOS/Stand"
xcrun swift -module-cache-path .build/cache macos/Icon.swift "$APP/Contents/Resources/Icon.icns"
/usr/bin/codesign --force --deep --sign - "$APP"
/usr/bin/codesign --verify --deep --strict "$APP"
echo "$PWD/$APP"
