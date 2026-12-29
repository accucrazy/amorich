/* 街坊留言板（前端）。 */
(function () {
  const API_ONLINE = 'https://amorich-guestbook-807813520950.asia-east1.run.app';   // Cloud Run 上的留言板後端
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const API = local ? 'http://127.0.0.1:8799' : API_ONLINE;

  const $ = id => document.getElementById(id);
  const panel = $('board-panel'), list = $('board-list'), status = $('board-status'), form = $('board-form');
  let timer = null;

  const when = at => new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(at);
  const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };

  function item(m) {
    const li = document.createElement('li');
    const head = document.createElement('div');
    const name = document.createElement('b');
    const time = document.createElement('time');
    const text = document.createElement('p');
    name.textContent = m.name;     // 一律用 textContent，留言內容不會被當成網頁語法
    time.textContent = when(m.at);
    text.textContent = m.text;
    head.append(name, time);
    li.append(head, text);
    return li;
  }

  async function request(options) {
    if (!API) throw new Error('留言板還沒開張。');
    let res;
    try {
      res = await fetch(API + '/api/messages', { ...options, signal: AbortSignal.timeout(12000) });
    } catch {
      throw new Error('連不上留言板，請稍後再試。');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '留言板暫時壞掉了。');
    return data;
  }

  async function load() {
    try {
      const { messages } = await request();
      list.replaceChildren(...messages.map(item));
      if (!messages.length) say('還沒有人留言，搶頭香吧！');
      else if (!status.classList.contains('bad')) say('');
    } catch (err) {
      say(err.message, true);
    }
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    say('張貼中……');
    try {
      await request({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: $('board-name').value, text: $('board-text').value, website: $('board-website').value }),
      });
      $('board-text').value = '';
      await load();
      say('貼上去了！');
    } catch (err) {
      say(err.message, true);
    } finally {
      button.disabled = false;
    }
  });

  function open() {
    if (!panel.hidden) return;
    panel.hidden = false;
    say('讀取中……');
    load();
    timer = setInterval(load, 30000);
    $('board-text').focus({ preventScroll: true });
  }
  function close() {
    panel.hidden = true;
    clearInterval(timer);
  }

  $('board-close').onclick = close;
  $('btn-board').onclick = () => (panel.hidden ? open() : close());
  addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) close(); });

  window.AMO_BOARD = {
    open,
    isOpen: () => !panel.hidden,
    setName(name) { $('board-name').value = name; },
  };
})();
