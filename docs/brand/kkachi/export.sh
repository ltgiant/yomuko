#!/bin/sh
# Regenerate the 까치 (Kkachi) icon set from source/ and copy it into the apps.
#
#   sh docs/brand/kkachi/export.sh [workDir]
#
# 1. source/build_final.py writes art/ (Icon Composer layers, master.svg, small.svg for 32 px and below,
#    glyph.svg for a toolbar template, colours.json).
# 2. icon-bundle.mjs and render-icons.mjs from the app-naming-and-icon skill build the .icon bundle and the
#    PNG sets. Both find sharp through --project (they search upward from the repo, pnpm store included).
#    Set APP_ICON_SKILL if the skill lives elsewhere.
# 3. The PNGs are copied to the extension, iOS and macOS paths below. art/AppIcon.icon is refreshed too.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
SKILL="${APP_ICON_SKILL:-$HOME/.claude/skills/app-naming-and-icon}/scripts"
WORK=${1:-$(mktemp -d)}
[ -f "$SKILL/render-icons.mjs" ] || { echo "app-naming-and-icon skill not found at $SKILL (set APP_ICON_SKILL)" >&2; exit 1; }

python3 -I "$HERE/source/build_final.py" "$HERE/art"
colour() { python3 -I -c "import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$HERE/art/colours.json" "$1"; }
# standalone assignments so set -e stops on a missing key
BG=$(colour bg)
DARK=$(colour dark_bg)

rm -rf "$WORK/bundle" "$WORK/out"
node "$SKILL/icon-bundle.mjs" "$WORK/bundle" --fill "$BG" --dark-fill "$DARK" --project "$ROOT" \
  "$HERE/art/layers/1-word.svg" "$HERE/art/layers/2-body.svg" "$HERE/art/layers/3-tail-tip.svg" "$HERE/art/layers/4-white.svg"
# No --fg: the iOS asset catalog keeps the light icon only. The magpie is black, so a transparent dark
# variant would hide its body; iOS generates dark and tinted from the light icon instead.
node "$SKILL/render-icons.mjs" "$WORK/bundle/flat-master.png" "$HERE/art/small.svg" "$HERE/art/glyph.svg" "$WORK/out" --project "$ROOT"

OUT="$WORK/out"
for s in 16 32 48 96 128; do cp "$OUT/wxt/public/icon/$s.png" "$ROOT/apps/extension/public/icon/$s.png"; done
rm -f "$ROOT/apps/ios/YomuKo/YomuKo/Assets.xcassets/AppIcon.appiconset/"*.png "$ROOT/apps/macos/YomuKo/YomuKo/Assets.xcassets/AppIcon.appiconset/"*.png
cp "$OUT/xcassets/ios/AppIcon.appiconset/"* "$ROOT/apps/ios/YomuKo/YomuKo/Assets.xcassets/AppIcon.appiconset/"
cp "$OUT/xcassets/macos/AppIcon.appiconset/"* "$ROOT/apps/macos/YomuKo/YomuKo/Assets.xcassets/AppIcon.appiconset/"
cp "$OUT/chrome/icon-128.png" "$ROOT/apps/ios/YomuKo/YomuKo/Assets.xcassets/LargeIcon.imageset/128.png"
cp "$OUT/chrome/icon-128.png" "$ROOT/apps/ios/YomuKo/YomuKo/Resources/Icon.png"
cp "$OUT/chrome/icon-128.png" "$ROOT/apps/macos/YomuKo/YomuKo/Resources/Icon.png"
[ -d "$WORK/bundle/AppIcon.icon" ] || { echo "icon-bundle.mjs wrote no AppIcon.icon" >&2; exit 1; }
rm -rf "$HERE/art/AppIcon.icon" && cp -R "$WORK/bundle/AppIcon.icon" "$HERE/art/AppIcon.icon"
echo "done. contact sheet: $OUT/contact-sheet.png, appearances: $WORK/bundle/previews/strip.png"
