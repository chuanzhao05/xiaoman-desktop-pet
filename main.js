const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
let tray = null;

const CONFIG_PATH = path.join(app.getPath('userData'), 'pet-config.json');

const DEFAULT_CONFIG = {
  petName: '小满',
  autoOutfit: true,
  outfit: 'jk',
  autoWalk: true,
  waterIntervalMin: 45,
  offWorkTime: '18:00',
  pomodoroMin: 25,
  scale: 1.0,
  aiProvider: 'none', // none | openai-compat | gemini
  aiBaseUrl: 'https://api.deepseek.com/v1',
  aiModel: 'deepseek-chat',
  aiApiKey: '',
  aiSystemPrompt: '你是趴在主人电脑桌面上的蓝紫渐变猫耳娘桌宠「小满」，温柔有点小傲娇、会关心主人喝水休息，每次回复控制在1到2句简短自然的话，不要长篇大论。'
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
    }
  } catch (e) {
    console.error('Failed to read config:', e);
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (e) {
    console.error('Failed to save config:', e);
  }
}

let currentConfig = DEFAULT_CONFIG;

function createWindow() {
  currentConfig = loadConfig();
  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.workArea;

  const winW = width - 2;
  const winH = height + 40;

  win = new BrowserWindow({
    x: x + 1,
    y: y - 40,
    width: winW,
    height: winH,
    transparent: true,
    backgroundColor: '#00000000',
    backgroundMaterial: 'none',
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    hasShadow: false,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.removeMenu();
  win.setMenuBarVisibility(false);
  // Clip away the top 40px non-client area at OS region level so Win11 DWM can NEVER draw a ghost titlebar
  win.setShape([{ x: 0, y: 40, width: winW, height: height }]);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Default: click-through transparent areas while still forwarding mousemove for eye/head tracking!
  win.setIgnoreMouseEvents(true, { forward: true });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Follow screen resolution or taskbar changes cleanly
  screen.on('display-metrics-changed', () => {
    if (!win || win.isDestroyed()) return;
    const wa = screen.getPrimaryDisplay().workArea;
    const nw = wa.width - 2;
    const nh = wa.height + 40;
    win.setBounds({ x: wa.x + 1, y: wa.y - 40, width: nw, height: nh });
    win.setShape([{ x: 0, y: 40, width: nw, height: wa.height }]);
  });
}

function buildTrayIcon() {
  const iconPath = path.join(__dirname, 'assets', 'jk.png');
  const img = nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 });
  return img;
}

function createTray() {
  tray = new Tray(buildTrayIcon());
  tray.setToolTip(`${currentConfig.petName} · 桌面宠物`);
  updateTrayMenu();
  tray.on('click', () => {
    if (win) {
      win.show();
      win.webContents.send('pet-command', { type: 'greet' });
    }
  });
}

function updateTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: `✨ ${currentConfig.petName} · 桌面宠物`, enabled: false },
    { type: 'separator' },
    {
      label: '换装 / 变身',
      submenu: [
        { label: '按时间自动换装', type: 'checkbox', checked: currentConfig.autoOutfit, click: (item) => {
          currentConfig.autoOutfit = item.checked;
          saveConfig(currentConfig);
          win?.webContents.send('config-updated', currentConfig);
          updateTrayMenu();
        }},
        { type: 'separator' },
        { label: '🐱 Q版扒任务栏（暗中观察变身）', click: () => sendCmd('outfit', 'peek') },
        { label: '👗 水手服 JK（白天）', click: () => sendCmd('outfit', 'jk') },
        { label: '✨ 星空礼服抱白猫（傍晚）', click: () => sendCmd('outfit', 'starry') },
        { label: '🌙 居家睡衣抱热杯（夜晚）', click: () => sendCmd('outfit', 'pajama') }
      ]
    },
    {
      label: '互动与工具',
      submenu: [
        { label: '自由溜达开关', type: 'checkbox', checked: currentConfig.autoWalk, click: (item) => {
          currentConfig.autoWalk = item.checked;
          saveConfig(currentConfig);
          win?.webContents.send('config-updated', currentConfig);
          updateTrayMenu();
        }},
        { label: '🍅 开始 / 停止番茄钟', click: () => sendCmd('toggle-pomo') },
        { label: '💧 举牌喝水 / 下班倒计时', click: () => sendCmd('remind') },
        { label: '💬 打开聊天气泡', click: () => sendCmd('open-chat') },
        { label: '⚙️ 打开设置面板', click: () => sendCmd('open-settings') }
      ]
    },
    { type: 'separator' },
    { label: '把她召回右下角', click: () => sendCmd('reset-pos') },
    { label: '退出桌宠', click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
}

