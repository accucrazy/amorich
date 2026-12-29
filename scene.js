/* 阿默大富翁：Three.js 3D 場景（棋盤、蛋糕店、人偶、街坊、骰子、鏡頭）。 */
(function () {
  const D = window.AMO_DATA;
  const T = window.THREE;
  const S = 2.4;               // 格距
  const TOP = 0.3;             // 棋格頂面高度
  const SHOP_SCALE = 1.4;      // 蛋糕店放大倍率

  let renderer, scene, camera, dice;
  const tiles = [], buildings = [], tokens = {}, npcs = {}, tweens = [], spinners = [];
  const cam = { theta: 0, phi: 0.78, zoom: 1, target: new T.Vector3(), follow: false, focus: null };
  let onPick = () => {};
  let speed = 1;

  /* ---------- 小工具 ---------- */
  const mats = new Map();
  const mat = color => {
    if (!mats.has(color)) mats.set(color, new T.MeshStandardMaterial({ color, roughness: 0.75 }));
    return mats.get(color);
  };
  function mesh(geo, color, x = 0, y = 0, z = 0, parent) {
    const m = new T.Mesh(geo, typeof color === 'string' ? mat(color) : color);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    if (parent) parent.add(m);
    return m;
  }
  const box = (w, h, d) => new T.BoxGeometry(w, h, d);
  const cyl = (a, b, h, n = 24) => new T.CylinderGeometry(a, b, h, n);
  const ball = (r, n = 20) => new T.SphereGeometry(r, n, n);

  function tween(ms, fn) {
    return new Promise(resolve => tweens.push({ start: performance.now(), ms: Math.max(1, ms / speed), fn, resolve }));
  }
  const ease = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  function canvasTexture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  const gridOf = i => (i <= 6 ? [6 - i, 6] : i <= 12 ? [0, 12 - i] : i <= 18 ? [i - 12, 0] : [6, i - 18]);
  const tilePos = i => { const [c, r] = gridOf(i); return new T.Vector3((c - 3) * S, TOP, (r - 3) * S); };

  /* ---------- 六瓣花 ---------- */
  function flowerShape(r) {
    const s = new T.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const p = (dist, off) => [Math.cos(a + off) * dist * r, Math.sin(a + off) * dist * r];
      if (i === 0) s.moveTo(...p(0.16, -Math.PI / 6));
      s.bezierCurveTo(...p(0.55, -0.1), ...p(0.75, -0.3), ...p(0.9, -0.2));
      s.bezierCurveTo(...p(1.05, -0.08), ...p(1.05, 0.08), ...p(0.9, 0.2));
      s.bezierCurveTo(...p(0.75, 0.3), ...p(0.55, 0.1), ...p(0.16, Math.PI / 6));
    }
    return s;
  }
  function flower(r, depth, color) {
    const g = new T.ExtrudeGeometry(flowerShape(r), { depth, bevelEnabled: false, curveSegments: 10 });
    g.rotateX(-Math.PI / 2);
    return mesh(g, color);
  }

  /* ---------- 棋格 ---------- */
  const ICON = { start: '🏠', chance: '？', fate: '✦', class: '🎓', cafe: '☕', tasting: '🍰' };
  const TINT = { start: '#FBE0C4', chance: '#FFF0C2', fate: '#E9DCF2', class: '#DCEBD6', cafe: '#F3E3D0', tasting: '#FADBE2' };

  function tileTexture(i, ownerColor) {
    const s = D.SQUARES[i];
    return canvasTexture(256, 256, (g, w, h) => {
      g.fillStyle = s.type === 'land' ? '#FFFDF8' : TINT[s.type];
      g.fillRect(0, 0, w, h);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (s.type === 'land') {
        g.fillStyle = D.DISTRICTS[s.d].color;
        g.fillRect(0, 0, w, 58);
        g.fillStyle = '#fff';
        g.font = '700 28px "Noto Sans TC", sans-serif';
        g.fillText(D.DISTRICTS[s.d].name, w / 2, 31);
        g.fillStyle = '#3A2117';
        g.font = '900 66px "Noto Serif TC", serif';
        g.fillText(s.name, w / 2, 160);
        g.fillStyle = '#862027';
        g.font = '700 38px "Noto Sans TC", sans-serif';
        g.fillText('$' + s.price, w / 2, 222);
      } else {
        g.fillStyle = '#862027';
        g.font = '700 82px "Noto Sans TC", sans-serif';
        g.fillText(ICON[s.type], w / 2, 78);
        g.font = `900 ${s.name.length > 5 ? 38 : 48}px "Noto Serif TC", serif`;
        g.fillText(s.name, w / 2, 165);
        g.font = '500 28px "Noto Sans TC", sans-serif';
        g.fillStyle = '#7B6555';
        g.fillText(s.sub || '抽一張', w / 2, 220);
      }
      if (ownerColor) {
        g.strokeStyle = ownerColor;
        g.lineWidth = 22;
        g.strokeRect(11, 11, w - 22, h - 22);
      }
    });
  }

  /* ---------- 蛋糕店 ---------- */
  function shop(level, color) {
    const g = new T.Group();
    if (level === 0) {             // 只有地：插旗
      mesh(cyl(0.04, 0.04, 0.9, 8), '#8A5A3C', 0, 0.45, 0, g);
      mesh(box(0.5, 0.3, 0.04), color, 0.26, 0.74, 0, g);
      return g;
    }
    const w = [0, 0.9, 1.15, 1.4][level];
    const floors = level;
    for (let f = 0; f < floors; f++) {
      const y = f * 0.5;
      mesh(box(w, 0.44, 0.62), f % 2 ? '#F6DFA8' : '#FFF4DE', 0, y + 0.22, 0, g);
      mesh(box(w + 0.04, 0.07, 0.66), '#8A4B2A', 0, y + 0.47, 0, g);
      for (let n = 0; n <= f && n < 2; n++) mesh(box(0.2, 0.2, 0.02), '#8FD0E8', (n - Math.min(f, 1) / 2) * 0.42, y + 0.25, 0.32, g);
    }
    mesh(box(w + 0.1, 0.09, 0.3), color, 0, 0.42, 0.42, g).rotation.x = 0.4;   // 店主顏色的雨遮
    const roof = floors * 0.5 + 0.02;
    mesh(cyl(0.3, 0.3, 0.2), '#F2C879', 0, roof + 0.1, 0, g);
    mesh(cyl(0.31, 0.31, 0.06), '#FFF8EC', 0, roof + 0.22, 0, g);
    mesh(ball(0.09), '#C8283C', 0, roof + 0.32, 0, g);
    if (level === 3) {
      const crown = flower(0.34, 0.08, '#F2700F');
      crown.rotation.x = Math.PI / 2;
      crown.position.set(0, roof + 0.74, 0);
      g.add(crown);
      spinners.push(crown);
    }
    return g;
  }

  /* ---------- 人偶與貓 ---------- */
  function figure(look, color) {
    const g = new T.Group();
    const body = color || look.body || '#F2700F';
    if (look.cat) {
      mesh(ball(0.34), body, 0, 0.32, 0, g).scale.set(1, 0.95, 1.15);
      mesh(ball(0.28), body, 0, 0.8, 0.12, g);
      for (const x of [-0.16, 0.16]) {
        mesh(new T.ConeGeometry(0.11, 0.22, 8), body, x, 1.08, 0.1, g);
        mesh(ball(0.038, 8), '#222', x * 0.65, 0.84, 0.38, g);
      }
      mesh(ball(0.035, 8), '#E8788A', 0, 0.76, 0.4, g);
      mesh(cyl(0.06, 0.08, 0.7, 8), body, 0.3, 0.55, -0.3, g).rotation.z = -0.5;
      return g;
    }
    const skin = look.skin, hair = look.hair;
    mesh(cyl(0.2, 0.36, 0.62), body, 0, 0.31, 0, g);
    mesh(ball(0.2), body, 0, 0.6, 0, g);
    mesh(ball(0.3), skin, 0, 0.98, 0, g);
    for (const x of [-0.11, 0.11]) {
      mesh(ball(0.036, 8), '#1d130e', x, 1.0, 0.28, g);
      mesh(ball(0.05, 8), '#F19A9A', x * 1.7, 0.91, 0.24, g).scale.z = 0.3;
      if (look.glasses) mesh(new T.TorusGeometry(0.082, 0.014, 6, 18), '#3A2117', x, 1.0, 0.31, g);
    }
    mesh(new T.TorusGeometry(0.075, 0.016, 6, 12, Math.PI), '#8B2F35', 0, 0.91, 0.29, g).rotation.z = Math.PI;

    const cap = () => mesh(new T.SphereGeometry(0.32, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), hair, 0, 1.0, -0.015, g).rotation.x = -0.25;
    if (look.style !== 'bald') cap();
    else for (const x of [-0.27, 0.27]) mesh(ball(0.09, 10), hair, x, 1.02, -0.05, g);
    if (look.style === 'curly') for (let i = 0; i < 9; i++) { const a = Math.PI * (i / 8); mesh(ball(0.11, 8), hair, Math.cos(a) * 0.29, 1.1 + Math.sin(a) * 0.17, -0.06, g); }
    if (look.style === 'bob' || look.style === 'long') {
      const len = look.style === 'long' ? 0.62 : 0.34;
      mesh(box(0.56, len, 0.16), hair, 0, 1.12 - len / 2, -0.22, g);
    }
    if (look.style === 'twin') for (const x of [-0.37, 0.37]) mesh(ball(0.14, 10), hair, x, 0.98, -0.05, g).scale.y = 1.5;
    if (look.style === 'bun') mesh(ball(0.16, 10), hair, 0, 1.36, -0.08, g);
    if (look.style === 'spiky') for (let i = -2; i <= 2; i++) mesh(new T.ConeGeometry(0.08, 0.22, 6), hair, i * 0.11, 1.33 - Math.abs(i) * 0.04, 0, g).rotation.z = -i * 0.3;
    if (look.hat === 'chef') {
      mesh(cyl(0.21, 0.21, 0.2), '#ffffff', 0, 1.31, 0, g);
      for (const [x, z] of [[-0.14, 0], [0.14, 0], [0, 0.1], [0, -0.1], [0, 0]]) mesh(ball(0.15, 10), '#ffffff', x, 1.45, z, g);
    }
    if (look.hat === 'helmet') mesh(new T.SphereGeometry(0.34, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), '#F2700F', 0, 1.08, 0, g);
    if (look.bow) for (const x of [-0.09, 0.09]) mesh(new T.ConeGeometry(0.08, 0.17, 8), look.bow, 0.18 + x, 1.3, 0.1, g).rotation.z = x > 0 ? Math.PI / 2 : -Math.PI / 2;
    if (look.small) g.scale.setScalar(0.8);
    return g;
  }

  /* 把人偶拍成頭像圖 */
  function portraits(list) {
    const r = new T.WebGLRenderer({ antialias: true, alpha: true });
    r.setSize(160, 160);
    const sc = new T.Scene();
    sc.add(new T.HemisphereLight('#ffffff', '#c9a98a', 2.4));
    const sun = new T.DirectionalLight('#ffffff', 1.2);
    sun.position.set(2, 3, 4);
    sc.add(sun);
    const c = new T.PerspectiveCamera(30, 1, 0.1, 20);
    c.position.set(0, 1.1, 2.55);
    c.lookAt(0, 0.95, 0);
    const out = {};
    for (const { id, look, color } of list) {
      const f = figure({ ...look, small: false }, color);
      if (look.cat) f.position.y = 0.2;
      sc.add(f);
      r.render(sc, c);
      out[id] = r.domElement.toDataURL();
      sc.remove(f);
    }
    r.dispose();
    r.forceContextLoss();
    return out;
  }

  function nameSprite(text) {
    const tex = canvasTexture(320, 80, (g, w, h) => {
      g.font = '700 36px "Noto Sans TC", sans-serif';
      const tw = Math.min(g.measureText(text).width + 36, w);
      g.fillStyle = 'rgba(58,33,23,.86)';
      g.beginPath();
      g.roundRect((w - tw) / 2, 8, tw, 64, 32);
      g.fill();
      g.fillStyle = '#FFF4DE';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2, 42);
    });
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(2.3, 0.575, 1);
    return sp;
  }

  /* ---------- 骰子 ---------- */
  function makeDice() {
    const PIPS = { 1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]], 4: [[1, 1], [1, 3], [3, 1], [3, 3]],
      5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]], 6: [[1, 1], [1, 2], [1, 3], [3, 1], [3, 2], [3, 3]] };
    const faces = [3, 4, 1, 6, 2, 5];   // +x -x +y -y +z -z
    const materials = faces.map(n => new T.MeshStandardMaterial({
      roughness: 0.35,
      map: canvasTexture(128, 128, g => {
        g.fillStyle = '#FFFDF8'; g.fillRect(0, 0, 128, 128);
        g.strokeStyle = '#F2700F'; g.lineWidth = 7; g.strokeRect(5, 5, 118, 118);
        g.fillStyle = n === 1 ? '#F2700F' : '#862027';
        for (const [a, b] of PIPS[n]) { g.beginPath(); g.arc(a * 32, b * 32, n === 1 ? 24 : 12, 0, Math.PI * 2); g.fill(); }
      }),
    }));
    const d = mesh(box(1.4, 1.4, 1.4), materials[0]);
    d.material = materials;
    d.position.set(0, 1.0, 2.6);
    return d;
  }

  const FACE_UP = { 1: [0, 0, 0], 6: [Math.PI, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0] };

  async function rollDice(n) {
    const Y = new T.Vector3(0, 1, 0);
    const end = new T.Quaternion().setFromAxisAngle(Y, (Math.random() - 0.5) * 0.9)
      .multiply(new T.Quaternion().setFromEuler(new T.Euler(...FACE_UP[n])));
    const axis = new T.Vector3(Math.random() + 0.3, Math.random() - 0.5, Math.random() + 0.3).normalize();
    const from = new T.Vector3((Math.random() - 0.5) * 6, 0, 5);
    const to = new T.Vector3((Math.random() - 0.5) * 2, 0, 2.2 + Math.random());
    const spin = new T.Quaternion();
    await tween(1250, t => {
      const e = 1 - Math.pow(1 - t, 3);
      dice.position.lerpVectors(from, to, e);
      dice.position.y = 0.86 + Math.abs(Math.cos(t * Math.PI * 2.5)) * 5 * Math.pow(1 - t, 1.6);
      dice.quaternion.copy(end).multiply(spin.setFromAxisAngle(axis, (1 - e) * Math.PI * 7));
    });
  }

  /* ---------- 場景 ---------- */
  function init(canvas, players, pickHandler) {
    onPick = pickHandler;
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(38, 1, 0.5, 300);

    scene.add(new T.HemisphereLight('#ffffff', '#d9b48c', 2.0));
    const sun = new T.DirectionalLight('#fff2dc', 1.6);
    sun.position.set(-9, 18, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 });
    sun.shadow.bias = -0.0005;
    scene.add(sun);

    /* 桌面與底座 */
    mesh(cyl(19, 19, 0.6, 72), '#E9D3AE', 0, -0.95, 0, scene);
    mesh(box(S * 7 + 0.8, 0.65, S * 7 + 0.8), '#862027', 0, -0.34, 0, scene);
    mesh(box(S * 5 - 0.2, 0.2, S * 5 - 0.2), '#FDF7EA', 0, 0.05, 0, scene);
    const big = flower(5.2, 0.03, '#F1E6CF');
    big.position.y = 0.14;
    scene.add(big);

    /* 中央大蛋糕 */
    const cake = new T.Group();
    mesh(cyl(2.1, 2.2, 0.16, 40), '#ffffff', 0, 0.08, 0, cake);
    mesh(cyl(1.75, 1.75, 0.7, 40), '#F2C879', 0, 0.5, 0, cake);
    mesh(cyl(1.79, 1.79, 0.14, 40), '#FFF8EC', 0, 0.9, 0, cake);
    mesh(cyl(1.15, 1.15, 0.6, 40), '#F2C879', 0, 1.27, 0, cake);
    mesh(cyl(1.19, 1.19, 0.14, 40), '#8A4B2A', 0, 1.62, 0, cake);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; mesh(ball(0.17, 10), '#C8283C', Math.cos(a) * 1.46, 1.07, Math.sin(a) * 1.46, cake); }
    const sign = flower(0.85, 0.2, '#F2700F');
    sign.rotation.x = Math.PI / 2;
    sign.position.set(0, 2.75, 0);
    cake.add(sign);
    mesh(cyl(0.05, 0.05, 0.7, 8), '#8A5A3C', 0, 2.0, -0.1, cake);
    cake.position.set(0, 0.15, -1.8);
    scene.add(cake);
    spinners.push(sign);

    /* 街坊留言板 */
    const notice = new T.Group();
    for (const x of [-1.05, 1.05]) mesh(cyl(0.09, 0.09, 1.5, 10), '#8A5A3C', x, 0.75, 0, notice);
    mesh(box(2.8, 1.6, 0.16), '#8A5A3C', 0, 1.7, 0, notice);
    mesh(box(3.0, 0.18, 0.34), '#862027', 0, 2.58, 0, notice);
    const face = new T.Mesh(new T.PlaneGeometry(2.56, 1.36), new T.MeshBasicMaterial({
      map: canvasTexture(512, 272, (g, w, h) => {
        g.fillStyle = '#FFF4DE'; g.fillRect(0, 0, w, h);
        for (const [x, y, c] of [[30, 150, '#FADBE2'], [190, 162, '#DCEBD6'], [350, 148, '#FFE59A']]) { g.fillStyle = c; g.fillRect(x, y, 130, 95); }
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = '#862027'; g.font = '900 76px "Noto Serif TC", serif'; g.fillText('街坊留言板', w / 2, 66);
        g.fillStyle = '#3A2117'; g.font = '700 34px "Noto Sans TC", sans-serif'; g.fillText('點我留言', w / 2, 122);
      }),
    }));
    face.position.set(0, 1.7, 0.09);
    notice.add(face);
    notice.position.set(4.2, 0.15, -1.2);
    notice.rotation.y = -0.28;
    notice.userData = { board: true };
    scene.add(notice);

    /* 棋格 */
    D.SQUARES.forEach((s, i) => {
      const side = mat('#D8BC93');
      const top = new T.MeshStandardMaterial({ map: tileTexture(i), roughness: 0.85 });
      const m = mesh(box(S - 0.12, TOP, S - 0.12), side);
      m.material = [side, side, top, side, side, side];
      m.position.copy(tilePos(i)).setY(TOP / 2);
      m.userData = { tile: i };
      scene.add(m);
      tiles.push({ mesh: m, top, owner: null, level: -1 });
    });

    /* 街坊 NPC 站在棋盤左、右、後方 */
    const E = 3.5 * S + 1.5;
    const spots = [[-6, -E], [-2, -E], [2, -E], [6, -E], [-E, -4.8], [-E, 0], [-E, 4.8], [E, -4.8], [E, 0], [E, 4.8]];
    Object.entries(D.NPCS).forEach(([id, npc], k) => {
      const g = new T.Group();
      mesh(cyl(0.75, 0.85, 0.3, 28), '#FFF8EC', 0, 0.15, 0, g);
      const body = figure(npc.look);
      body.scale.multiplyScalar(1.25);
      body.position.y = 0.3;
      const label = nameSprite(npc.name);
      label.position.y = 2.75;
      g.add(body, label);
      const [x, z] = spots[k];
      g.position.set(x, -0.65, z);
      body.rotation.y = Math.atan2(-x, -z) * 0.55;
      g.userData = { npc: id };
      scene.add(g);
      npcs[id] = { group: g, body, phase: k };
    });

    /* 玩家棋子 */
    players.forEach((p, i) => {
      const g = new T.Group();
      mesh(cyl(0.38, 0.42, 0.14, 24), p.color, 0, 0.07, 0, g);
      const body = figure(p.look, p.color);
      body.position.y = 0.12;
      body.scale.multiplyScalar(0.76);
      g.add(body);
      scene.add(g);
      tokens[p.id] = { group: g, slot: i, pos: 0 };
      g.position.copy(spot(p.id, 0));
    });

    dice = makeDice();
    scene.add(dice);

    addEventListener('resize', resize);
    resize();
    controls(canvas);
    renderer.setAnimationLoop(frame);
  }

  const OFFSETS = [[-0.62, -0.2], [0.62, -0.2], [-0.4, -0.8], [0.4, -0.8]];   // 靠後站，才不會擋住地名
  function spot(id, i) {
    const [x, z] = OFFSETS[tokens[id].slot];
    return tilePos(i).add(new T.Vector3(x, 0, z));
  }

  async function hop(p) {
    const tk = tokens[p.id];
    const from = tk.group.position.clone(), to = spot(p.id, p.pos);
    tk.pos = p.pos;
    await tween(210, t => {
      tk.group.position.lerpVectors(from, to, ease(t));
      tk.group.position.y = TOP + Math.sin(t * Math.PI) * 1.1;
    });
  }

  function setFocus(id) { cam.focus = id; }

  function update(state) {
    state.players.forEach(p => { tokens[p.id].group.visible = !p.out; });
    state.lands.forEach((land, i) => {
      if (!land) return;
      const t = tiles[i];
      if (t.owner === land.owner && t.level === land.level) return;
      const ownerChanged = t.owner !== land.owner;
      t.owner = land.owner;
      t.level = land.level;
      const color = land.owner && state.players.find(p => p.id === land.owner).color;
      if (ownerChanged) {
        t.top.map.dispose();
        t.top.map = tileTexture(i, color);
      }
      if (buildings[i]) {
        buildings[i].traverse(o => { const k = spinners.indexOf(o); if (k >= 0) spinners.splice(k, 1); });
        scene.remove(buildings[i]);
        buildings[i] = null;
      }
      if (!color) return;
      const b = shop(land.level, color);
      b.position.copy(tilePos(i)).add(new T.Vector3(0, 0, -0.62));
      b.userData = { tile: i };
      scene.add(b);
      buildings[i] = b;
      tween(450, k => b.scale.setScalar(Math.max(0.01, SHOP_SCALE * k * (1 + Math.sin(k * Math.PI) * 0.3))));
    });
  }

  function cheer(id) {
    const target = npcs[id] ? npcs[id].body : tokens[id] && tokens[id].group.children[1];
    if (!target || target.userData.busy) return;
    target.userData.busy = true;
    const y = target.position.y, r = target.rotation.y;
    tween(600, t => {
      target.position.y = y + Math.abs(Math.sin(t * Math.PI * 2)) * 0.5;
      target.rotation.y = r + ease(t) * Math.PI * 2;
    }).then(() => { target.userData.busy = false; target.rotation.y = r; target.position.y = y; });
  }

  /* ---------- 鏡頭與操作 ---------- */
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, 0, h * 0.075, w, h);   // 畫面往上挪，下方留給對話框
    camera.updateProjectionMatrix();
  }

  function placeCamera() {
    const goal = new T.Vector3();
    let close = 1;
    if (cam.follow && cam.focus && tokens[cam.focus]) {
      goal.copy(tokens[cam.focus].group.position).setY(0);
      close = 0.55;
    }
    cam.target.lerp(goal, 0.08);
    cam.smooth = cam.smooth === undefined ? close : cam.smooth + (close - cam.smooth) * 0.06;
    const fit = Math.max(1, (innerWidth > 900 ? 1.68 : 1.25) / camera.aspect);   // 寬螢幕兩側要留給資訊欄
    const r = 33 * fit * cam.zoom * cam.smooth;
    camera.position.set(
      cam.target.x + r * Math.sin(cam.phi) * Math.sin(cam.theta),
      cam.target.y + r * Math.cos(cam.phi),
      cam.target.z + r * Math.sin(cam.phi) * Math.cos(cam.theta));
    camera.lookAt(cam.target);
  }

  function controls(canvas) {
    const pts = new Map();
    let moved = 0, pinch = 0;
    const clampZoom = z => Math.min(1.5, Math.max(0.45, z));
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) moved = 0;
      pinch = 0;
    });
    canvas.addEventListener('pointermove', e => {
      const last = pts.get(e.pointerId);
      if (!last) return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) cam.zoom = clampZoom(cam.zoom * pinch / dist);
        pinch = dist;
      } else {
        cam.theta -= dx * 0.006;
        cam.phi = Math.min(1.25, Math.max(0.12, cam.phi - dy * 0.005));
      }
    });
    const up = e => {
      if (!pts.delete(e.pointerId) || moved > 6 || e.type !== 'pointerup') return;
      const ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
      for (const hit of ray.intersectObjects(scene.children, true)) {
        for (let o = hit.object; o; o = o.parent) {
          if (o.userData.board || o.userData.npc !== undefined || o.userData.tile !== undefined) return onPick(o.userData);
        }
      }
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); cam.zoom = clampZoom(cam.zoom * (1 + Math.sign(e.deltaY) * 0.08)); }, { passive: false });
  }

  function screenPos(id) {
    const v = tokens[id].group.position.clone().add(new T.Vector3(0, 1.8, 0)).project(camera);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }

  function frame(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      const t = Math.min(1, Math.max(0, (now - tw.start) / tw.ms));
      tw.fn(t);
      if (t === 1) { tweens.splice(i, 1); tw.resolve(); }
    }
    for (const s of spinners) s.rotation.y = now / 900;
    for (const n of Object.values(npcs)) if (!n.body.userData.busy) n.body.position.y = 0.3 + Math.sin(now / 420 + n.phase) * 0.05;
    placeCamera();
    renderer.render(scene, camera);
  }

  window.AMO_SCENE = {
    init, update, hop, rollDice, cheer, setFocus, screenPos, portraits,
    toggleFollow() { cam.follow = !cam.follow; if (!cam.follow) { cam.theta = 0; cam.phi = 0.78; cam.zoom = 1; } return cam.follow; },
    setSpeed(v) { speed = v; },
  };
})();
