const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');
function createWindow() {
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({ width: 1180, height: 800, backgroundColor: '#070b12', title: 'My Savings', icon: path.join(__dirname, 'icon.ico'), autoHideMenuBar: true });
  win.loadFile('index.html');
}
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
