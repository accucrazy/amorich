/* 阿默大富翁：介面、對話、音效、開局與結局。 */
(function () {
  const D = window.AMO_DATA;
  const { createGame, RULES } = window.AMO_ENGINE;
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const rand = arr => arr[Math.floor(Math.random() * arr.length)];

  if (!window.THREE) {
    $('overlay').hidden = false;
    $('dialog').innerHTML = '<h2>3D 引擎沒載到</h2><p>這個遊戲第一次開啟需要網路，才能下載 Three.js。請連上網路後重新整理。</p>';
    return;
  }
  const scene = window.AMO_SCENE;

  let game, faces = {}, fast = false, soundOn = true;
  let idle = false;          // 只有在等玩家擲骰時，才能隨意找街坊聊天
  let talkingId = null;
  let keyAction = null;      // 空白鍵 / Enter 要按的按鈕

  const sleep = ms => new Promise(r => setTimeout(r, fast ? ms / 2.2 : ms));

  /* ---------- 音效 ---------- */
  let audio;
  const TUNES = { dice: [220, 300, 260, 340], hop: [520], coin: [880, 1320], buy: [523, 659, 784], build: [392, 523, 659, 1047], rent: [440, 330], card: [660, 880], win: [523, 659, 784, 1047, 784, 1047] };
  function sfx(name) {
    if (!soundOn) return;
    try {
      audio = audio || new AudioContext();
      TUNES[name].forEach((f, i) => {
        const o = audio.createOscillator(), g = audio.createGain();
        const t = audio.currentTime + i * 0.085;
        o.type = 'triangle';
        o.frequency.value = f;
        g.gain.setValueAtTime(name === 'hop' ? 0.035 : 0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
        o.connect(g).connect(audio.destination);
        o.start(t);
        o.stop(t + 0.17);
      });
    } catch { soundOn = false; }
  }

  /* ---------- 對話 ---------- */
  const speaker = id => D.NPCS[id] || game.state.players.find(p => p.id === id);

  function talk(id, text, more = false) {
    talkingId = id;
    $('talk').hidden = false;
    $('talk-avatar').src = faces[id];
    $('talk-who').textContent = speaker(id).name;
    $('talk-text').textContent = text;
    $('btn-more').hidden = !(more && D.NPCS[id]);
    const bubble = $('talk').querySelector('.bubble');
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
    scene.cheer(id);
  }

  function buttons(list) {
    const box = $('actions');
    box.innerHTML = '';
    keyAction = null;
    return new Promise(resolve => {
      list.forEach((o, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + (o.cls ?? (i === 0 ? 'primary' : ''));
        b.textContent = o.label;
        b.disabled = !!o.disabled;
        b.onclick = () => { box.innerHTML = ''; keyAction = null; resolve(o.value); };
        box.appendChild(b);
        if (!keyAction && !o.disabled) keyAction = b;
      });
    });
  }

  function modal(html, label = '好喔', target) {
    const d = $('dialog');
    d.innerHTML = html + `<button type="button" class="btn primary" id="modal-ok">${label}</button>`;
    $('overlay').hidden = false;
    const ok = $('modal-ok');
    ok.focus({ preventScroll: true });
    return new Promise(resolve => {
      ok.onclick = () => { if (target) target(); $('overlay').hidden = true; resolve(); };
    });
  }

  /* ---------- 玩家資訊 ---------- */
  function renderPlayers() {
    const st = game.state;
    $('players').innerHTML = st.players.map((p, i) => {
      const owned = game.ownedBy(p);
      const shops = owned.filter(k => st.lands[k].level > 0).length;
      const worth = game.worth(p);
      return `<div class="player${i === st.turn ? ' active' : ''}${p.out ? ' out' : ''}" style="--c:${p.color}">
        <img src="${faces[p.id]}" alt=""><b>${esc(p.name)}</b><span class="cash">$${p.cash}</span>
        <div class="meta"><span>地 ${owned.length}・店 ${shops}${game.hasFlagship(p) ? '・旗艦 ★' : ''}</span><span>資產 ${worth}</span></div>
        <div class="bar" title="大亨進度"><i style="width:${Math.min(100, worth / st.target * 100)}%"></i></div>
      </div>`;
    }).join('');
  }

  function tileInfo(i) {
    const s = D.SQUARES[i];
    if (s.type !== 'land') {
      const what = { start: `經過領薪水 $${RULES.salary}，再加各店營業額。`, chance: '抽一張機會卡。', fate: '抽一張命運卡，看你造化。', class: '停一回合。', cafe: `喝咖啡，撿到 $${RULES.cafeTip} 折價券。`, tasting: `每位對手付你 $${RULES.tastingFee}。` };
      return `${s.name}：${what[s.type]}`;
    }
    const land = game.state.lands[i];
    const owner = land.owner && game.state.players.find(p => p.id === land.owner);
    return `${s.name}｜招牌：${s.cake}｜地價 $${s.price}，蓋一級 $${game.buildCost(i)}。` +
      (owner ? `目前是 ${owner.name} 的${D.LEVELS[land.level]}，租金 $${game.rentOf(i)}。` : '還沒有主人。');
  }

  function onPick({ npc, tile, board }) {
    if (board) return window.AMO_BOARD.open();
    if (!game || !idle) return;
    if (npc) talk(npc, rand(D.NPCS[npc].lines), true);
    else talk('landlady', tileInfo(tile));
  }

  /* ---------- 引擎用的介面 ---------- */
  const ui = {
    refresh() { renderPlayers(); scene.update(game.state); },
    log(text) {
      const li = document.createElement('li');
      li.textContent = text;
      $('log').prepend(li);
      while ($('log').children.length > 60) $('log').lastChild.remove();
    },
    sfx,
    async turnStart(p) {
      $('turn-label').textContent = `第 ${game.state.round} 回合・${p.human ? '換你了' : p.name + ' 的回合'}・目標資產 $${game.state.target}`;
      scene.setFocus(p.id);
      renderPlayers();
      if (!p.human) await sleep(350);
    },
    async waitRoll(p) {
      if (!p.human) return sleep(400);
      idle = true;
      await buttons([{ label: '🎲 擲骰子', value: true, cls: 'roll' }]);
      idle = false;
    },
    async roll(n, p) {
      $('talk').hidden = true;
      sfx('dice');
      await scene.rollDice(n);
      $('turn-label').textContent = `${p.human ? '你' : p.name} 擲出 ${n} 點`;
      await sleep(350);
    },
    async hop(p) { sfx('hop'); await scene.hop(p); },
    async say(id, text, { wait = false, more = false } = {}) {
      talk(id, text, more);
      if (wait) { idle = false; await buttons([{ label: '好喔', value: true }]); }
      else await sleep(Math.min(2600, 900 + text.length * 35));
    },
    async choose(id, text, options, tile) {
      const s = D.SQUARES[tile];
      talk(id, `${text}（過路租金最高可到 $${Math.round(s.price * RULES.rentRate[3] / 100) * 100}）`);
      return buttons(options);
    },
    async card(kind, card, p) {
      sfx('card');
      const title = kind === 'chance' ? '機會' : '命運';
      const html = `<div class="gamecard" style="--c:${kind === 'chance' ? '#F2700F' : '#7B3F98'}">
        <span class="kind">${title}</span><h2>${esc(card.title)}</h2><p>${esc(card.text)}</p></div><p></p>`;
      if (p.human) return modal(html, '收下');
      $('talk').hidden = false;
      talk(p.id, `抽到${title}「${card.title}」：${card.text}`);
      await sleep(2000);
    },
    async money(p, amount) {
      const at = scene.screenPos(p.id);
      const el = document.createElement('div');
      el.className = 'floater' + (amount < 0 ? ' minus' : '');
      el.textContent = (amount > 0 ? '+$' : '−$') + Math.abs(amount);
      el.style.left = at.x + 'px';
      el.style.top = at.y + 'px';
      $('floaters').appendChild(el);
      setTimeout(() => el.remove(), 1500);
      if (amount > 0) sfx('coin');
      renderPlayers();
      await sleep(260);
    },
    async end(state) {
      $('actions').innerHTML = '';
      const w = state.winner;
      const me = state.players[0];
      const won = w === me;
      const reason = { tycoon: '資產達標又擁有旗艦店', last: '所有對手都收攤了', bust: '你的現金與店面都用光了' }[state.reason];
      if (won) { sfx('win'); confetti(); }
      const rows = [...state.players].sort((a, b) => game.worth(b) - game.worth(a))
        .map(p => `<tr><td>${esc(p.name)}</td><td>${p.out ? '收攤' : '$' + game.worth(p)}</td></tr>`).join('');
      await modal(`<h2>${won ? '🎂 你是蛋糕大亨！' : state.reason === 'bust' ? '收攤了……' : `${esc(w.name)} 成為蛋糕大亨`}</h2>
        <p>${reason}，共打了 ${state.round} 回合。</p>
        <p>「${esc(won ? '把簡單做到最好，你做到了。—— 老師傅阿樸' : w.win || '')}」</p>
        <table class="rank">${rows}</table>`, '再開一局', () => location.reload());
    },
  };

  function confetti() {
    const colors = ['#F2700F', '#862027', '#F5DFA6', '#D64F8C', '#7D9140'];
    for (let i = 0; i < 140; i++) {
      const c = document.createElement('i');
      c.style.cssText = `left:${Math.random() * 100}%;background:${rand(colors)};animation-duration:${2 + Math.random() * 2.5}s;animation-delay:${Math.random() * 1.2}s`;
      $('confetti').appendChild(c);
      setTimeout(() => c.remove(), 6000);
    }
  }

  /* ---------- 開局 ---------- */
  const HELP = `<ul>
    <li>每回合擲一顆 3D 骰子，沿著棋盤前進。</li>
    <li>停在空地可以買地、蓋蛋糕店；停回自己的地可以升級（小舖 → 門市 → 旗艦店）。</li>
    <li>別人走到你的店要付租金，集滿同一區再加成。</li>
    <li>經過阿默本店領薪水 $2000，外加各店營業額。</li>
    <li>資產達到目標、而且至少有一間旗艦店，就是<b>蛋糕大亨</b>。</li>
    <li>拖曳可轉視角，滾輪或雙指縮放；擲骰前可以點街坊聊天、點格子看資訊。</li>
    <li>棋盤中間的「街坊留言板」隨時可以點開留言。</li>
  </ul>`;

  async function start() {
    const colors = ['#F2700F', '#862027', '#2E9E6B', '#7B3F98'];
    const d = $('dialog');
    d.innerHTML = `<h2>阿默大富翁</h2><p>買地、蓋蛋糕店、收租，和街坊一路聊到成為蛋糕大亨。</p>
      <form id="setup">
        <label class="field"><span>老闆大名</span><input type="text" id="name" maxlength="8" value="小默"></label>
        <div class="field"><span>代表色</span><div class="swatches">${colors.map((c, i) =>
          `<input type="radio" name="color" id="c${i}" value="${c}"${i ? '' : ' checked'}><label for="c${i}" style="--c:${c}" title="顏色 ${i + 1}"></label>`).join('')}</div></div>
        <label class="field"><span>對手人數</span><select id="rivals"><option value="1">1 位</option><option value="2">2 位</option><option value="3" selected>3 位</option></select></label>
        <label class="field"><span>目標資產</span><select id="length">
          <option value="quick">快速局 $${RULES.targets.quick}</option>
          <option value="normal" selected>標準局 $${RULES.targets.normal}</option>
          <option value="long">長局 $${RULES.targets.long}</option></select></label>
        <button class="btn roll" type="submit">開店營業</button>
      </form>
      <p style="font-size:12px;color:var(--muted)">提案示意作品，非阿默官方網站。</p>`;
    $('overlay').hidden = false;

    $('setup').onsubmit = async e => {
      e.preventDefault();
      const playerName = $('name').value.trim() || '小默';
      const playerColor = document.querySelector('input[name=color]:checked').value;
      $('overlay').hidden = true;
      window.AMO_BOARD.setName(playerName);
      game = createGame({
        ui, playerName, playerColor,
        playerLook: { skin: '#F4CDAE', hair: '#4a2c22', style: 'short', hat: 'chef' },
        rivals: +$('rivals').value, length: $('length').value,
      });
      /* 棋格上的字要等字型載完才畫得漂亮；載不到就用系統字型 */
      await Promise.race([
        Promise.all(['900 66px "Noto Serif TC"', '700 36px "Noto Sans TC"'].map(f => document.fonts.load(f, D.SQUARES.map(s => s.name).join('')))).catch(() => {}),
        new Promise(r => setTimeout(r, 2500)),
      ]);
      faces = scene.portraits([
        ...Object.entries(D.NPCS).map(([id, n]) => ({ id, look: n.look })),
        ...game.state.players.map(p => ({ id: p.id, look: p.look, color: p.color })),
      ]);
      scene.init($('scene'), game.state.players, onPick);
      ui.log('開店大吉！街坊鄰居都來看熱鬧了。');
      renderPlayers();
      await ui.say('master', `${playerName}，歡迎加入蛋糕的世界！先擲骰子，看看命運把你帶去哪。`, { wait: true });
      game.run();
    };
  }

  /* ---------- 工具列 ---------- */
  $('btn-view').onclick = e => { e.target.textContent = scene.toggleFollow() ? '視角：跟拍' : '視角：全景'; };
  $('btn-speed').onclick = e => { fast = !fast; scene.setSpeed(fast ? 2.2 : 1); e.target.textContent = fast ? '速度：快' : '速度：一般'; };
  $('btn-sound').onclick = e => { soundOn = !soundOn; e.target.textContent = soundOn ? '音效：開' : '音效：關'; };
  $('btn-log').onclick = () => { $('log-box').classList.toggle(innerWidth > 900 ? 'closed' : 'open'); };
  $('btn-help').onclick = () => { if ($('overlay').hidden) modal('<h2>玩法</h2>' + HELP, '知道了'); };
  $('btn-restart').onclick = () => {
    if (!$('overlay').hidden) return;
    $('dialog').innerHTML = '<h2>重新開局？</h2><p>目前這局的進度不會保留。</p><button type="button" class="btn primary" id="yes">重新開局</button> <button type="button" class="btn" id="no">繼續玩</button>';
    $('overlay').hidden = false;
    $('yes').onclick = () => location.reload();
    $('no').onclick = () => { $('overlay').hidden = true; };
  };
  $('btn-more').onclick = () => {
    const others = D.NPCS[talkingId].lines.filter(l => l !== $('talk-text').textContent);
    $('talk-text').textContent = rand(others);
    scene.cheer(talkingId);
  };
  addEventListener('keydown', e => {
    if ((e.code === 'Space' || e.code === 'Enter') && keyAction && $('overlay').hidden && !window.AMO_BOARD.isOpen() && e.target === document.body) {
      e.preventDefault();
      keyAction.click();
    }
  });

  if (innerWidth <= 1400) $('log-box').classList.add('closed');   // 一般螢幕先收起快報，免得擋住街坊
  start();
})();
