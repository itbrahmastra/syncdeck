# SyncDeck

SyncDeck is a real-time rsync backup monitor and manager with live transfer speed metrics, ETA countdown, source and destination folder pairing, browser folder sync, and bash script export. Available as both a web application and a standalone native macOS desktop app.

---

## Key Features & Recent Updates

- **Real-Time Monitoring**: Live transfer speed, progress bars, real-time ETA countdown, and file-by-file status tracking with an interactive speed sparkline.
- **Zip-Before-Sync ("Zip only")**: Option per source folder to compress the source into a `.zip` archive locally (respecting exclude patterns) and sync only the archive file to the destination.
- **Rsync Speed Presets**:
  - **Fast Local / SAN**: Disables compression (`-z`), enables `--whole-file` (`-W`), `--update`, and `--modify-window=1` for maximum throughput across SSDs/NVMe, external USB/Thunderbolt drives, and local network shares.
  - **Slow Network / WAN**: Enables gzip compression and delta transfer for bandwidth-constrained links.
  - **Original Flags**: Classic `-azv` with `--update` and `--ignore-errors`.
- **Smart Directory Path Handling**: Automatically prevents duplicated subdirectories (such as `/dest/Folder/Folder`) when source and destination basenames match, while preserving explicit trailing slash semantics.
- **One-Click Progress Reset**: Quick `Reset` button to clear transfer counters, progress percentages, and speed history back to 0%.
- **Developer Excludes Preset**: One-click addition of common build and cache directories (`node_modules`, `dist`, `build`, `.next`, `target`, `.cache`, `*.pyc`, `Thumbs.db`).
- **Flexible Exclude Patterns**: Exclude specific files, extensions, or directory trees from sync and zip operations.
- **Dual Execution Modes**:
  - **Local Rsync**: Executes system rsync via the background Node.js / Electron service with SSE streaming output.
  - **Browser Direct**: In-browser folder synchronization using the File System Access API without installing rsync.
- **Script & Cron Generator**: Export fully formatted, standalone bash scripts (`.sh`) including all active excludes and zip workflows.
- **Native macOS Desktop App**: Electron-based application package with native `.app` and `.dmg` installers.

---

## Getting Started

### Prerequisites

- **Node.js**: v20 or higher
- **rsync**: Version 3.x recommended for `--info=progress2` (on macOS, install via `brew install rsync`).

### Installation

```bash
git clone git@github.com-itbrahmastra:itbrahmastra/syncdeck.git
cd syncdeck
npm install
```

### Running Locally (Web Mode)

Start the local API backend and Vite development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Running Desktop App (Development)

Run the Electron desktop wrapper pointing to the local build:

```bash
npm run desktop
```

---

## Building & Installing the macOS App

### 1. Build Standalone App & DMG

Build the standalone macOS desktop application using the included builder script:

```bash
bash scripts/build-mac.sh
```

*Or via npm:*

```bash
npm run build:mac
```

This build script will:
1. Verify Node.js and rsync availability.
2. Generate multi-resolution native macOS icons (`electron/resources/icon.icns`) from `public/app-icon.png`.
3. Compile the Vite frontend bundle and package the standalone Express server (`server.js`).
4. Package the Electron app and output the disk image installer into `release/`.

### 2. Mount and Install

Once the build finishes, `release/SyncDeck-0.0.0-arm64.dmg` is generated:

1. **Mount the DMG**:
   ```bash
   open release/SyncDeck-0.0.0-arm64.dmg
   ```
2. **Install to Applications**:
   Drag **SyncDeck** into your `/Applications` folder, or copy it via command line:
   ```bash
   cp -R /Volumes/SyncDeck/SyncDeck.app /Applications/
   ```
3. **Launch the App**:
   Open **SyncDeck** from your `/Applications` folder or Spotlight, or launch the build directly from:
   ```bash
   open release/mac-arm64/SyncDeck.app
   ```

---

## How to Use SyncDeck

### 1. Manage Backup Folders
- Navigate to the **Folders** tab.
- **Add Source Folders**: Enter the local path of the folder you want to back up.
- **Zip only Mode**: Check the **"Zip only"** option on any source folder to package it into a single `.zip` file before syncing. This is ideal for archiving large folders with thousands of small files.
- **Add Destination Folders**: Specify target directories (local drives, mounted network volumes, or external USB disks).
- **Custom Overrides**: Expand any source folder to route it to a specific destination folder instead of the default global destinations.

### 2. Configure Rsync Flags & Presets
- Navigate to the **Script & Options** tab.
- Select a **Speed Preset**:
  - Click **Fast Local / SAN** when syncing between SSDs or local network drives for significantly faster file transfers.
  - Click **Slow Network / WAN** when backing up over slow internet or remote connections.
- Toggle specific flags: Archive mode (`-a`), Whole-file copy (`--whole-file`), In-place writes (`--inplace`), 1s timestamp window (`--modify-window=1`), Dry run (`--dry-run`), and Delete extraneous (`--delete`).
- Add custom exclude patterns, or click **"Add Dev Excludes"** to automatically ignore temporary development directories (`node_modules`, `dist`, `.next`, etc.).

### 3. Monitor Live Sync
- Go to the **Live Monitor** tab.
- Click **Start Sync** to initiate transfers across all enabled folder pairs.
- Track real-time transfer speed, percentage complete, ETA countdown, and the active file being copied.
- Inspect the transfer speed sparkline chart for throughput fluctuations.
- Use the **Reset** button when a run finishes or is stopped to reset progress indicators back to 0%.

### 4. Export Bash Script
- Click **Export .sh** from the Live Monitor or Script Options tab.
- SyncDeck generates a ready-to-run bash script that encapsulates all selected flags, exclude rules, and zip tasks.
- You can run this script manually in terminal or schedule it with `cron` / `launchd`.

---

## Git Workflow & Committing to Repository

When committing changes to this repository, always ensure that your personal GitHub identity is used and that office credentials are never used.

### 1. Confirm Local Git Identity

The local repository must be configured with:

```bash
git config user.name "itbrahmastra"
git config user.email "itbrahmastra@gmail.com"
```

Verify your identity before creating a commit:

```bash
git var GIT_AUTHOR_IDENT
git var GIT_COMMITTER_IDENT
```
*Both outputs should display `itbrahmastra <itbrahmastra@gmail.com>`.*

### 2. SSH Remote Configuration

The repository uses the SSH host alias `github.com-itbrahmastra` mapped to `~/.ssh/id_itbrahmastra`:

- **Remote URL**: `git@github.com-itbrahmastra:itbrahmastra/syncdeck.git`

To verify the SSH connection:
```bash
ssh -T -i ~/.ssh/id_itbrahmastra -o IdentitiesOnly=yes git@github.com
```

### 3. Staging and Committing

1. Check current status:
   ```bash
   git status
   ```
2. Stage modified files:
   ```bash
   git add <file>
   ```
   *(Note: Build artifacts like `dist/`, `release/`, `server.js`, and `.syncdeck/` are automatically ignored by `.gitignore`.)*
3. Commit with a descriptive message:
   ```bash
   git commit -m "feat: description of changes"
   ```

### 4. Pushing to GitHub

In subshells where environment variables may override git defaults, specify `GIT_SSH_COMMAND`:

```bash
GIT_SSH_COMMAND="ssh" git push origin main
```
