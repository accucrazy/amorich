/* 阿默大富翁：遊戲規則。畫面由 ui 物件負責，所以這支也能在 Node 裡跑模擬。 */
(function (root) {
  const D = typeof module !== 'undefined' ? require('./data.js') : root.AMO_DATA;

  const RULES = {
    startCash: 10000,
    salary: 2000,
    dieFaces: 6,
    rentRate: [0.2, 0.7, 1.6, 3],   // 依店面等級，乘上地價
    salesRate: 0.15,                 // 回本店時，每級店面的營業額
    setBonus: 1.5,                   // 集滿整區的租金加成
    cafeTip: 300,
    tastingFee: 300,
    targets: { quick: 22000, normal: 32000, long: 48000 },
  };

  const round = n => Math.round(n / 100) * 100;

  function createGame({ ui, playerName = '你', playerColor = '#F2700F', playerLook = {}, rivals = 3, length = 'normal', rng = Math.random, allAI = false }) {
    const pick = arr => arr[Math.floor(rng() * arr.length)];
    const players = [
      { id: 'me', name: playerName, color: playerColor, human: !allAI, reserve: 1500, look: playerLook },
      ...D.RIVALS.slice(0, rivals).map(r => ({ ...r, human: false })),
    ].map(p => ({ ...p, cash: RULES.startCash, pos: 0, skip: 0, out: false }));

    const lands = D.SQUARES.map(s => (s.type === 'land' ? { owner: null, level: 0 } : null));
    const state = { players, lands, round: 1, turn: 0, over: false, winner: null, reason: null, target: RULES.targets[length] };

    /* ---------- 查詢 ---------- */
    const buildCost = i => round(D.SQUARES[i].price * 0.6);
    const ownedBy = p => lands.map((l, i) => (l && l.owner === p.id ? i : -1)).filter(i => i >= 0);
    const hasSet = (ownerId, d) => D.SQUARES.every((s, i) => s.d !== d || lands[i].owner === ownerId);
    const rentOf = i => {
      const s = D.SQUARES[i], l = lands[i];
      return round(s.price * RULES.rentRate[l.level] * (l.owner && hasSet(l.owner, s.d) ? RULES.setBonus : 1));
    };
    const worth = p => p.cash + ownedBy(p).reduce((sum, i) => sum + D.SQUARES[i].price + lands[i].level * buildCost(i), 0);
    const alive = () => players.filter(p => !p.out);
    const byId = id => players.find(p => p.id === id);
    const hasFlagship = p => ownedBy(p).some(i => lands[i].level === 3);

    /* ---------- 金流 ---------- */
    async function gain(p, amount) {
      if (!amount) return;
      p.cash += amount;
      await ui.money(p, amount);
    }

    /* 扣款。錢不夠就半價賣店、賣地；還是不夠就破產。 */
    async function charge(p, amount, to) {
      if (p.out) return 0;
      while (p.cash < amount) {
        const mine = ownedBy(p);
        if (!mine.length) break;
        const i = mine.sort((a, b) => D.SQUARES[a].price - D.SQUARES[b].price)[0];
        const l = lands[i];
        let back;
        if (l.level > 0) { back = buildCost(i) / 2; l.level--; ui.log(`${p.name} 周轉不靈，半價拆掉${D.SQUARES[i].name}一級店面。`); }
        else { back = D.SQUARES[i].price / 2; l.owner = null; ui.log(`${p.name} 忍痛半價賣掉${D.SQUARES[i].name}。`); }
        ui.refresh();
        await gain(p, back);
      }
      const paid = Math.min(p.cash, amount);
      await gain(p, -paid);
      if (to && paid) await gain(to, paid);
      if (paid < amount) await bankrupt(p);
      ui.refresh();
      return paid;
    }

    async function bankrupt(p) {
      p.out = true;
      p.cash = 0;
      ownedBy(p).forEach(i => { lands[i].owner = null; lands[i].level = 0; });
      ui.log(`${p.name} 破產了，收攤回家練打蛋。`);
      ui.refresh();
      await ui.say('master', `${p.name} 的鐵門拉下來了。別難過，蛋糕會塌，人也會，重烤就好。`, { wait: true });
    }

    /* ---------- 移動 ---------- */
    async function walk(p, steps) {
      const dir = Math.sign(steps);
      for (let n = Math.abs(steps); n > 0; n--) {
        p.pos = (p.pos + dir + D.SQUARES.length) % D.SQUARES.length;
        await ui.hop(p);
        if (p.pos === 0 && dir > 0) await payday(p);
      }
    }

    async function payday(p) {
      const sales = ownedBy(p).reduce((sum, i) => sum + round(D.SQUARES[i].price * RULES.salesRate * lands[i].level), 0);
      await gain(p, RULES.salary + sales);
      const text = `${p.name} 領薪水 ${RULES.salary} 元${sales ? `，加上各店營業額 ${sales} 元` : ''}`;
      ui.log(text);
      ui.sfx('coin');
      await ui.say('master', `${pick(D.LINES.start)}（${text}）`);
    }

    /* ---------- 落點事件 ---------- */
    async function landOn(p, depth = 0) {
      if (p.out) return;
      const i = p.pos, s = D.SQUARES[i];
      if (s.type === 'land') return onLand(p, i);
      if (s.type === 'chance' || s.type === 'fate') return draw(p, s.type, depth);
      if (s.type === 'start') return banter(p);
      if (s.type === 'class') {
        p.skip = 1;
        ui.log(`${p.name} 去烘焙教室進修，下回合暫停。`);
        return ui.say('master', `歡迎來上課！今天教「如何忍住不偷吃」。${p.name} 下一回合要留下來補課。`, { wait: p.human });
      }
      if (s.type === 'cafe') {
        await gain(p, RULES.cafeTip);
        ui.log(`${p.name} 在 Amo Café 撿到 ${RULES.cafeTip} 元折價券。`);
        return ui.say('cat', `喵。（翻譯：${pick(D.LINES.cafe)}座位上還有 ${RULES.cafeTip} 元折價券。）`, { wait: p.human });
      }
      if (s.type === 'tasting') {
        await ui.say('auntie', `試吃大會開始！阿姨幫 ${p.name} 吆喝，每位對手付 ${RULES.tastingFee} 元入場。`, { wait: p.human });
        for (const o of alive()) if (o !== p) await charge(o, RULES.tastingFee, p);
      }
    }

    async function banter(p) {
      const id = pick(Object.keys(D.NPCS));
      await ui.say(id, pick(D.NPCS[id].lines), { wait: p.human, more: true });
    }

    async function onLand(p, i) {
      const s = D.SQUARES[i], l = lands[i];

      if (l.owner === null) {
        const cost = buildCost(i);
        if (p.cash < s.price) return ui.say('landlady', `${s.name}地價 ${s.price} 元，你口袋不太夠耶。沒關係，看看不用錢。`, { wait: p.human });
        let choice = 0;
        if (p.human) {
          choice = await ui.choose('landlady', `${s.greet}這塊地 ${s.price} 元，要嗎？`, [
            { label: `買地＋蓋小舖 $${s.price + cost}`, value: 2, disabled: p.cash < s.price + cost },
            { label: `只買地 $${s.price}`, value: 1 },
            { label: '先不要', value: 0 },
          ], i);
        } else if (p.cash - s.price >= p.reserve) {
          choice = p.cash - s.price - cost >= p.reserve ? 2 : 1;
        }
        if (!choice) return banter(p);
        await gain(p, -s.price);
        l.owner = p.id;
        ui.log(`${p.name} 買下${s.name}。`);
        ui.sfx('buy');
        ui.refresh();
        if (choice === 2) await build(p, i);
        if (hasSet(p.id, s.d)) ui.log(`${p.name} 集滿「${D.DISTRICTS[s.d].name}」，租金加成！`);
        if (p.buy) await ui.say(p.id, pick(p.buy));
        else await banter(p);
        return;
      }

      if (l.owner === p.id) {
        if (l.level >= 3) return ui.say('lily', `${s.name}旗艦店排隊排到隔壁鄉鎮了！老闆你紅了！`, { wait: p.human });
        const cost = buildCost(i), next = D.LEVELS[l.level + 1];
        let yes;
        if (p.human) {
          yes = await ui.choose('rider', `老闆回來巡${s.name}啦！招牌是${s.cake}。要蓋成「${next}」嗎？`, [
            { label: `蓋${next} $${cost}`, value: true, disabled: p.cash < cost },
            { label: '下次再說', value: false },
          ], i);
        } else yes = p.cash - cost >= p.reserve;
        if (!yes) return banter(p);
        await build(p, i);
        await ui.say(pick(['chief', 'kid', 'bride', 'dad']), pick(D.LINES.build), { wait: p.human });
        return;
      }

      /* 別人的地：付租金 */
      const owner = byId(l.owner), rent = rentOf(i);
      ui.log(`${p.name} 在${s.name}付 ${owner.name} 租金 ${rent} 元。`);
      ui.sfx('rent');
      if (owner.rent) await ui.say(owner.id, `${pick(owner.rent)}（租金 ${rent} 元）`, { wait: p.human });
      else await ui.say('lily', `叮！${p.name} 走進你的${s.name}${D.LEVELS[l.level]}，貢獻租金 ${rent} 元！`, { wait: true });
      await charge(p, rent, owner);
      if (p.pay && !p.out) await ui.say(p.id, pick(p.pay));
    }

    async function build(p, i) {
      await gain(p, -buildCost(i));
      lands[i].level++;
      ui.log(`${p.name} 在${D.SQUARES[i].name}蓋了${D.LEVELS[lands[i].level]}。`);
      ui.sfx('build');
      ui.refresh();
    }

    async function draw(p, kind, depth) {
      const card = pick(kind === 'chance' ? D.CHANCE : D.FATE);
      ui.log(`${p.name} 抽到${kind === 'chance' ? '機會' : '命運'}：${card.title}`);
      await ui.card(kind, card, p);

      if (card.money > 0) await gain(p, card.money);
      if (card.money < 0) await charge(p, -card.money);
      if (card.perShop) {
        const n = ownedBy(p).filter(i => lands[i].level > 0).length;
        if (n) await charge(p, card.perShop * n);
      }
      if (card.collect) for (const o of alive()) if (o !== p) await charge(o, card.collect, p);
      if (card.give) for (const o of alive()) if (o !== p) await charge(p, card.give, o);
      if (card.upgrade) {
        const up = ownedBy(p).filter(i => lands[i].level < 3).sort((a, b) => D.SQUARES[b].price - D.SQUARES[a].price)[0];
        if (up === undefined) await gain(p, 800);
        else { lands[up].level++; ui.log(`${p.name} 的${D.SQUARES[up].name}免費升級成${D.LEVELS[lands[up].level]}！`); ui.sfx('build'); }
      }
      if (card.skip) p.skip = card.skip;
      if (card.again) p.again = true;
      ui.refresh();
      if (p.out) return;

      /* 卡片造成的移動最多連鎖兩次，避免在機會命運之間鬼打牆 */
      if (depth >= 2) return;
      if (card.move) { await walk(p, card.move); await landOn(p, depth + 1); }
      if (card.goto !== undefined) {
        await walk(p, (card.goto - p.pos + D.SQUARES.length) % D.SQUARES.length);
        await landOn(p, depth + 1);
      }
    }

    /* ---------- 回合 ---------- */
    function finish(winner, reason) {
      state.over = true;
      state.winner = winner;
      state.reason = reason;
    }

    function checkWinner() {
      if (state.over) return;
      const left = alive();
      const me = players[0];
      const byWorth = (a, b) => worth(b) - worth(a);
      if (me.out && me.human) return finish([...left].sort(byWorth)[0], 'bust');
      if (left.length === 1) return finish(left[0], 'last');
      const rich = left.filter(p => worth(p) >= state.target && hasFlagship(p)).sort(byWorth)[0];
      if (rich) finish(rich, 'tycoon');
    }

    async function takeTurn(p) {
      if (p.skip > 0) {
        p.skip--;
        ui.log(`${p.name} 本回合暫停。`);
        await ui.say('dad', `${p.name} 這回合休息。好羨慕，我一個月沒休息了。`, { wait: p.human });
        return;
      }
      let extra = 0;
      do {
        p.again = false;
        await ui.waitRoll(p);
        const n = 1 + Math.floor(rng() * RULES.dieFaces);
        await ui.roll(n, p);
        await walk(p, n);
        await landOn(p);
        checkWinner();
      } while (p.again && !p.out && !state.over && ++extra < 3);
    }

    async function run(maxRounds = Infinity) {
      ui.refresh();
      while (!state.over && state.round <= maxRounds) {
        for (let t = 0; t < players.length && !state.over; t++) {
          const p = players[t];
          if (p.out) continue;
          state.turn = t;
          await ui.turnStart(p);
          await takeTurn(p);
          checkWinner();
          ui.refresh();
        }
        if (!state.over) state.round++;
      }
      if (state.over) await ui.end(state);
      return state;
    }

    return { state, run, worth, ownedBy, rentOf, buildCost, hasSet, hasFlagship };
  }

  const api = { createGame, RULES };
  if (typeof module !== 'undefined') module.exports = api;
  else root.AMO_ENGINE = api;
})(this);
