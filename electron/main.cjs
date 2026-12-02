const { app, BrowserWindow, ipcMain, net, protocol, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { autoUpdater } = require('electron-updater');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cutflow',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let saveBoundsTimer = null;

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function isRectVisibleOnAnyDisplay(bounds) {
  const displays = screen.getAllDisplays();
  if (!displays || displays.length === 0) return true;
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + Math.min(bounds.height / 2, 120);
  return displays.some(({ workArea }) => {
    return (
      centerX >= workArea.x &&
      centerX <= workArea.x + workArea.width &&
      centerY >= workArea.y &&
      centerY <= workArea.y + workArea.height
    );
  });
}

function loadWindowState() {
  const fallback = { width: 1440, height: 900, isMaximized: false };
  try {
    const filePath = getWindowStatePath();
    if (!fs.existsSync(filePath)) return fallback;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const width =
      typeof raw.width === 'number' && Number.isFinite(raw.width)
        ? Math.max(1080, Math.round(raw.width))
        : fallback.width;
    const height =
      typeof raw.height === 'number' && Number.isFinite(raw.height)
        ? Math.max(680, Math.round(raw.height))
        : fallback.height;
    const isMaximized = Boolean(raw.isMaximized);

    if (
      typeof raw.x === 'number' &&
      Number.isFinite(raw.x) &&
      typeof raw.y === 'number' &&
      Number.isFinite(raw.y)
    ) {
      const candidate = { x: Math.round(raw.x), y: Math.round(raw.y), width, height };
      if (isRectVisibleOnAnyDisplay(candidate)) {
        return { ...candidate, isMaximized };
      }
    }
    return { width, height, isMaximized };
  } catch {
    return fallback;
  }
}

function persistWindowStateNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const isMaximized = mainWindow.isMaximized();
    const bounds = mainWindow.getNormalBounds();
    const state = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(1080, Math.round(bounds.width)),
      height: Math.max(680, Math.round(bounds.height)),
      isMaximized,
    };
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Ignore disk write errors on shutdown
  }
}

function scheduleSaveWindowState() {
  if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
  saveBoundsTimer = setTimeout(() => {
    saveBoundsTimer = null;
    persistWindowStateNow();
  }, 300);
}

function sendUpdaterStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    sendUpdaterStatus({ state: 'checking' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdaterStatus({
      state: 'available',
      version: info?.version || '',
      releaseNotes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : '',
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    sendUpdaterStatus({
      state: 'not-available',
      version: info?.version || app.getVersion(),
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendUpdaterStatus({
      state: 'downloading',
      percent: Math.round(progress?.percent || 0),
      bytesPerSecond: progress?.bytesPerSecond || 0,
      transferred: progress?.transferred || 0,
      total: progress?.total || 0,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    sendUpdaterStatus({
      state: 'downloaded',
      version: info?.version || '',
    });
  });

  autoUpdater.on('error', (err) => {
    sendUpdaterStatus({
      state: 'error',
      message: err?.message || 'Update error',
    });
  });
}

function createMainWindow() {
  const savedState = loadWindowState();

  mainWindow = new BrowserWindow({
    x: savedState.x,
    y: savedState.y,
    width: savedState.width,
    height: savedState.height,
    minWidth: 1080,
    minHeight: 680,
    title: 'CutFlow',
    backgroundColor: '#0D1117',
    frame: false,
    autoHideMenuBar: true,
    show: true,
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    if (savedState.isMaximized) {
      mainWindow.maximize();
    }
    mainWindow.show();
  });

  mainWindow.on('resize', scheduleSaveWindowState);
  mainWindow.on('move', scheduleSaveWindowState);

  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', true);
    }
    scheduleSaveWindowState();
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', false);
    }
    scheduleSaveWindowState();
  });

  mainWindow.on('close', () => {
    if (saveBoundsTimer) {
      clearTimeout(saveBoundsTimer);
      saveBoundsTimer = null;
    }
    persistWindowStateNow();
  });

  // Allow local blob: popups (e.g. printable Cutting Sheet HTML) while routing external links safely
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:') || url.startsWith('data:')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1024,
          height: 820,
          backgroundColor: '#FFFFFF',
          autoHideMenuBar: true,
          title: 'CutFlow — Техкарта порізки',
        },
      };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadURL('cutflow://app/index.html');
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Window & App IPC
ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('window:toggleMaximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  }
  mainWindow.maximize();
  return true;
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

ipcMain.handle('app:getVersion', () => {
  return app.getVersion();
});

ipcMain.handle('file:openExternal', async (_event, payload) => {
  try {
    const filePath = typeof payload?.filePath === 'string' ? payload.filePath : '';
    if (filePath && fs.existsSync(filePath)) {
      const errMsg = await shell.openPath(filePath);
      return errMsg ? { ok: false, error: errMsg } : { ok: true };
    }

    const bytes = payload?.bytes;
    const rawName = typeof payload?.fileName === 'string' ? payload.fileName : 'document.pdf';
    if (bytes && bytes.length > 0) {
      const tempDir = path.join(app.getPath('temp'), 'CutFlow_Originals');
      fs.mkdirSync(tempDir, { recursive: true });
      const safeName = rawName.replace(/[<>:"/\\|?*]+/g, '_');
      const tempFile = path.join(tempDir, safeName);
      fs.writeFileSync(tempFile, Buffer.from(bytes));
      const errMsg = await shell.openPath(tempFile);
      return errMsg ? { ok: false, error: errMsg } : { ok: true };
    }

    return { ok: false, error: 'File source is unavailable' };
  } catch (err) {
    return { ok: false, error: err?.message || 'Failed to open file' };
  }
});

// Updater IPC
ipcMain.handle('updater:check', async () => {
  if (!app.isPackaged) {
    const status = { state: 'dev-mode', version: app.getVersion() };
    sendUpdaterStatus(status);
    return status;
  }
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (err) {
    const message = err?.message || 'Update check failed';
    sendUpdaterStatus({ state: 'error', message });
    return { ok: false, message };
  }
});

ipcMain.handle('updater:download', async () => {
  if (!app.isPackaged) return { ok: false };
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    const message = err?.message || 'Download failed';
    sendUpdaterStatus({ state: 'error', message });
    return { ok: false, message };
  }
});

ipcMain.handle('updater:install', () => {
  if (!app.isPackaged) return;
  autoUpdater.quitAndInstall(false, true);
});

app.whenReady().then(() => {
  const distDir = path.join(__dirname, '../dist');
  const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.cjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.wasm': 'application/wasm',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
  };

  protocol.handle('cutflow', async (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
    if (!relPath) relPath = 'index.html';
    const fullPath = path.resolve(distDir, relPath);
    if (!fullPath.startsWith(distDir)) {
      return new Response('Forbidden', { status: 403 });
    }
    try {
      const data = await fs.promises.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      return new Response(data, {
        status: 200,
        headers: { 'Content-Type': contentType },
      });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });

  setupAutoUpdater();
  createMainWindow();

  // Silent background check 4 seconds after launch in packaged builds
  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 4000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
