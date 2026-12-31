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

### Running Desktop App

```bash
npm run desktop
```

### Building Standalone macOS App & DMG

```bash
npm run build:mac
```

The packaged `.app` and `.dmg` will be created in the `release/` folder.
