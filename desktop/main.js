const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const APP_URL = "https://holo-dl.raw002496.workers.dev/";

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  function createWindow() {
    win = new BrowserWindow({
      width: 1280, height: 780, minWidth: 900, minHeight: 600,
      title: 'HOLO TV',
      icon: path.join(__dirname, 'build', 'icon.png'),
      backgroundColor: '#ffffff',
      autoHideMenuBar: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    win.webContents.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36');
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://holo-dl.') || url.startsWith('https://holo-stream.')) return { action: 'allow' };
      shell.openExternal(url);
      return { action: 'deny' };
    });
    win.loadURL(APP_URL);
  }
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}
