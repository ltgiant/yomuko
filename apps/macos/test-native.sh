#!/bin/sh
# Mac 앱 스냅샷 모드 네이티브 테스트: 선택 영역 픽셀 좌표, 단축키 규칙, 권한 상태 전이, 붙여넣기 순서·크기 제한,
# 이미지 준비, 일본어 OCR. 앱을 실행하지 않고 화면 기록 권한·일반 클립보드도 쓰지 않는다 (Xcode 필요).
# 사용법: sh apps/macos/test-native.sh [출력 폴더]
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/yomuko-native-tests}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
cd "$DIR"
# 앱 대상과 같은 동시성 설정 (Swift 5, 기본 MainActor, approachable concurrency)
xcrun swiftc -O -target "$(uname -m)-apple-macos14.0" -swift-version 5 -default-isolation MainActor \
  -enable-upcoming-feature NonisolatedNonsendingByDefault -enable-upcoming-feature InferIsolatedConformances \
  -enable-upcoming-feature MemberImportVisibility \
  YomuKo/YomuKo/SelectionGeometry.swift YomuKo/YomuKo/HotKey.swift YomuKo/YomuKo/ScreenAccess.swift \
  YomuKo/YomuKo/ImageInput.swift \
  ../apple/Shared/SnapshotStore.swift ../apple/Shared/TextRecognizer.swift NativeTests/*.swift -o "$OUT/native-tests"
"$OUT/native-tests" "$OUT"
