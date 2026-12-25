(async function () {
  const anchor = document.getElementById('pet-anchor');
  const glCanvas = document.getElementById('gl-canvas');
  const fxCanvas = document.getElementById('fx-canvas');
  const bubble = document.getElementById('bubble');
  const signEl = document.getElementById('sign');
  const signTitle = document.getElementById('sign-title');
  const signSub = document.getElementById('sign-sub');
  const pomoBadge = document.getElementById('pomo-badge');
  const pomoTimeEl = document.getElementById('pomo-time');
  const particlesEl = document.getElementById('particles');
  const chatPanel = document.getElementById('chat-panel');
  const chatTitle = document.getElementById('chat-title');
  const chatLog = document.getElementById('chat-log');
  const chatForm = document.getElementById('chat-form');
  const chatInput = document.getElementById('chat-input');
  const settingsModal = document.getElementById('settings-modal');

  let cfg = await window.petAPI.getConfig();
  const engine = new window.CatgirlMeshEngine(glCanvas, fxCanvas);

  await engine.loadSprites({
    jk: '../assets/jk.png',
    starry: '../assets/starry.png',
    pajama: '../assets/pajama.png',
    peek: '../assets/peek.png'
  });

  // Positioning on desktop work area (160x208 standing / 118x114 Q-peek)
  let PET_W = 160, PET_H = 208;
  let posX = window.innerWidth - PET_W - 48;
  let posY = window.innerHeight - PET_H + 5;
  let walkTargetX = posX;
  let walkSpeed = 54; // px/s
  let nextWanderAt = 5 + Math.random() * 6;
  let bubbleTimer = null;
  let signTimer = null;
  let patTimer = null;
  let pomoInterval = null;
  let pomoRemaining = 0;
  let waterInterval = null;
  let chatHistory = [];

  function applyOutfitLayout(name) {
    const isPeek = name === 'peek';
    const prevGroundOffset = (window.innerHeight - PET_H + (anchor.classList.contains('peek-mode') ? 8 : 5)) - posY;
    anchor.classList.toggle('peek-mode', isPeek);
    PET_W = isPeek ? 118 : 160;
    PET_H = isPeek ? 114 : 208;
    glCanvas.width = PET_W * 2;
    glCanvas.height = PET_H * 2;
    fxCanvas.width = PET_W * 2;
    fxCanvas.height = PET_H * 2;
    // Keep paws/feet neatly resting on taskbar when transforming!
    const groundY = window.innerHeight - PET_H + (isPeek ? 8 : 5);
    posY = prevGroundOffset < 24 ? groundY : posY;
    engine.setOutfit(name);
    syncAnchorPos();
  }

  function syncAnchorPos() {
    const extraY = anchor.classList.contains('peek-mode') ? 10 : 7;
    posX = Math.max(-8, Math.min(window.innerWidth - PET_W + 8, posX));
    posY = Math.max(44, Math.min(window.innerHeight - PET_H + extraY, posY));
    anchor.style.transform = `translate3d(${Math.round(posX)}px, ${Math.round(posY)}px, 0)`;

    // Keep speech bubble & chat panel safely inside screen edges
    const nearRight = posX > window.innerWidth - 230;
    const nearLeft = posX < 120;
    const alignX = nearRight ? 'translateX(-78%)' : (nearLeft ? 'translateX(-15%)' : 'translateX(-50%)');
    chatPanel.style.transform = alignX;
    bubble.style.left = nearRight ? '22%' : (nearLeft ? '78%' : '50%');
    signEl.style.left = nearLeft ? `${PET_W - 8}px` : '-82px';
  }
  syncAnchorPos();

  function pickOutfitByTime() {
    const h = new Date().getHours();
    if (h >= 21 || h < 7) return 'pajama';
    if (h >= 17 && h < 21) return 'starry';
    return 'jk';
  }

  function applyConfigOutfit() {
    const target = cfg.autoOutfit ? pickOutfitByTime() : (cfg.outfit || 'jk');
    applyOutfitLayout(target);
    chatTitle.textContent = `和「${cfg.petName}」聊天`;
  }
  applyConfigOutfit();

  function spawnParticles(symbols, count = 6) {
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.className = 'particle';
      el.textContent = symbols[i % symbols.length];
      el.style.left = (PET_W * 0.2 + Math.random() * PET_W * 0.6) + 'px';
      el.style.top = (PET_H * 0.06 + Math.random() * PET_H * 0.22) + 'px';
      el.style.setProperty('--dx', ((Math.random() - 0.5) * 42).toFixed(0) + 'px');
      el.style.animationDelay = (i * 0.08) + 's';
      particlesEl.appendChild(el);
      setTimeout(() => el.remove(), 1350);
    }
  }

  function say(text, durationMs = 4200) {
    if (chatPanel.classList.contains('show')) return;
    bubble.textContent = text;
    bubble.classList.add('show');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove('show'), durationMs);
  }

  function getOffWorkText() {
    const [hh, mm] = (cfg.offWorkTime || '18:00').split(':').map(Number);
    const now = new Date();
    const target = new Date(now);
    target.setHours(hh || 18, mm || 0, 0, 0);
    const diffMs = target - now;
    if (diffMs <= 0) return '已经下班啦！快歇着✨';
    const totalMin = Math.ceil(diffMs / 60000);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return `距下班 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function showReminderSign(title = '喝口水吧！', durationMs = 11000) {
    signTitle.textContent = title;
    signSub.textContent = getOffWorkText();
    signEl.classList.add('show');
    engine.setState('remind');
    say('坐太久啦，先去喝口水伸个懒腰吧～', 5000);
    clearTimeout(signTimer);
    signTimer = setTimeout(() => {
      signEl.classList.remove('show');
      if (engine.state === 'remind') engine.setState(pomoInterval ? 'study' : 'idle');
    }, durationMs);
  }

  function setupWaterTimer() {
    if (waterInterval) clearInterval(waterInterval);
    const ms = Math.max(10, Number(cfg.waterIntervalMin) || 45) * 60 * 1000;
    waterInterval = setInterval(() => {
      if (engine.state !== 'drag' && !pomoInterval) {
        showReminderSign('喝口水吧！', 14000);
      }
    }, ms);
  }
  setupWaterTimer();

  // Check time-based outfit change every 5 minutes
  setInterval(() => {
    if (cfg.autoOutfit && engine.outfit !== 'peek') {
      const want = pickOutfitByTime();
      if (want !== engine.outfit) {
        applyOutfitLayout(want);
        const msg = want === 'pajama'
          ? '夜深啦，换上睡衣捧杯热牛奶，别熬太晚哦～'
          : want === 'starry'
          ? '傍晚到啦，换上星空礼服陪你收尾✨'
          : '早安！换好水手服元气开工啦～';
        say(msg, 5000);
      }
    }
  }, 5 * 60 * 1000);

  // Pomodoro timer
  function togglePomodoro() {
    if (pomoInterval) {
      clearInterval(pomoInterval);
      pomoInterval = null;
      pomoBadge.classList.remove('show');
      engine.setState('idle');
      say('番茄钟先暂停啦，歇会儿再战～');
      return;
    }
    pomoRemaining = Math.max(5, Number(cfg.pomodoroMin) || 25) * 60;
    pomoBadge.classList.add('show');
    updatePomoDisplay();
    engine.setState('study');
    say(`专注模式开始（${cfg.pomodoroMin} 分钟），我安安静静陪你！`, 4500);
    pomoInterval = setInterval(() => {
      pomoRemaining--;
      updatePomoDisplay();
      if (pomoRemaining <= 0) {
        clearInterval(pomoInterval);
        pomoInterval = null;
        pomoBadge.classList.remove('show');
        spawnParticles(['🎉', '✨', '💖', '⭐'], 10);
        showReminderSign('专注完成！休息5分', 15000);
      }
    }, 1000);
  }

  function updatePomoDisplay() {
    const m = String(Math.floor(pomoRemaining / 60)).padStart(2, '0');
    const s = String(pomoRemaining % 60).padStart(2, '0');
    pomoTimeEl.textContent = `${m}:${s}`;
  }
  pomoBadge.addEventListener('click', togglePomodoro);

  // Pixel-accurate mouse hit-test: click-through empty screen, interactive over pet & open panels!
  let ignoringMouse = true;
  function setPassThrough(ignore) {
    if (ignoringMouse === ignore) return;
    ignoringMouse = ignore;
    window.petAPI.setIgnoreMouse(ignore);
  }

  function isPointOverUI(x, y) {
    const els = [document.getElementById('hit-head'), document.getElementById('hit-body')];
    if (chatPanel.classList.contains('show')) els.push(chatPanel);
    if (settingsModal.classList.contains('show')) els.push(settingsModal);
    if (pomoBadge.classList.contains('show')) els.push(pomoBadge);
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
    return false;
  }

  // Dragging with spring inertia
  let dragging = false;
  let dragGrabX = 0, dragGrabY = 0;
  let lastMouseX = 0;

  window.addEventListener('mousemove', (e) => {
    const cx = posX + PET_W / 2;
    const cy = posY + PET_H * 0.25;
    engine.setLookTarget((e.clientX - cx) / 360, (e.clientY - cy) / 280);

    if (dragging) {
      setPassThrough(false);
      const vx = e.clientX - lastMouseX;
      lastMouseX = e.clientX;
      posX = e.clientX - dragGrabX;
      posY = e.clientY - dragGrabY;
      syncAnchorPos();
      engine.injectDragVelocity(vx * 3.5);
      return;
    }
    setPassThrough(!isPointOverUI(e.clientX, e.clientY));
  });

  // Head-pat interaction
  document.getElementById('hit-head').addEventListener('click', (e) => {
    e.stopPropagation();
    engine.setState('pat');
    engine.triggerPatPulse();
    spawnParticles(['💖', '✨', '💕', '⭐'], 7);
    const lines = [
      '呜咪～摸头好舒服呀！',
      '耳朵要被你摸翘起来啦✨',
      '嘿嘿，今天也在认真努力呢，给你加油！',
      '再多摸两下嘛～'
    ];
    say(lines[Math.floor(Math.random() * lines.length)], 3400);
    clearTimeout(patTimer);
    patTimer = setTimeout(() => {
      if (engine.state === 'pat') engine.setState(pomoInterval ? 'study' : 'idle');
    }, 2400);
  });

  // Drag body to lift & move anywhere on desktop
  document.getElementById('hit-body').addEventListener('mousedown', (e) => {
    if (e.button === 2) return;
    dragging = true;
    anchor.classList.add('dragging');
    dragGrabX = e.clientX - posX;
    dragGrabY = e.clientY - posY;
    lastMouseX = e.clientX;
    engine.setState('drag');
    say('喵呀！别拎着我晃啦，尾巴要打结了！', 2600);
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    anchor.classList.remove('dragging');
    // Gently snap feet/paws back down onto taskbar if close to bottom
    const groundY = window.innerHeight - PET_H + (anchor.classList.contains('peek-mode') ? 8 : 4);
    if (groundY - posY < 70) {
      posY = groundY;
      syncAnchorPos();
    }
    engine.setState(pomoInterval ? 'study' : 'idle');
  });

  // Right-click native context menu
  anchor.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    window.petAPI.showContextMenu();
  });

  // Double-click pet to open mini chat bubble
  function updateWindowFocusable() {
    const needInput = chatPanel.classList.contains('show') || settingsModal.classList.contains('show');
    window.petAPI.setFocusable(needInput);
  }

  function openChat() {
    bubble.classList.remove('show');
    chatPanel.classList.add('show');
    setPassThrough(false);
    updateWindowFocusable();
    setTimeout(() => chatInput.focus(), 80);
  }
  document.getElementById('hit-body').addEventListener('dblclick', openChat);
  document.getElementById('btn-close-chat').addEventListener('click', () => {
    chatPanel.classList.remove('show');
    updateWindowFocusable();
  });

  function appendChat(role, text) {
    const div = document.createElement('div');
    div.className = role === 'user' ? 'msg-user' : 'msg-pet';
    div.textContent = text;
    chatLog.appendChild(div);
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function localReply(q) {
    if (/变身|q版|Q版|扒边|暗中观察|偷看|探头/.test(q)) {
      applyOutfitLayout('peek');
      spawnParticles(['✨', '🐱', '💖'], 6);
      return '咻——变身 Q 版扒在任务栏上暗中观察你啦！';
    }
    if (/睡|晚安|困/.test(q)) { applyOutfitLayout('pajama'); return '换好睡衣啦～早点休息，别熬太晚哦！'; }
    if (/星|礼服|白猫/.test(q)) { applyOutfitLayout('starry'); return '当当～星空礼服和小白猫登场✨'; }
    if (/jk|水手|上学|换|变回/.test(q)) {
      const order = ['jk', 'starry', 'pajama', 'peek'];
      const next = order[(order.indexOf(engine.outfit) + 1) % order.length];
      applyOutfitLayout(next);
      return next === 'peek' ? '变身 Q 版扒任务栏形态啦🐱' : '好哒，给你换了一套新造型，好看嘛？';
    }
    if (/喝水|渴|下班|几点/.test(q)) { showReminderSign('记得喝水！', 10000); return `提醒牌子举起来啦！${getOffWorkText()}`; }
    if (/番茄|专注|学习|工作/.test(q)) { if (!pomoInterval) togglePomodoro(); return '番茄钟已经开好啦，加油！'; }
    if (/累|烦|压力|难过/.test(q)) { spawnParticles(['💖', '✨'], 6); return '辛苦啦摸摸头～先靠椅背深呼吸休息五分钟好不好？'; }
    const pool = [
      '喵呜～我在认真听呢！（点右上角齿轮填入 AI Key 就能开启真大模型对话哦）',
      '收到啦～今天也要记得多喝水、别一直盯着屏幕太久呀✨',
      '哼哼，有我在桌面陪着你，摸鱼都有底气啦！',
      '要不咱们开个 25 分钟番茄钟，干完直接奖励自己歇一会儿？'
    ];
    return pool[Math.floor(Math.random() * pool.length)];
  }

  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = chatInput.value.trim();
    if (!q) return;
    chatInput.value = '';
    appendChat('user', q);

    if (cfg.aiApiKey && cfg.aiProvider !== 'none') {
      const thinking = document.createElement('div');
      thinking.className = 'msg-pet';
      thinking.textContent = '思考中…';
      chatLog.appendChild(thinking);
      chatLog.scrollTop = chatLog.scrollHeight;

      const res = await window.petAPI.aiChat({ message: q, history: chatHistory });
      thinking.remove();
      if (res.ok) {
        chatHistory.push({ role: 'user', content: q }, { role: 'assistant', content: res.reply });
        appendChat('assistant', res.reply);
        spawnParticles(['✨', '💜'], 4);
      } else {
        appendChat('assistant', `API 调用失败（${res.reason}），先用本地模式回你：` + localReply(q));
      }
    } else {
      const reply = localReply(q);
      setTimeout(() => {
        appendChat('assistant', reply);
        spawnParticles(['✨'], 3);
      }, 240);
    }
  });

  // Settings Modal logic
  function openSettings() {
    document.getElementById('cfg-name').value = cfg.petName;
    document.getElementById('cfg-offwork').value = cfg.offWorkTime;
    document.getElementById('cfg-water').value = cfg.waterIntervalMin;
    document.getElementById('cfg-pomo').value = cfg.pomodoroMin;
    document.getElementById('cfg-auto-outfit').checked = !!cfg.autoOutfit;
    document.getElementById('cfg-auto-walk').checked = !!cfg.autoWalk;
    document.getElementById('cfg-provider').value = cfg.aiProvider || 'none';
    document.getElementById('cfg-baseurl').value = cfg.aiBaseUrl || '';
    document.getElementById('cfg-model').value = cfg.aiModel || '';
    document.getElementById('cfg-key').value = cfg.aiApiKey || '';
    syncProviderVisibility();
    settingsModal.classList.add('show');
    setPassThrough(false);
    updateWindowFocusable();
  }
  function syncProviderVisibility() {
    const p = document.getElementById('cfg-provider').value;
    document.getElementById('wrap-baseurl').style.display = p === 'openai-compat' ? 'flex' : 'none';
  }
  document.getElementById('cfg-provider').addEventListener('change', syncProviderVisibility);
  document.getElementById('btn-open-settings').addEventListener('click', openSettings);
  document.getElementById('btn-close-settings').addEventListener('click', () => { settingsModal.classList.remove('show'); updateWindowFocusable(); });
  document.getElementById('btn-cancel-settings').addEventListener('click', () => { settingsModal.classList.remove('show'); updateWindowFocusable(); });
  document.getElementById('btn-save-settings').addEventListener('click', async () => {
    cfg = await window.petAPI.saveConfig({
      petName: document.getElementById('cfg-name').value.trim() || '小满',
      offWorkTime: document.getElementById('cfg-offwork').value || '18:00',
      waterIntervalMin: Number(document.getElementById('cfg-water').value) || 45,
      pomodoroMin: Number(document.getElementById('cfg-pomo').value) || 25,
      autoOutfit: document.getElementById('cfg-auto-outfit').checked,
      autoWalk: document.getElementById('cfg-auto-walk').checked,
      aiProvider: document.getElementById('cfg-provider').value,
      aiBaseUrl: document.getElementById('cfg-baseurl').value.trim(),
      aiModel: document.getElementById('cfg-model').value.trim(),
      aiApiKey: document.getElementById('cfg-key').value.trim()
    });
    settingsModal.classList.remove('show');
    updateWindowFocusable();
    applyConfigOutfit();
    setupWaterTimer();
    say('设置保存好啦✨');
  });

  // IPC commands from Tray / Context menu
  window.petAPI.onCommand((cmd) => {
    if (cmd.type === 'outfit') {
      cfg.autoOutfit = false;
      cfg.outfit = cmd.value;
      window.petAPI.saveConfig({ autoOutfit: false, outfit: cmd.value });
      applyOutfitLayout(cmd.value);
      spawnParticles(['✨', '⭐', '💜'], 6);
      say(cmd.value === 'peek' ? '咻～变身 Q 版扒在任务栏边暗中观察你！' : '换好新衣服啦～好看吗？');
    } else if (cmd.type === 'toggle-pomo') {
      togglePomodoro();
    } else if (cmd.type === 'remind') {
      showReminderSign('喝口水吧！', 12000);
    } else if (cmd.type === 'open-chat') {
      openChat();
    } else if (cmd.type === 'open-settings') {
      openSettings();
    } else if (cmd.type === 'reset-pos') {
      posX = window.innerWidth - PET_W - 48;
      posY = window.innerHeight - PET_H + (anchor.classList.contains('peek-mode') ? 8 : 4);
      syncAnchorPos();
      engine.setState('idle');
      say('我回来啦～');
    } else if (cmd.type === 'greet') {
      spawnParticles(['✨', '💖'], 5);
      say(`${cfg.petName}在呢！双击我可以聊天哦～`);
    }
  });

  window.petAPI.onConfigUpdated((nextCfg) => {
    cfg = nextCfg;
    applyConfigOutfit();
    setupWaterTimer();
    if (!cfg.autoWalk && engine.state === 'walk') engine.setState('idle');
  });

  // Main 60fps animation & autonomous desktop wander loop
  let lastT = performance.now();
  function frame(now) {
    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    // Autonomous taskbar stroll when idle
    const canWander = cfg.autoWalk && !dragging && !pomoInterval && !chatPanel.classList.contains('show') && !settingsModal.classList.contains('show');
    if (canWander && engine.state === 'idle') {
      nextWanderAt -= dt;
      if (nextWanderAt <= 0) {
        const margin = 40;
        const maxX = Math.max(margin, window.innerWidth - PET_W - margin);
        // Walk a gentle random distance along the taskbar
        const delta = (Math.random() < 0.5 ? -1 : 1) * (140 + Math.random() * 260);
        walkTargetX = Math.max(margin, Math.min(maxX, posX + delta));
        if (Math.abs(walkTargetX - posX) > 60) {
          engine.setFacing(walkTargetX >= posX ? 1 : -1);
          engine.setState('walk');
        }
        nextWanderAt = 7 + Math.random() * 9;
      }
    } else if (engine.state === 'walk') {
      if (!canWander) {
        engine.setState('idle');
      } else {
        const dx = walkTargetX - posX;
        const step = Math.sign(dx) * Math.min(Math.abs(dx), walkSpeed * dt);
        posX += step;
        // Gently bring feet/paws to taskbar level while strolling
        const groundY = window.innerHeight - PET_H + (anchor.classList.contains('peek-mode') ? 8 : 4);
        posY += (groundY - posY) * Math.min(1, dt * 4);
        syncAnchorPos();
        if (Math.abs(walkTargetX - posX) < 4) {
          engine.setState('idle');
          nextWanderAt = 6 + Math.random() * 8;
        }
      }
    }

    engine.stepAndRender(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Welcome greeting
  setTimeout(() => {
    spawnParticles(['✨', '💖'], 5);
    say(`嗨～我是${cfg.petName}！摸我头、拎我晃、双击可以聊天，右键调设置哦～`, 5200);
  }, 600);
})();
