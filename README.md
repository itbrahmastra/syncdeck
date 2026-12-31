# SyncDeck

Real-time rsync backup monitor and manager with live transfer speed, ETA countdown, source and destination folder management, browser folder sync, and bash script export.

## Features

- **Real-Time Monitoring**: Live transfer speed, progress bars, ETA countdown, and file transfer metrics.
- **Folder Management**: Manage backup pairs with custom source and destination directories.
- **Rsync Options**: Configurable flags (archive, compress, delete, exclude patterns, dry-run, bandwidth limits).
- **Standalone Desktop App**: Native macOS `.app` and `.dmg` packaging with Electron.
- **Web UI & Local Server**: Browser-accessible UI with local Express and WebSocket backend.
- **Script Generation**: Export ready-to-run bash scripts and cron jobs.

## Getting Started

### Prerequisites

- Node.js 20+
- `rsync` (Homebrew rsync recommended on macOS: `brew install rsync`)

### Installation

```bash
npm install
```

### Running Locally (Web Mode)

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Running Desktop App (Development)

```bash
npm run desktop
```

### Building Standalone macOS App (.app & .dmg)

You can build the native macOS desktop application using the included build script:

```bash
bash scripts/build-mac.sh
```

*Or via npm script:*

```bash
npm run build:mac
```

This script automatically:
1. Checks your Node.js and rsync environment.
2. Generates native high-resolution macOS icons (`electron/resources/icon.icns`) from `public/app-icon.png`.
3. Builds the frontend and Express backend bundles.
4. Packages the standalone Electron app and creates the `.dmg` installer in the `release/` directory.

### Installing and Using the macOS App

Once the script completes, the disk image installer `release/SyncDeck-0.0.0-arm64.dmg` is created:

1. **Mount the DMG**:
   ```bash
   open release/SyncDeck-0.0.0-arm64.dmg
   ```
2. **Install to Applications**:
   Drag **SyncDeck** into your **Applications** folder (or copy via terminal):
   ```bash
   cp -R /Volumes/SyncDeck/SyncDeck.app /Applications/
   ```
3. **Launch the App**:
   Open **SyncDeck** from your `/Applications` folder or Spotlight, or launch the build directly:
   ```bash
   open release/mac-arm64/SyncDeck.app
   ```
