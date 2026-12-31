#!/bin/bash
set -euo pipefail

# Build standalone SyncDeck macOS app (.app and .dmg) with the SyncDeck icon
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

echo "=== SyncDeck macOS App Builder ==="

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Warning: Building a macOS .app/.dmg works best on macOS (current OS: $(uname -s))."
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required. Install Node.js 20+ from https://nodejs.org or via brew install node."
  exit 1
fi
echo "Node: $(node -v)"

# Check rsync version safely (avoid SIGPIPE from head under pipefail)
RSYNC_BIN=""
for candidate in /opt/homebrew/bin/rsync /usr/local/bin/rsync "$(command -v rsync 2>/dev/null || true)"; do
  if [[ -n "$candidate" && -x "$candidate" ]]; then
    RSYNC_BIN="$candidate"
    break
  fi
done

if [[ -n "$RSYNC_BIN" ]]; then
  RSYNC_VER="$("$RSYNC_BIN" --version 2>&1 | sed -n '1p' || true)"
  echo "Detected rsync ($RSYNC_BIN): ${RSYNC_VER:-unknown}"
  if echo "${RSYNC_VER:-}" | grep -qiE "openrsync|version 2\."; then
    echo "Tip: macOS pre-installed rsync lacks --info=progress2."
    echo "     Upgrade with Homebrew: brew install rsync"
  fi
else
  echo "Warning: rsync not found in PATH."
fi

# Install project dependencies if needed
if [[ ! -d "node_modules" ]]; then
  echo "Installing dependencies..."
  npm install
fi

# Ensure Electron and electron-builder are available locally
if [[ ! -d "node_modules/electron" ]] || [[ ! -d "node_modules/electron-builder" ]]; then
  echo "Installing Electron and electron-builder..."
  npm install --no-save electron electron-builder
fi

# Generate native macOS .icns icon from public/app-icon.png
ICON_PNG="$PROJECT_DIR/public/app-icon.png"
ICON_DIR="$PROJECT_DIR/electron/resources"
ICON_ICNS="$ICON_DIR/icon.icns"
mkdir -p "$ICON_DIR"

if [[ -f "$ICON_PNG" ]] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  echo "Generating macOS icon ($ICON_ICNS)..."
  TMP_DIR="$(mktemp -d)"
  ICONSET_DIR="$TMP_DIR/SyncDeck.iconset"
  mkdir -p "$ICONSET_DIR"
  sips -z 16 16     "$ICON_PNG" --out "$ICONSET_DIR/icon_16x16.png"      >/dev/null
  sips -z 32 32     "$ICON_PNG" --out "$ICONSET_DIR/icon_16x16@2x.png"   >/dev/null
  sips -z 32 32     "$ICON_PNG" --out "$ICONSET_DIR/icon_32x32.png"      >/dev/null
  sips -z 64 64     "$ICON_PNG" --out "$ICONSET_DIR/icon_32x32@2x.png"   >/dev/null
  sips -z 128 128   "$ICON_PNG" --out "$ICONSET_DIR/icon_128x128.png"    >/dev/null
  sips -z 256 256   "$ICON_PNG" --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
  sips -z 256 256   "$ICON_PNG" --out "$ICONSET_DIR/icon_256x256.png"    >/dev/null
  sips -z 512 512   "$ICON_PNG" --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
  sips -z 512 512   "$ICON_PNG" --out "$ICONSET_DIR/icon_512x512.png"    >/dev/null
  sips -z 1024 1024 "$ICON_PNG" --out "$ICONSET_DIR/icon_512x512@2x.png" >/dev/null
  iconutil -c icns "$ICONSET_DIR" -o "$ICON_ICNS"
  rm -rf "$TMP_DIR"
else
  echo "Using PNG icon: $ICON_PNG"
fi

# Build frontend bundle and standalone Express server
echo "Building SyncDeck frontend and server..."
npm run build

# Package standalone macOS .app and .dmg
echo "Packaging standalone macOS app..."
if [[ -f "$ICON_ICNS" ]]; then
  npx electron-builder --mac --config electron-builder.json --config.mac.icon="$ICON_ICNS"
else
  npx electron-builder --mac --config electron-builder.json
fi

echo ""
echo "=== Build Complete ==="
ls -lh "$PROJECT_DIR/release" 2>/dev/null || true
echo ""
echo "Open the .dmg in release/ and drag SyncDeck into Applications."