function sendCmd(type, value) {
  win?.webContents.send('pet-command', { type, value });
}

ipcMain.on('set-ignore-mouse', (_event, ignore) => {
  if (!win || win.isDestroyed()) return;
  win.setIgnoreMouseEvents(ignore, { forward: true });
});

ipcMain.on('set-focusable', (_event, focusable) => {
  if (!win || win.isDestroyed()) return;
  win.setFocusable(!!focusable);
  if (focusable) {
    win.focus();
  }
});

ipcMain.handle('get-config', () => currentConfig);

ipcMain.handle('save-config', (_event, partial) => {
  currentConfig = { ...currentConfig, ...partial };
  saveConfig(currentConfig);
  tray?.setToolTip(`${currentConfig.petName} · 桌面宠物`);
  updateTrayMenu();
  return currentConfig;
});

ipcMain.on('show-context-menu', () => {
  if (!win || win.isDestroyed()) return;
  const menu = Menu.buildFromTemplate([
    { label: '💬 和她聊两句', click: () => sendCmd('open-chat') },
    { label: '🍅 开始 / 停止番茄钟', click: () => sendCmd('toggle-pomo') },
    { label: '💧 喝水 & 下班倒计时牌子', click: () => sendCmd('remind') },
    { type: 'separator' },
    {
      label: '👗 换装 / 变身形态',
      submenu: [
        { label: '🐱 Q版扒任务栏（变身）', click: () => sendCmd('outfit', 'peek') },
        { type: 'separator' },
        { label: '水手服 JK', click: () => sendCmd('outfit', 'jk') },
        { label: '星空礼服抱白猫', click: () => sendCmd('outfit', 'starry') },
        { label: '居家睡衣抱热杯', click: () => sendCmd('outfit', 'pajama') }
      ]
    },
    { label: currentConfig.autoWalk ? '🐾 暂停自由溜达' : '🐾 开启自由溜达', click: () => {
      currentConfig.autoWalk = !currentConfig.autoWalk;
      saveConfig(currentConfig);
      win?.webContents.send('config-updated', currentConfig);
      updateTrayMenu();
    }},
    { label: '⚙️ 桌宠与 AI 设置', click: () => sendCmd('open-settings') },
    { type: 'separator' },
    { label: '退出桌宠', click: () => app.quit() }
  ]);
  menu.popup({ window: win });
});

// Safe main-process AI API call (supports Gemini & OpenAI-compatible like DeepSeek / OpenAI)
ipcMain.handle('ai-chat', async (_event, { message, history }) => {
  const cfg = currentConfig;
  if (!cfg.aiApiKey || cfg.aiProvider === 'none') {
    return { ok: false, reason: 'no_key' };
  }
  try {
    if (cfg.aiProvider === 'gemini') {
      const model = cfg.aiModel || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.aiApiKey)}`;
      const contents = [
        ...(history || []).slice(-6).map(h => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: h.content }]
        })),
        { role: 'user', parts: [{ text: message }] }
      ];
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: cfg.aiSystemPrompt }] },
          contents,
          generationConfig: { maxOutputTokens: 160, temperature: 0.85 }
        })
      });
      const data = await res.json();
      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!reply) return { ok: false, reason: data?.error?.message || 'empty_reply' };
      return { ok: true, reply };
    } else {
      const base = (cfg.aiBaseUrl || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
      const url = `${base}/chat/completions`;
      const messages = [
        { role: 'system', content: cfg.aiSystemPrompt },
        ...(history || []).slice(-6),
        { role: 'user', content: message }
      ];
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${cfg.aiApiKey}`
        },
        body: JSON.stringify({
          model: cfg.aiModel || 'deepseek-chat',
          messages,
          max_tokens: 160,
          temperature: 0.85
        })
      });
      const data = await res.json();
      const reply = data?.choices?.[0]?.message?.content?.trim();
      if (!reply) return { ok: false, reason: data?.error?.message || 'empty_reply' };
      return { ok: true, reply };
    }
  } catch (err) {
    return { ok: false, reason: String(err.message || err) };
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(() => {
    createWindow();
    createTray();
  });
}

app.on('window-all-closed', () => {
  app.quit();
});
