const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow;
let settingsWindow;
let redmineConfig = { token: null, user: null, openaiKey: null, refreshInterval: 3600 };

// Load config from file
const configPath = path.join(app.getPath('userData'), 'redmine-config.json');
try {
  if (fs.existsSync(configPath)) {
    const savedConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    redmineConfig = { ...redmineConfig, ...savedConfig };
  }
} catch (error) {
  console.error('Failed to load config:', error);
}

// Fix for transparency issues on some Windows systems
// Fix for transparency issues on some Windows systems
app.disableHardwareAcceleration();

function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const windowWidth = 320;
  const windowHeight = 800;

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    x: width - windowWidth,
    y: 0,
    transparent: true,
    frame: false,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000', // Explicitly transparent
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: true,
      contextIsolation: false
    },
  });

  mainWindow.loadFile('index.html');

  // Open DevTools if debug mode is enabled
  // Open DevTools in development (optional, removed per request)
  // mainWindow.webContents.openDevTools();

  // Context menu for settings
  mainWindow.webContents.on('context-menu', () => {
    const menu = Menu.buildFromTemplate([
      { label: 'Settings', click: createSettingsWindow },
      { label: 'Quit', click: () => app.quit() }
    ]);
    menu.popup();
  });
}

function createSettingsWindow() {
  if (settingsWindow) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 400,
    height: 500,
    parent: mainWindow,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  // Remove menu from settings window
  settingsWindow.setMenu(null);
  // settingsWindow.webContents.openDevTools();


  settingsWindow.loadFile('settings.html');
  settingsWindow.on('closed', () => settingsWindow = null);
}

// IPC Handlers
ipcMain.handle('get-redmine-config', () => redmineConfig);

ipcMain.on('save-redmine-config', (event, config) => {
  redmineConfig = config;
  try {
    fs.writeFileSync(configPath, JSON.stringify(redmineConfig));
  } catch (error) {
    console.error('Failed to save config:', error);
  }

  // Notify main window about config change
  if (mainWindow) {
    mainWindow.webContents.send('redmine-config-updated', redmineConfig);
  }
});

ipcMain.on('open-settings', () => {
  createSettingsWindow();
});

let guideWindow;

function createGuideWindow() {
  if (guideWindow) {
    guideWindow.focus();
    return;
  }

  guideWindow = new BrowserWindow({
    width: 600,
    height: 700,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  guideWindow.setMenu(null);
  guideWindow.loadFile('guide.html');
  guideWindow.on('closed', () => guideWindow = null);
}

ipcMain.on('open-guide', () => {
  createGuideWindow();
});

ipcMain.on('window-move', (event, { x, y }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) {
    const [currentX, currentY] = win.getPosition();
    win.setPosition(currentX + x, currentY + y);
  }
});

ipcMain.on('window-resize', (event, { width, height }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win) {
    const bounds = win.getBounds();
    const currentRightX = bounds.x + bounds.width;

    // Calculate new X to keep the right edge constant
    // New X = Right Edge - New Width
    const newX = currentRightX - width;

    win.setBounds({
      x: newX,
      y: bounds.y,
      width: width,
      height: height
    });
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// --- Auto Updater Logic ---
const { autoUpdater } = require('electron-updater');

// Basic Logging
autoUpdater.logger = require('electron-log');
autoUpdater.logger.transports.file.level = 'info';

// IPC Handlers for Updates
ipcMain.handle('check-for-update', () => {
  if (!app.isPackaged) {
    return { status: 'dev-mode', message: 'Cannot check for updates in development mode.' };
  }
  autoUpdater.checkForUpdatesAndNotify();
  return { status: 'checking', message: 'Checking for updates...' };
});

ipcMain.on('download-update', () => {
  autoUpdater.downloadUpdate();
});

ipcMain.on('install-update', () => {
  autoUpdater.quitAndInstall();
});

// Update Events
autoUpdater.on('checking-for-update', () => {
  if (settingsWindow) settingsWindow.webContents.send('update-status', 'checking', 'Waiting for update...');
});

autoUpdater.on('update-available', (info) => {
  if (settingsWindow) settingsWindow.webContents.send('update-status', 'available', `Update available: ${info.version}`);
});

autoUpdater.on('update-not-available', (info) => {
  if (settingsWindow) settingsWindow.webContents.send('update-status', 'not-available', 'You are up to date.');
});

autoUpdater.on('error', (err) => {
  if (settingsWindow) settingsWindow.webContents.send('update-status', 'error', `Error: ${err.message}`);
});

autoUpdater.on('download-progress', (progressObj) => {
  let log_message = "Download speed: " + progressObj.bytesPerSecond;
  log_message = log_message + ' - Downloaded ' + progressObj.percent + '%';
  log_message = log_message + ' (' + progressObj.transferred + "/" + progressObj.total + ')';
  if (settingsWindow) settingsWindow.webContents.send('update-status', 'downloading', log_message, progressObj.percent);
});

autoUpdater.on('update-downloaded', (info) => {
  if (settingsWindow) settingsWindow.webContents.send('update-status', 'downloaded', 'Update downloaded.');
});
