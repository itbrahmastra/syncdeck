const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');

// macOS GUI apps launch with a minimal PATH; include Homebrew locations so rsync 3.x is found.
const extraPaths = ['/opt/homebrew/bin', '/usr/local/bin'];
const currentPathParts = (process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(':');
for (const dir of extraPaths) {
  if (!currentPathParts.includes(dir)) {
    currentPathParts.unshift(dir);
  }
}
process.env.PATH = currentPathParts.join(':');

let mainWindow = null;
let serverInstance = null;
let appOrigin = null;

function createAppMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [{ role: 'minimize' }, { role: 'close' }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function ensureServerRunning() {
  if (serverInstance) return serverInstance;

  const appRoot = app.getAppPath();
  const serverModulePath = path.join(appRoot, 'server.js');
  const distDir = path.join(appRoot, 'dist');

  if (!fs.existsSync(serverModulePath)) {
    throw new Error('server.js is missing. Run "npm run build" before launching the desktop app.');
  }

  const serverModule = await import(pathToFileURL(serverModulePath).href);
  serverInstance = await serverModule.startServer({
    host: '127.0.0.1',
    port: 0,
    production: true,
    distDir,
  });
  appOrigin = `http://127.0.0.1:${serverInstance.port}`;
  return serverInstance;
}

async function createMainWindow() {
  const srv = await ensureServerRunning();
  const url = `http://127.0.0.1:${srv.port}`;

  const iconCandidates = [
    path.join(app.getAppPath(), 'public', 'app-icon.png'),
    path.join(app.getAppPath(), 'dist', 'app-icon.png'),
    path.join(app.getAppPath(), 'dist', 'syncdeck-icon.png'),
  ];
  const iconPath = iconCandidates.find((p) => fs.existsSync(p));

  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: 'SyncDeck',
    icon: iconPath,
    backgroundColor: '#f5f6f8',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Only allow navigating to the local SyncDeck server origin.
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!appOrigin || !targetUrl.startsWith(appOrigin)) {
      event.preventDefault();
      if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  win.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (targetUrl.startsWith('https://') || targetUrl.startsWith('http://')) {
      void shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    mainWindow = null;
  });

  await win.loadURL(url);
  mainWindow = win;
}

ipcMain.handle('syncdeck:pick-directory', async (_event, options = {}) => {
  const title = typeof options.title === 'string' ? options.title : 'Select Folder';
  const defaultPath =
    typeof options.defaultPath === 'string' && fs.existsSync(options.defaultPath)
      ? options.defaultPath
      : undefined;

  const result = await dialog.showOpenDialog(mainWindow || undefined, {
    title,
    defaultPath,
    properties: ['openDirectory', 'createDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  return result.filePaths[0];
});

app.whenReady().then(async () => {
  app.setName('SyncDeck');
  if (process.platform === 'darwin' && app.dock) {
    const dockCandidates = [
      path.join(app.getAppPath(), 'public', 'app-icon.png'),
      path.join(app.getAppPath(), 'dist', 'app-icon.png'),
      path.join(app.getAppPath(), 'dist', 'syncdeck-icon.png'),
    ];
    const dockIcon = dockCandidates.find((p) => fs.existsSync(p));
    if (dockIcon) {
      app.dock.setIcon(dockIcon);
    }
  }
  createAppMenu();
  try {
    await createMainWindow();
  } catch (err) {
    dialog.showErrorBox(
      'SyncDeck Startup Error',
      err instanceof Error ? err.message : 'Unable to start the standalone desktop app.',
    );
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on('before-quit', async () => {
  if (serverInstance) {
    const srv = serverInstance;
    serverInstance = null;
    await srv.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
