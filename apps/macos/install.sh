#!/bin/sh
# 빌드한 Mac 앱을 ~/Applications에 설치한다. 빌드 폴더의 앱은 등록을 풀고 지운다: 시스템이 빌드 결과물도
# 앱으로 등록하므로 남겨 두면 Safari에 YomuKo 확장이 여러 개 떠서 함께 돈다 (같은 단어를 각자 찾고
# 이미지도 각자 읽는다)
set -eu
cd "$(dirname "$0")"
BUILT=build/Build/Products/Debug/YomuKo.app
TARGET="$HOME/Applications/YomuKo.app"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

mkdir -p "$HOME/Applications"
# 메뉴 막대에 남아 있는 설치본을 끈다 (새 앱과 함께 돌면 단축키가 두 번 잡힌다)
pkill -f "$TARGET/Contents/MacOS/YomuKo" 2>/dev/null && sleep 1 || true
rm -rf "$TARGET"
ditto "$BUILT" "$TARGET"
pluginkit -r "$BUILT/Contents/PlugIns/YomuKo Extension.appex" 2>/dev/null || true
"$LSREGISTER" -u "$BUILT" 2>/dev/null || true
rm -rf "$BUILT"
"$LSREGISTER" -f "$TARGET"
printf '\n✓ Mac 앱 설치 완료 (~/Applications/YomuKo.app). Safari를 다시 열고 설정 → 확장 프로그램에서 YomuKo를 켜고, YomuKo 앱을 다시 여세요\n'
