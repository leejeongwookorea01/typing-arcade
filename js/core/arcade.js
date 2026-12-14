// 아케이드 뼈대: 게임 등록, 메인 메뉴, 게임 설정 화면.
// 새 게임 추가 방법:
//   Arcade.register({
//     id: 'mygame', title: '내 게임', desc: '설명', icon: '🎯',
//     modes: [{ id: 'local', title: '한 PC', desc: '...' }, { id: 'net', title: '네트워크', desc: '...', needsServer: true }],
//     create: function (rootEl, options, api) { ...; return { destroy: function () {} }; }
//   });
//   options = { mode, lang }, api.exit() 로 메뉴 복귀
window.Arcade = (function () {
  var games = [];
  var current = null;
  var app = null;

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function getApp() {
    if (!app) app = document.getElementById('app');
    return app;
  }

  function clear() {
    if (current && current.destroy) {
      try { current.destroy(); } catch (e) { console.error(e); }
    }
    current = null;
    getApp().innerHTML = '';
  }

  function register(game) { games.push(game); }

  function getLang() { try { return localStorage.getItem('arcade.lang') || 'ko'; } catch (e) { return 'ko'; } }
  function setLang(l) { try { localStorage.setItem('arcade.lang', l); } catch (e) { /* 무시 */ } }

  function showMenu() {
    clear();
    var s = el('div', 'screen menu');
    s.appendChild(el('div', 'logo', '<span class="logo-key">타</span><span class="logo-key">자</span> 아케이드'));
    s.appendChild(el('div', 'subtitle', '타자 실력으로 붙는 2인 대결 게임'));
    var cards = el('div', 'cards');
    games.forEach(function (g) {
      var c = el('div', 'card');
      c.appendChild(el('div', 'card-icon', g.icon || '🎮'));
      c.appendChild(el('div', 'card-title', g.title));
      c.appendChild(el('div', 'card-desc', g.desc || ''));
      c.onclick = function () { Sound.ok(); showSetup(g); };
      cards.appendChild(c);
    });
    var soon = el('div', 'card soon');
    soon.appendChild(el('div', 'card-icon', '＋'));
    soon.appendChild(el('div', 'card-title', '다음 게임'));
    soon.appendChild(el('div', 'card-desc', '준비 중'));
    cards.appendChild(soon);
    s.appendChild(cards);

    if (Net.available()) {
      var quit = el('button', 'btn ghost quit-btn', '종료');
      quit.onclick = function () { bye(); setTimeout(function () { window.close(); }, 100); };
      s.appendChild(quit);
    }
    getApp().appendChild(s);
  }

  function showSetup(game) {
    clear();
    var s = el('div', 'screen setup');
    s.appendChild(el('div', 'setup-title', (game.icon || '') + ' ' + game.title));

    var chosenMode = game.modes[0].id;
    var lang = getLang();

    s.appendChild(el('div', 'setup-label', '대결 방식'));
    var modeRow = el('div', 'opt-row');
    var modeBtns = [];
    game.modes.forEach(function (m) {
      if (m.needsServer && !Net.available()) return;   // 웹사이트에서는 앱 전용 모드 숨김
      var b = el('div', 'opt big');
      b.appendChild(el('div', 'opt-title', m.title));
      b.appendChild(el('div', 'opt-desc', m.desc || ''));
      if (m.needsServer && !Net.available()) {
        b.classList.add('locked');
        b.appendChild(el('div', 'opt-lock', '타자아케이드.exe 로 실행해야 해요'));
      }
      b.onclick = function () {
        if (b.classList.contains('locked')) { Sound.wrong(); return; }
        chosenMode = m.id; refresh(); Sound.ok();
      };
      b._mode = m.id;
      modeBtns.push(b);
      modeRow.appendChild(b);
    });
    s.appendChild(modeRow);

    s.appendChild(el('div', 'setup-label', '단어'));
    var langRow = el('div', 'opt-row');
    var langBtns = [];
    [['ko', '한글'], ['en', 'English']].forEach(function (pair) {
      var b = el('div', 'opt', '<div class="opt-title">' + pair[1] + '</div>');
      b._lang = pair[0];
      b.onclick = function () { lang = pair[0]; setLang(lang); refresh(); Sound.ok(); };
      langBtns.push(b);
      langRow.appendChild(b);
    });
    s.appendChild(langRow);

    var btnRow = el('div', 'btn-row');
    var back = el('button', 'btn ghost', '← 뒤로');
    back.onclick = function () { showMenu(); };
    var start = el('button', 'btn primary', '시작!');
    start.onclick = function () { Sound.go(); startGame(game, { mode: chosenMode, lang: lang }); };
    btnRow.appendChild(back);
    btnRow.appendChild(start);
    s.appendChild(btnRow);

    function refresh() {
      modeBtns.forEach(function (b) { b.classList.toggle('selected', b._mode === chosenMode); });
      langBtns.forEach(function (b) { b.classList.toggle('selected', b._lang === lang); });
    }
    refresh();
    getApp().appendChild(s);
  }

  // 앱 창이 닫히면 exe 도 같이 꺼지도록 알림
  function bye() {
    if (!Net.available()) return;
    try { navigator.sendBeacon('/api/bye', ''); } catch (e) { /* 무시 */ }
  }
  window.addEventListener('pagehide', bye);

  function startGame(game, options) {
    clear();
    current = game.create(getApp(), options, { exit: showMenu, el: el });
  }

  return { register: register, showMenu: showMenu, el: el };
})();
