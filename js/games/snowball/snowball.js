// ❄ 눈싸움: 단어를 치면 각도가 0→90도로 올라가고, 단어를 한 번 더 치면 발사.
(function () {
  'use strict';

  // ---------- 설정값 ----------
  var W = 2800;            // 월드 가로 길이(px)
  var G = 900;             // 중력
  var V0 = 1460;           // 눈덩이 발사 속도
  var PX_PER_M = 40;       // 거리 표시용 (40px = 1m)
  var VIEW_W = 1300;       // 화면에 보이는 월드 가로 크기
  var VIEW_H = 760;
  var ANGLE_SPEED = 33;    // 초당 각도 증가량 (0→90도 약 2.7초)
  var HP_MAX = 100;
  var DIRECT_DMG = 25;     // 직격 피해
  var SPLASH_R = 90;       // 근처에 떨어졌을 때 피해 반경
  var SPLASH_DMG = 15;
  var BALL_R = 8;          // 눈덩이 반지름 (그리는 크기와 같음)
  var KNOCK_PUSH = 30;     // 직격 맞으면 뒤로 밀려나는 거리
  // 넘어지는 동작 타이밍(초): 날아가며 넘어짐 → 한 번 튕김 → 누워서 어질어질 → 일어남
  var K_FALL = 0.45, K_BOUNCE = 0.65, K_UP = 1.45, K_END = 1.8;

  var TEAM = [
    { name: '빨강', main: '#f0524f', dark: '#b9332f', css: '#ff5a4f' },
    { name: '파랑', main: '#21b4ea', dark: '#137fb0', css: '#22b5ea' }
  ];

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- 지형 만들기 (시드가 같으면 두 PC에서 똑같은 맵) ----------
  function buildWorld(seed) {
    var r = rng(seed);
    var p1x = Math.round(430 + r() * 160);
    var p2x = Math.round(W - 430 - r() * 160);
    var p1y = 0;
    var p2y = Math.round((r() - 0.5) * 220);
    var pts = [[-800, p1y], [p1x + 140, p1y]];
    var x = p1x + 140;
    var endX = p2x - 140;
    while (true) {
      var seg = 150 + r() * 230;
      if (x + seg > endX - 100) break;
      x += seg;
      var k = r(), y;
      if (k < 0.45) y = 160 + r() * 280;          // 골짜기
      else if (k < 0.8) y = -(60 + r() * 200);    // 언덕
      else y = (r() - 0.5) * 80;
      pts.push([x, y]);
      if (r() < 0.6) {
        var f = 50 + r() * 150;
        if (x + f < endX - 100) { x += f; pts.push([x, y]); }
      }
    }
    pts.push([endX, p2y]);
    pts.push([W + 800, p2y]);

    // 장애물이 너무 높아서 막히지 않게: 상대를 맞히는 '낮은 각도' 궤적보다
    // 항상 아래에 있도록 언덕 높이를 깎음 (반대로 쏘는 쪽도 똑같이 확인)
    function lowArcHeight(sx, sy, tx, ty, x) {
      var D = Math.abs(tx - sx), dh = (sy - 60) - (ty - 50); // 손 높이 → 상대 몸통
      var v2 = V0 * V0, disc = v2 * v2 - G * (G * D * D - 2 * dh * v2);
      if (disc < 0) return 9999;
      var tanA = (v2 - Math.sqrt(disc)) / (G * D);
      var cos2 = 1 / (1 + tanA * tanA);
      var d = Math.abs(x - sx);
      return 60 + d * tanA - G * d * d / (2 * v2 * cos2); // 발 기준 궤적 높이
    }
    var CLEAR = 70; // 궤적과 지형 사이 최소 여유
    for (var pi = 2; pi < pts.length - 2; pi++) {
      var X = pts[pi][0];
      var lim1 = p1y - (lowArcHeight(p1x, p1y, p2x, p2y, X) - CLEAR);
      var lim2 = p2y - (lowArcHeight(p2x, p2y, p1x, p1y, X) - CLEAR);
      pts[pi][1] = Math.max(pts[pi][1], lim1, lim2);
    }

    var X0 = -800, STEP = 4;
    var N = Math.ceil((W + 1600) / STEP) + 1;
    var hs = new Array(N);
    var si = 0;
    for (var i = 0; i < N; i++) {
      var xx = X0 + i * STEP;
      while (si < pts.length - 2 && pts[si + 1][0] < xx) si++;
      var a = pts[si], b = pts[si + 1];
      var t = Math.max(0, Math.min(1, (xx - a[0]) / (b[0] - a[0])));
      hs[i] = a[1] + (b[1] - a[1]) * t;
    }
    function ground(px) {
      var fi = (px - X0) / STEP;
      var ii = Math.floor(fi);
      if (ii < 0) return hs[0];
      if (ii >= N - 1) return hs[N - 1];
      var tt = fi - ii;
      return hs[ii] * (1 - tt) + hs[ii + 1] * tt;
    }

    // 배경 장식
    var deco = { clouds: [], far: [], peaks: [], trees: [], blobs: [] };
    var i2;
    for (i2 = 0; i2 < 16; i2++) deco.clouds.push({ x: -900 + r() * (W * 0.15 + 1800), y: -560 + r() * 260, s: 0.6 + r() * 0.9 });
    for (var fx = -1000; fx < W * 0.3 + 1100; fx += 260 + r() * 260) deco.far.push({ x: fx, y: 140 + r() * 120, rad: 240 + r() * 260 });
    for (var px2 = -1000; px2 < W * 0.55 + 1100; px2 += 180 + r() * 320) {
      if (r() < 0.55) deco.peaks.push({ x: px2, top: -200 - r() * 380, w: 110 + r() * 140 });
      else deco.trees.push({ x: px2, h: 170 + r() * 190, w: 46 + r() * 30 });
    }
    for (i2 = 0; i2 < 26; i2++) deco.blobs.push({ x: -600 + r() * (W + 1200), y: 140 + r() * 520, w: 200 + r() * 360, h: 60 + r() * 50 });

    return { ground: ground, p1x: p1x, p2x: p2x, p1y: p1y, p2y: p2y, deco: deco };
  }

  // ---------- 그리기 도우미 ----------
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
  function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }

  // ---------- 게임 ----------
  function create(root, opts, api) {
    var el = api.el;
    var mode = opts.mode; // 'local' | 'net' | 'online'
    var isNet = mode === 'net' || mode === 'online';   // 컴퓨터 2대로 하는 모드
    var N = mode === 'online' ? Online : Net;          // 통신 방법: 인터넷 / 같은 네트워크
    var picker = new Words.Picker(opts.lang);

    // DOM
    var wrap = el('div', 'sb');
    var canvas = el('canvas', 'sb-canvas');
    var ctx = canvas.getContext('2d');
    wrap.appendChild(canvas);

    var top = el('div', 'sb-top');
    var hpEls = [0, 1].map(function (i) {
      var box = el('div', 'sb-hp ' + (i === 0 ? 'left' : 'right'));
      var badge = el('div', 'sb-badge');
      badge.style.background = TEAM[i].main;
      badge.innerHTML = '<div class="sb-face"></div>';
      var bar = el('div', 'sb-bar');
      var trail = el('div', 'sb-trail');
      var fill = el('div', 'sb-fill');
      fill.style.background = TEAM[i].main;
      bar.appendChild(trail); bar.appendChild(fill);
      var lbl = el('div', 'sb-lbl');
      box.appendChild(badge); box.appendChild(bar); box.appendChild(lbl);
      top.appendChild(box);
      return { fill: fill, trail: trail, lbl: lbl };
    });
    wrap.appendChild(top);

    var exitBtn = el('button', 'sb-exit', '✕');
    exitBtn.title = '메뉴로';
    exitBtn.onclick = function () { if (confirm('메뉴로 나갈까요?')) api.exit(); };
    wrap.appendChild(exitBtn);

    var banner = el('div', 'sb-banner');
    wrap.appendChild(banner);
    var countEl = el('div', 'sb-count');
    wrap.appendChild(countEl);

    var bottom = el('div', 'sb-bottom');
    var prompt = el('div', 'sb-prompt');
    bottom.appendChild(prompt);
    wrap.appendChild(bottom);
    var typing = new TypingBox(bottom, { onSubmit: onSubmit, onRender: onTypingRender });

    // 방어 문장 (인터넷 대전 전용): 공격 단어 위에 작게. 치면 방패를 들어요 (한 번에 하나만)
    var defOn = mode === 'online';
    var shieldPicker = defOn ? new Words.Picker(opts.lang, Words.shields) : null;
    var defText = '';
    var defEl = el('div', 'sb-def hidden');
    if (defOn) typing.el.insertBefore(defEl, typing.el.firstChild);
    var awaitDeath = 0;   // 상대가 쓰러진 걸 상대 화면에서 확인해 줄 때까지 잠깐 기다림

    var overlay = el('div', 'sb-overlay hidden');
    wrap.appendChild(overlay);
    root.appendChild(wrap);

    // 상태
    var world = null;
    var players = [];
    var projectiles = [];
    var particles = [];
    var texts = [];
    var state = 'idle';     // lobby | countdown | play | over
    var mySlot = 0;         // 네트워크 모드에서 내 번호
    var turn = 0;           // 한 PC 모드에서 현재 차례
    var ctrl = { phase: 'idle', angle: 0, dir: 1 };  // idle → aim → (발사)
    var cam = { x: 0, y: -170 };
    var focus = { proj: null, hold: 0, hx: 0, hy: 0 };
    var turnEndTimer = 0;
    var countdown = 0;
    var overTimer = 0;
    var lastT = 0;
    var raf = 0;
    var destroyed = false;
    var dpr = 1, cw = 0, ch = 0, S = 1;
    var shakeT = 0;

    function controlled() { return isNet ? mySlot : turn; }

    function setupMatch(seed) {
      world = buildWorld(seed);
      players = [
        { slot: 0, x: world.p1x, y: world.p1y, facing: 1, hp: HP_MAX, shown: HP_MAX, throwT: 0, hitT: 0, dead: false, knockT: -1, queued: null },
        { slot: 1, x: world.p2x, y: world.p2y, facing: -1, hp: HP_MAX, shown: HP_MAX, throwT: 0, hitT: 0, dead: false, knockT: -1, queued: null }
      ];
      players.forEach(function (p) { p.shield = false; p.shieldT = 0; p.shieldBreakT = 0; p.lastBreak = 0; p.confirmedHp = HP_MAX; });
      awaitDeath = 0;
      defText = defOn ? shieldPicker.next() : '';
      projectiles = []; particles = []; texts = [];
      ctrl.phase = 'idle'; ctrl.angle = 0; ctrl.dir = 1;
      focus.proj = null; focus.hold = 0;
      turnEndTimer = 0; overTimer = 0;
      var me = players[controlled()];
      cam.x = me.x + me.facing * 260; cam.y = me.y - 170;
      hideOverlay();
      updateHud();
      refreshDef();
    }

    // ---------- 방어 문장 ----------
    function prefixLen(v, t, composing) {
      var n = composing ? v.length - 1 : v.length, i = 0;
      while (i < n && i < t.length && v[i] === t[i]) i++;
      if (composing && i === n && t.length > n) i += 0.5;   // 조합 중인 마지막 글자
      return i;
    }
    function onTypingRender(v, composing) {
      if (!defOn || !defEl) return;
      var me = players[mySlot];
      if (state !== 'play' || !me || me.dead) { defEl.classList.add('hidden'); typing.setDim(false); return; }
      defEl.classList.remove('hidden');
      if (me.shield || !defText) {
        typing.setDim(false);
        defEl.innerHTML = '<span class="lbl held">🛡 방패 들고 있음 · 한 번 막으면 부서져요</span>';
        return;
      }
      var toDef = !!v && prefixLen(v, defText, composing) > prefixLen(v, typing.getWord(), composing);
      typing.setDim(toDef);
      var html = '<span class="lbl">🛡 방어</span>';
      for (var i = 0; i < defText.length; i++) {
        var c = defText[i] === ' ' ? '&nbsp;' : defText[i].replace(/&/g, '&amp;').replace(/</g, '&lt;');
        var cls = '';
        if (toDef && i < v.length) cls = (composing && i === v.length - 1) ? 'cur' : (v[i] === defText[i] ? 'ok' : 'bad');
        html += '<span class="' + cls + '">' + c + '</span>';
      }
      defEl.innerHTML = html;
    }
    function refreshDef() { if (defOn) onTypingRender(typing.input.value || '', false); }

    function raiseShield() {
      var me = players[mySlot];
      if (!me || me.dead || me.shield) return;   // 방패는 하나만
      me.shield = true; me.shieldT = 0;
      defText = '';
      Sound.shield();
      texts.push({ x: me.x, y: me.y - 135, text: '방패!', life: 1, color: '#bfe9ff', small: true });
      N.send({ type: 'shield' });
      refreshDef(); updateHud();
    }

    function breakShield(p) {
      p.shield = false;
      p.shieldBreakT = 0.5;
      p.lastBreak = Date.now();
      var bx = p.x + p.facing * 22, by = p.y - 50;
      for (var i = 0; i < 16; i++) particles.push({
        x: bx, y: by, vx: (Math.random() - 0.3) * 380 * p.facing, vy: -160 - Math.random() * 320,
        r: 2.5 + Math.random() * 4, life: 0.5 + Math.random() * 0.4, c: i % 3 ? '#cdefff' : TEAM[p.slot].main
      });
      texts.push({ x: p.x, y: p.y - 120, text: '막았다!', life: 1.2, color: '#8fe0ff' });
      Sound.block();
      shakeT = 0.15;
      if (p.slot === mySlot && defOn) defText = shieldPicker.next();
      refreshDef(); updateHud();
    }

    function endGame() {
      if (state !== 'play') return;
      state = 'over'; overTimer = 1.4; typing.setEnabled(false); typing.setWord(''); updatePrompt();
      refreshDef();
    }

    // 맞은 쪽(나)이 결과를 알려 줌 → 상대 화면의 내 체력·방패를 맞춤
    function sendState(blocked) {
      var me = players[mySlot];
      if (!isNet || !me) return;
      N.send({ type: 'state', hp: me.hp, shield: !!me.shield, blocked: !!blocked, x: Math.round(me.x) });
    }
    function takeHit(h) {
      var res = applyDamage(mySlot, h.dmg, h.direct);
      sendState(res === 'blocked');
    }

    // ---------- 입력 ----------
    function onSubmit(text) {
      if (state !== 'play') return;
      if (defOn && defText && text === defText) { typing.clear(); raiseShield(); return; }
      if (ctrl.phase === 'wait') return;
      if (text !== typing.getWord()) {
        Sound.wrong(); typing.shake(); typing.clear();
        return;
      }
      typing.clear();
      if (ctrl.phase === 'idle') {
        ctrl.phase = 'aim'; ctrl.angle = 0; ctrl.dir = 1;
        Sound.aim();
        typing.setWord(picker.next());
      } else if (ctrl.phase === 'aim') {
        var angle = Math.round(ctrl.angle * 10) / 10;
        fire(controlled(), angle, true);
        if (mode === 'local') {
          ctrl.phase = 'wait';
          typing.setEnabled(false);
          typing.setWord('');
        } else {
          ctrl.phase = 'idle';      // 쿨타임 없음: 바로 다음 단어
          typing.setWord(picker.next());
        }
      }
      updatePrompt();
    }

    function fire(slot, angleDeg, local) {
      var p = players[slot];
      if (!p || p.dead) return;
      if (p.knockT >= 0) { p.queued = { angle: angleDeg, local: local }; return; } // 일어나면 바로 던짐
      var a = angleDeg * Math.PI / 180;
      var proj = {
        owner: slot,
        x: p.x + p.facing * 14, y: p.y - 60,
        vx: Math.cos(a) * V0 * p.facing, vy: -Math.sin(a) * V0,
        alive: true, age: 0, trail: [],
        auth: mode === 'local' || slot === mySlot   // 맞았는지 판정하는 쪽
      };
      projectiles.push(proj);
      p.throwT = 0.32;
      Sound.fire();
      if (mode === 'local' || slot === mySlot) focus.proj = proj;
      if (isNet && local) {
        proj.tid = ++throwSeq;   // 눈덩이 번호: 명중 메시지가 어느 눈덩이 것인지
        N.send({ type: 'throw', angle: angleDeg, id: proj.tid });
      }
    }

    function land(proj, target) {
      proj.alive = false;
      for (var i = 0; i < 14; i++) {
        particles.push({
          x: proj.x, y: proj.y - 4,
          vx: (Math.random() - 0.5) * 420, vy: -120 - Math.random() * 380,
          r: 3 + Math.random() * 4, life: 0.5 + Math.random() * 0.4
        });
      }
      Sound.land();
      if (proj.auth && (state === 'play' || state === 'over')) {
        players.forEach(function (q) {
          if (q.slot === proj.owner || q.dead) return;
          var dmg = 0;
          if (target === q) dmg = DIRECT_DMG;
          else {
            var d = distToBody(q, proj.x, proj.y);
            if (d < SPLASH_R) dmg = Math.max(1, Math.round(SPLASH_DMG * (1 - d / SPLASH_R)));
          }
          if (dmg > 0) {
            applyDamage(q.slot, dmg, target === q);
            if (isNet) N.send({ type: 'hit', target: q.slot, dmg: dmg, direct: target === q, id: proj.tid });
          }
        });
      }
      resolved(proj);
    }

    function resolved(proj) {
      if (focus.proj === proj) {
        focus.proj = null; focus.hold = 0.9; focus.hx = proj.x; focus.hy = proj.y;
      }
      if (mode === 'local' && state === 'play' && ctrl.phase === 'wait') turnEndTimer = 1.3;
    }

    function applyDamage(slot, dmg, direct) {
      var p = players[slot];
      if (!p || p.dead) return;
      if (p.shield) { breakShield(p); return 'blocked'; }   // 방패가 대신 맞고 부서짐
      p.hp = Math.max(0, p.hp - dmg);
      p.hitT = 0.45;
      if (direct || p.hp <= 0) knockDown(p);
      texts.push({ x: p.x, y: p.y - 100, text: '-' + dmg + (direct ? '!' : ''), life: 1.1, color: direct ? '#ffdf3d' : '#fff' });
      Sound.hit();
      if (direct) shakeT = 0.25;
      if (p.hp <= 0) {
        p.dead = true;
        // 상대가 쓰러진 건 상대 화면의 확인(state)을 잠깐 기다림 (그 사이 방패를 들었을 수도 있어서)
        if (isNet && slot !== mySlot) awaitDeath = Date.now();
        else endGame();
      }
      updateHud();
      return 'hit';
    }

    // ---------- 넘어지기 ----------
    var OUCH = ['으악!', '아야!', '앗 차가워!', '꽈당!', '으앙!', '우왁!'];
    function knockDown(p) {
      if (p.knockT >= 0 && p.knockT < K_FALL) return;
      var push = -p.facing;            // 상대 반대쪽으로 밀려남
      p.knockFrom = p.x;
      p.x += push * KNOCK_PUSH;        // 넘어진 자리에서 일어남 (위치가 실제로 바뀜)
      p.y = world.ground(p.x);
      p.knockT = 0;
      p.bumped = false;
      texts.push({ x: p.x, y: p.y - 140, text: OUCH[Math.floor(Math.random() * OUCH.length)], life: 1.2, color: '#ffffff', small: true });
    }
    function ease(u) { return 1 - (1 - u) * (1 - u); }
    // 지금 자세: rf(0=서있음, 1=누움), lift(공중 높이), x(그릴 위치)
    function pose(p) {
      var t = p.knockT, rf = 0, lift = 0, x = p.x;
      if (t >= 0) {
        if (t < K_FALL) {
          var u = t / K_FALL;
          rf = ease(u); lift = 75 * 4 * u * (1 - u);
          x = p.knockFrom + (p.x - p.knockFrom) * ease(u);
        } else if (t < K_BOUNCE) {
          var u2 = (t - K_FALL) / (K_BOUNCE - K_FALL);
          rf = 1; lift = 16 * 4 * u2 * (1 - u2);
        } else if (t < K_UP || p.dead) {
          rf = 1;
        } else if (t < K_END) {
          var u3 = (t - K_UP) / (K_END - K_UP);
          rf = 1 - u3 * u3 * (3 - 2 * u3); lift = 28 * 4 * u3 * (1 - u3);
        }
      }
      return { rf: rf, lift: lift, x: x };
    }
    // 그림과 맞춘 히트박스: 서 있으면 세로 캡슐(발~모자 끝), 누우면 가로 캡슐
    function bodySeg(p) {
      var ps = pose(p), x = ps.x, y = p.y - ps.lift;
      if (ps.rf > 0.5) return { ax: x - p.facing * 8, ay: y - 22, bx: x - p.facing * 96, by: y - 22, r: 21 };
      return { ax: x, ay: y - 20, bx: x, by: y - 84, r: 22 };
    }
    function distToBody(p, px, py) {
      var s = bodySeg(p);
      var dx = s.bx - s.ax, dy = s.by - s.ay;
      var t = ((px - s.ax) * dx + (py - s.ay) * dy) / (dx * dx + dy * dy);
      t = Math.max(0, Math.min(1, t));
      return Math.max(0, Math.hypot(px - (s.ax + dx * t), py - (s.ay + dy * t)) - s.r);
    }

    // ---------- 차례 / 결과 ----------
    function startTurn() {
      ctrl.phase = 'idle'; ctrl.angle = 0; ctrl.dir = 1;
      typing.setEnabled(true);
      typing.setWord(picker.next());
      typing.setColor(TEAM[turn].css);
      showBanner(TEAM[turn].name + ' 차례!', TEAM[turn].css);
      Sound.turn();
      updatePrompt();
      updateHud();
    }

    function showBanner(text, color) {
      banner.textContent = text;
      banner.style.background = color;
      banner.classList.remove('show');
      void banner.offsetWidth;
      banner.classList.add('show');
    }

    function showResult() {
      var alive = players.filter(function (p) { return !p.dead; });
      var title, color, sub = '';
      if (alive.length === 0) { title = '무승부!'; color = '#8a97b8'; }
      else {
        var w = alive[0].slot;
        color = TEAM[w].css;
        if (isNet) { title = w === mySlot ? '승리!' : '패배...'; sub = TEAM[w].name + ' 승리'; }
        else title = TEAM[w].name + ' 승리!';
        if (isNet && w !== mySlot) Sound.lose(); else Sound.win();
      }
      var box = el('div', 'sb-panel');
      box.appendChild(el('div', 'sb-result', title)).style.color = color;
      if (sub) box.appendChild(el('div', 'sb-sub', sub));
      var row = el('div', 'btn-row');
      var again = el('button', 'btn primary', '다시 하기');
      again.onclick = function () {
        if (isNet) { N.send({}, 'restart'); again.disabled = true; again.textContent = '기다리는 중...'; }
        else startLocal();
      };
      var menu = el('button', 'btn ghost', '메뉴로');
      menu.onclick = function () { api.exit(); };
      row.appendChild(again); row.appendChild(menu);
      box.appendChild(row);
      showOverlay(box);
    }

    function showOverlay(content) {
      overlay.innerHTML = '';
      overlay.appendChild(content);
      overlay.classList.remove('hidden');
    }
    function hideOverlay() { overlay.classList.add('hidden'); overlay.innerHTML = ''; }

    function updatePrompt() {
      var t = '';
      if (state === 'play') {
        if (ctrl.phase === 'idle') t = '단어를 치고 <b>Enter</b> → 조준 시작';
        else if (ctrl.phase === 'aim') t = '각도가 올라가는 중! 다음 단어를 치고 <b>Enter</b> → <b>발사</b>';
        else if (ctrl.phase === 'wait') t = '눈덩이가 날아가는 중...';
        if (mode === 'local') t = '<span style="color:' + TEAM[turn].css + '">' + TEAM[turn].name + '</span> · ' + t;
      } else if (state === 'countdown') t = '준비!';
      prompt.innerHTML = t;
      refreshDef();
    }

    function updateHud() {
      players.forEach(function (p, i) {
        hpEls[i].fill.style.width = (p.hp / HP_MAX * 100) + '%';
        hpEls[i].trail.style.width = (p.hp / HP_MAX * 100) + '%';
        var name = TEAM[i].name;
        if (isNet) name = (i === mySlot ? '나' : '상대') + ' (' + TEAM[i].name + ')';
        hpEls[i].lbl.textContent = name + ' ' + p.hp + (p.shield ? ' 🛡' : '');
      });
    }

    // ---------- 모드별 시작 ----------
    function startLocal() {
      setupMatch((Math.random() * 1e9) | 0);
      turn = 0;
      state = 'play';
      startTurn();
    }

    // ---------- 네트워크전 대기실: 새 게임 / 참가 ----------
    var netRole = null;   // 'host' | 'join'
    // 가짜 명중 막기: 상대가 실제로 던진 눈덩이 하나당 명중은 한 번만 인정
    // (예전엔 내 화면에서도 같은 곳에 떨어졌는지 봤는데, 컴퓨터마다 속도·지연이 달라 진짜 명중까지 버려지는 문제가 있었음)
    var throwSeq = 0;         // 내가 던진 눈덩이 번호
    var enemyThrows = [];     // 상대가 던진 눈덩이 { id, t, used }
    var pendingHits = [];     // 던지기 메시지보다 먼저 도착한 명중 (잠깐 기다림)

    function num(v, lo, hi) {
      var n = Number(v);
      if (!isFinite(n)) return null;
      return Math.max(lo, Math.min(hi, n));
    }

    function verifyHit(h) {
      var now = Date.now();
      for (var i = 0; i < enemyThrows.length; i++) {
        var T = enemyThrows[i];
        if (T.id === h.id && !T.used && now - T.t < 15000) { T.used = true; return true; }
      }
      return false;
    }

    function checkPendingHits() {
      if (!pendingHits.length) return;
      var now = Date.now();
      pendingHits = pendingHits.filter(function (h) {
        if (verifyHit(h)) { takeHit(h); return false; }
        return now - h.t < 3000;   // 3초 안에 그 눈덩이를 던진 기록이 없으면 버림 (가짜)
      });
    }
    var hostInfo = null;

    function startNet() {
      setupMatch((Math.random() * 1e9) | 0); // 대기 중 배경용
      state = 'lobby';
      typing.setEnabled(false);
      typing.setWord('');
      showChoice('');
    }

    function panel(title) {
      var box = el('div', 'sb-panel');
      if (title) box.appendChild(el('div', 'sb-ptitle', title));
      return box;
    }
    function button(cls, text, fn) {
      var b = el('button', 'btn ' + cls, text);
      b.onclick = fn;
      return b;
    }

    function showChoice(msg) {
      N.close();
      if (netRole) N.unhost();   // 내가 연 방(또는 중계)을 닫음
      netRole = null;
      state = 'lobby';
      typing.setEnabled(false);
      var box = panel(mode === 'online' ? '인터넷 대전' : '네트워크전');
      if (msg) box.appendChild(el('div', 'sb-msg', msg));
      var row = el('div', 'sb-choice');
      var a = el('div', 'sb-choice-btn host', '<div class="t">새 게임</div><div class="d">방을 만들고<br>비밀번호를 받아요</div>');
      a.onclick = function () { Sound.ok(); doHost(); };
      var b = el('div', 'sb-choice-btn join', '<div class="t">참가</div><div class="d">친구에게 받은<br>비밀번호로 들어가요</div>');
      b.onclick = function () { Sound.ok(); showJoin(''); };
      row.appendChild(a); row.appendChild(b);
      box.appendChild(row);
      var r2 = el('div', 'btn-row');
      r2.appendChild(button('ghost', '메뉴로', function () { api.exit(); }));
      box.appendChild(r2);
      showOverlay(box);
    }

    function doHost() {
      var box = panel('새 게임');
      box.appendChild(el('div', 'sb-msg', '방을 여는 중...'));
      showOverlay(box);
      N.host(function (info) {
        if (destroyed) return;
        if (!info || !info.pin) { showChoice(mode === 'online' ? '방을 만들지 못했어요. 인터넷 연결을 확인해 주세요.' : '방을 만들지 못했어요. 앱을 다시 실행해 주세요.'); return; }
        netRole = 'host';
        hostInfo = info;
        showHostPanel('');
        N.connect(onNetMessage, function () { showChoice('연결이 끊겼어요.'); });
      });
    }

    function showHostPanel(msg) {
      var info = hostInfo;
      var box = panel('새 게임');
      if (msg) box.appendChild(el('div', 'sb-msg', msg));
      box.appendChild(el('div', 'sb-sub', '비밀번호'));
      var pinEl = el('div', 'sb-pin');
      info.pin.split('').forEach(function (d) { pinEl.appendChild(el('span', '', d)); });
      box.appendChild(pinEl);
      box.appendChild(el('div', 'sb-msg', '상대 컴퓨터에서 <b>' + (mode === 'online' ? '인터넷 대전' : '네트워크전') + ' → 참가</b>를 누르고<br>이 번호를 입력하면 바로 시작해요'));
      box.appendChild(el('div', 'sb-wait', '<span class="dot"></span> 상대를 기다리는 중'));
      if (info.ips && info.ips.length) {
        box.appendChild(el('div', 'sb-small', '번호로 못 찾을 때 직접 연결 주소: ' +
          info.ips.map(function (ip) { return ip + ':' + info.port; }).join(', ')));
      }
      var row = el('div', 'btn-row');
      row.appendChild(button('ghost', '취소', function () { showChoice(''); }));
      box.appendChild(row);
      showOverlay(box);
    }

    function showJoin(msg, showAddr) {
      var box = panel('참가');
      if (msg) box.appendChild(el('div', 'sb-msg err', msg));
      box.appendChild(el('div', 'sb-sub', '비밀번호 4자리'));
      var pinIn = el('input', 'sb-pin-input');
      pinIn.maxLength = 4; pinIn.inputMode = 'numeric'; pinIn.placeholder = '0000'; pinIn.autocomplete = 'off';
      pinIn.addEventListener('input', function () { pinIn.value = pinIn.value.replace(/\D/g, '').slice(0, 4); });
      box.appendChild(pinIn);
      var addrWrap = el('div', 'sb-addr-wrap' + (showAddr ? '' : ' hidden'));
      addrWrap.appendChild(el('div', 'sb-small', '방장 화면에 나온 직접 연결 주소 (예: 192.168.0.5:7777)'));
      var addrIn = el('input', 'sb-addr-input');
      addrIn.placeholder = '주소:포트'; addrIn.autocomplete = 'off';
      addrWrap.appendChild(addrIn);
      box.appendChild(addrWrap);
      var toggle = el('div', 'sb-link', showAddr || mode === 'online' ? '' : '번호로 안 찾아지면? 주소로 직접 연결');
      toggle.onclick = function () { addrWrap.classList.remove('hidden'); toggle.textContent = ''; addrIn.focus(); };
      box.appendChild(toggle);
      var row = el('div', 'btn-row');
      row.appendChild(button('ghost', '뒤로', function () { showChoice(''); }));
      var go = button('blue', '접속', submit);
      row.appendChild(go);
      box.appendChild(row);
      function submit() {
        var p = pinIn.value;
        if (p.length !== 4) { Sound.wrong(); pinIn.focus(); return; }
        var addr = addrIn.value.trim();
        go.disabled = true; go.textContent = '찾는 중...';
        var done = function (ok, how) {
          if (destroyed) return;
          if (!ok && mode === 'online') {
            Sound.wrong();
            showJoin(how === 'p2p' ? '방은 찾았지만 연결하지 못했어요. 학교 네트워크가 막고 있을 수 있어요.'
              : how === 'server' ? '연결 서버에 접속하지 못했어요. 인터넷 연결을 확인해 주세요.'
              : '그 번호의 방을 찾지 못했어요. 번호를 확인해 주세요.');
            return;
          }
          if (!ok) {
            Sound.wrong();
            showJoin(addr ? '그 주소로 연결할 수 없어요.'
              : '그 번호의 방을 찾지 못했어요. 번호와 와이파이를 확인해 주세요.<br>' +
                '<small>번호가 맞다면, 두 컴퓨터 모두 방화벽이 막고 있을 수 있어요. 한 대에서라도 방화벽 허용이 필요해요.</small>', !!addr);
            return;
          }
          netRole = 'join';
          var w = panel('참가');
          w.appendChild(el('div', 'sb-wait', '<span class="dot"></span> 방에 들어가는 중'));
          if (how === 'local') w.appendChild(el('div', 'sb-small', '방장 컴퓨터가 접속을 막고 있어서, 이 컴퓨터를 거쳐 연결하는 중이에요'));
          showOverlay(w);
          N.connect(onNetMessage, function () { showChoice('방장과 연결이 끊겼어요.'); });
          if (how === 'local') {
            setTimeout(function () {
              if (!destroyed && state === 'lobby' && netRole === 'join')
                showChoice('방장과 연결하지 못했어요. 두 컴퓨터 중 한 대에서 방화벽 허용이 필요해요.');
            }, 12000);
          }
        };
        if (addr) N.direct(addr, p, done); else N.find(p, done);
      }
      pinIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      addrIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
      showOverlay(box);
      setTimeout(function () { pinIn.focus(); }, 30);
    }

    function onNetMessage(m) {
      if (destroyed) return;
      if (m.type === 'welcome') { mySlot = m.slot === 1 ? 1 : 0; updateHud(); }
      else if (m.type === 'waiting') { state = 'lobby'; if (netRole === 'host') showHostPanel(''); }
      else if (m.type === 'full') { showChoice('이미 두 명이 게임 중인 방이에요.'); }
      else if (m.type === 'badpin') { showChoice('비밀번호가 맞지 않거나 방이 닫혔어요.'); }
      else if (m.type === 'start') {
        var seed = num(m.seed, 1, 2147483647);
        if (seed === null) return;
        hideOverlay();
        enemyThrows = []; pendingHits = [];
        setupMatch(Math.floor(seed));
        state = 'countdown'; countdown = 3;
        typing.setEnabled(false);
        typing.setWord('');
        typing.setColor(TEAM[mySlot].css);
        showBanner('나는 ' + TEAM[mySlot].name + '!', TEAM[mySlot].css);
        updatePrompt();
      }
      else if (m.type === 'throw') {
        var ang = num(m.angle, 0, 90);
        if (state === 'play' && ang !== null) {
          if (typeof m.id === 'number') {
            enemyThrows.push({ id: m.id, t: Date.now(), used: false });
            if (enemyThrows.length > 40) enemyThrows.shift();
          }
          fire(1 - mySlot, ang, false);
        }
      }
      else if (m.type === 'hit') {
        // 상대는 나(mySlot)에 대한 명중만 보낼 수 있고, 피해량은 규칙 안의 값만 인정
        if (!world || (state !== 'play' && state !== 'over') || m.target !== mySlot) return;
        var direct = m.direct === true;
        var dmg = num(m.dmg, 0, direct ? DIRECT_DMG : SPLASH_DMG);
        if (!dmg) return;
        dmg = Math.round(dmg);
        var h = { dmg: dmg, direct: direct, t: Date.now(), id: m.id };
        if (verifyHit(h)) takeHit(h);
        else pendingHits.push(h);
      }
      else if (m.type === 'shield') {
        var es = players[1 - mySlot];
        if (state === 'play' && es && !es.dead && !es.shield && Date.now() - es.lastBreak > 800) {
          es.shield = true; es.shieldT = 0; Sound.shield(); updateHud();
        }
      }
      else if (m.type === 'state') {
        var e = players[1 - mySlot];
        if (!world || !e || (state !== 'play' && state !== 'over')) return;
        var hpv = num(m.hp, 0, HP_MAX);
        if (hpv === null) return;
        hpv = Math.round(Math.min(hpv, e.confirmedHp));   // 체력 늘리기 조작 방지
        e.confirmedHp = hpv;
        if (hpv > e.hp) {
          // 내 화면에선 맞았는데 상대는 그 순간 방패로 막았음 → 되돌림
          e.hp = hpv;
          if (e.dead && hpv > 0) { e.dead = false; awaitDeath = 0; }
          if (m.blocked) texts.push({ x: e.x, y: e.y - 120, text: '막았다!', life: 1.2, color: '#8fe0ff' });
        } else e.hp = hpv;
        var wasShield = e.shield;
        e.shield = m.shield === true;
        if (wasShield && !e.shield && m.blocked && e.shieldBreakT <= 0) breakShield(e);
        var xv = num(m.x, 0, W);
        if (xv !== null && Math.abs(xv - e.x) > 2 && Math.abs(xv - e.x) < 200) { e.x = xv; e.y = world.ground(xv); }
        if (hpv <= 0) {
          if (!e.dead) { e.dead = true; knockDown(e); }
          awaitDeath = 0; endGame();
        }
        updateHud();
      }
      else if (m.type === 'left') {
        state = 'lobby';
        typing.setEnabled(false);
        typing.setWord('');
        if (netRole === 'host') showHostPanel('상대가 나갔어요. 같은 번호로 다시 기다려요.');
        else showChoice('방장이 나갔어요.');
      }
    }

    // ---------- 갱신 ----------
    function update(dt) {
      if (!world) return;

      if (state === 'countdown') {
        var before = Math.ceil(countdown);
        countdown -= dt;
        var after = Math.ceil(countdown);
        if (after !== before && after > 0) Sound.count();
        countEl.textContent = countdown > 0.2 ? String(Math.max(1, after)) : '';
        countEl.classList.toggle('show', countdown > 0.2);
        if (countdown <= 0) {
          countEl.classList.remove('show');
          state = 'play';
          ctrl.phase = 'idle';
          typing.setEnabled(true);
          typing.setWord(picker.next());
          Sound.go();
          showBanner('시작!', TEAM[mySlot].css);
          updatePrompt();
        }
      }

      if (isNet) checkPendingHits();
      if (awaitDeath && Date.now() - awaitDeath > 2500) { awaitDeath = 0; endGame(); }   // 확인이 안 와도 끝냄

      if (state === 'play' && ctrl.phase === 'aim') {
        ctrl.angle += ctrl.dir * ANGLE_SPEED * dt;
        if (ctrl.angle >= 90) { ctrl.angle = 90; ctrl.dir = -1; }
        if (ctrl.angle <= 0) { ctrl.angle = 0; ctrl.dir = 1; }
      }

      // 눈덩이
      var SUB = 4, h = dt / SUB;
      projectiles.forEach(function (pr) {
        for (var s = 0; s < SUB && pr.alive; s++) {
          pr.vy += G * h;
          pr.x += pr.vx * h;
          pr.y += pr.vy * h;
          pr.age += h;
          for (var i = 0; i < players.length; i++) {
            var q = players[i];
            if (q.slot === pr.owner || q.dead) continue;
            if (distToBody(q, pr.x, pr.y) < BALL_R) { land(pr, q); break; }
          }
          if (!pr.alive) break;
          var gy = world.ground(pr.x);
          if (pr.y >= gy) { pr.y = gy; land(pr, null); break; }
          if (pr.x < -900 || pr.x > W + 900 || pr.y > 1600) { pr.alive = false; resolved(pr); }
        }
        pr.trail.push({ x: pr.x, y: pr.y });
        if (pr.trail.length > 14) pr.trail.shift();
      });
      projectiles = projectiles.filter(function (p) { return p.alive; });

      particles.forEach(function (p) { p.vy += 1200 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; });
      particles = particles.filter(function (p) { return p.life > 0; });
      texts.forEach(function (t) { t.y -= 60 * dt; t.life -= dt; });
      texts = texts.filter(function (t) { return t.life > 0; });

      players.forEach(function (p) {
        p.throwT = Math.max(0, p.throwT - dt);
        p.shieldT += dt;
        if (p.shieldBreakT > 0) p.shieldBreakT = Math.max(0, p.shieldBreakT - dt);
        p.hitT = Math.max(0, p.hitT - dt);
        if (p.knockT >= 0) {
          p.knockT += dt;
          if (!p.bumped && p.knockT >= K_FALL) {       // 바닥에 쿵
            p.bumped = true;
            for (var i = 0; i < 10; i++) particles.push({
              x: p.x - p.facing * (20 + Math.random() * 70), y: p.y - 4,
              vx: (Math.random() - 0.5) * 260, vy: -80 - Math.random() * 200,
              r: 3 + Math.random() * 3, life: 0.4 + Math.random() * 0.3
            });
            Sound.land();
          }
          if (p.dead) p.knockT = Math.min(p.knockT, K_UP - 0.01);
          else if (p.knockT >= K_END) {
            p.knockT = -1;
            if (p.queued && state === 'play') { var qd = p.queued; p.queued = null; fire(p.slot, qd.angle, qd.local); }
            p.queued = null;
          }
        }
      });
      shakeT = Math.max(0, shakeT - dt);

      if (turnEndTimer > 0) {
        turnEndTimer -= dt;
        if (turnEndTimer <= 0 && state === 'play') { turn = 1 - turn; startTurn(); }
      }
      if (state === 'over' && overTimer > 0) {
        overTimer -= dt;
        if (overTimer <= 0) showResult();
      }

      // 카메라
      var tx, ty, k;
      var me = players[controlled()];
      if (focus.proj && focus.proj.alive) {
        var pr = focus.proj;
        tx = pr.x;
        ty = Math.min(world.ground(pr.x) - 170, pr.y + VIEW_H * 0.3);
        ty = Math.max(ty, pr.y - VIEW_H * 0.1);
        k = 7;
      } else if (focus.hold > 0) {
        focus.hold -= dt;
        tx = focus.hx; ty = focus.hy - 150; k = 4;
      } else {
        tx = me.x + me.facing * 260; ty = me.y - 170; k = 3;
      }
      var f = Math.min(1, dt * k);
      cam.x += (tx - cam.x) * f;
      cam.y += (ty - cam.y) * f;
      cam.x = Math.max(-300, Math.min(W + 300, cam.x));
    }

    // ---------- 그리기 ----------
    function resize() {
      dpr = window.devicePixelRatio || 1;
      cw = Math.floor(wrap.clientWidth * dpr);
      ch = Math.floor(wrap.clientHeight * dpr);
      canvas.width = cw; canvas.height = ch;
      S = Math.min(cw / VIEW_W, ch / VIEW_H);
    }

    function draw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var grad = ctx.createLinearGradient(0, 0, 0, ch);
      grad.addColorStop(0, '#45bdf3');
      grad.addColorStop(1, '#7bd4f8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, cw, ch);
      if (!world) return;

      var ox = 0, oy = 0;
      if (shakeT > 0) { ox = (Math.random() - 0.5) * 14 * dpr; oy = (Math.random() - 0.5) * 14 * dpr; }
      var cx = cw / 2 + ox, cy = ch * 0.45 + oy;
      function sx(x, f) { return (x - cam.x * (f == null ? 1 : f)) * S + cx; }
      function sy(y, f) { return (y - cam.y * (f == null ? 1 : f)) * S + cy; }

      var d = world.deco;
      // 구름
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      d.clouds.forEach(function (c) {
        var x = sx(c.x, 0.12), y = sy(c.y, 0.12), s = S * c.s;
        if (x < -300 * s || x > cw + 300 * s) return;
        ctx.beginPath();
        ctx.arc(x, y, 40 * s, Math.PI, 0);
        ctx.arc(x + 55 * s, y - 10 * s, 50 * s, Math.PI, 0);
        ctx.arc(x + 110 * s, y, 35 * s, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(x - 40 * s, y - 1, 185 * s, 14 * s);
      });
      // 먼 산 (둥근 언덕)
      ctx.fillStyle = '#8ed6f8';
      d.far.forEach(function (m) {
        var x = sx(m.x, 0.3), y = sy(m.y, 0.3), r = m.rad * S;
        if (x + r < 0 || x - r > cw) return;
        circle(ctx, x, y, r); ctx.fill();
        ctx.fillRect(x - r, y, r * 2, ch);
      });
      // 중간 봉우리, 나무
      ctx.fillStyle = '#3a9fe8';
      var base = 260;
      d.peaks.forEach(function (p) {
        var x = sx(p.x, 0.55), yb = sy(base, 0.55), yt = sy(p.top, 0.55), w = p.w * S;
        if (x + w < 0 || x - w > cw) return;
        var tipW = w * 0.22;
        ctx.beginPath();
        ctx.moveTo(x - w, yb);
        ctx.lineTo(x - tipW, yt + tipW * 0.8);
        ctx.quadraticCurveTo(x, yt - tipW * 0.6, x + tipW, yt + tipW * 0.8);
        ctx.lineTo(x + w, yb);
        ctx.closePath();
        ctx.fill();
      });
      d.trees.forEach(function (t) {
        var x = sx(t.x, 0.55), yb = sy(base, 0.55), w = t.w * S, hgt = t.h * S;
        if (x + w < 0 || x - w > cw) return;
        ctx.fillRect(x - 5 * S, yb - hgt * 0.35, 10 * S, hgt * 0.35);
        ctx.beginPath();
        ctx.moveTo(x - w, yb - hgt * 0.25);
        ctx.lineTo(x - w * 0.15, yb - hgt + w * 0.2);
        ctx.quadraticCurveTo(x, yb - hgt - w * 0.15, x + w * 0.15, yb - hgt + w * 0.2);
        ctx.lineTo(x + w, yb - hgt * 0.25);
        ctx.closePath();
        ctx.fill();
      });
      ctx.fillRect(0, sy(base, 0.55), cw, ch);

      // 지형
      var left = cam.x - (cx / S) - 40, right = cam.x + ((cw - cx) / S) + 40;
      ctx.beginPath();
      ctx.moveTo(sx(left), ch + 10);
      for (var x = left; x <= right; x += 8) ctx.lineTo(sx(x), sy(world.ground(x)));
      ctx.lineTo(sx(right), sy(world.ground(right)));
      ctx.lineTo(sx(right), ch + 10);
      ctx.closePath();
      ctx.fillStyle = '#3e66b8';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = '#30529f';
      d.blobs.forEach(function (b) {
        var bx = sx(b.x), by = sy(world.ground(b.x) + b.y);
        if (bx + b.w * S < 0 || bx > cw) return;
        rr(ctx, bx, by, b.w * S, b.h * S, b.h * S / 2); ctx.fill();
      });
      ctx.restore();
      // 눈 덮인 윗면
      var SNOW = 16;
      ctx.beginPath();
      for (x = left; x <= right; x += 8) ctx.lineTo(sx(x), sy(world.ground(x)));
      for (x = right; x >= left; x -= 8) ctx.lineTo(sx(x), sy(world.ground(x) + SNOW));
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      for (x = left; x <= right; x += 8) ctx.lineTo(sx(x), sy(world.ground(x) + SNOW));
      ctx.strokeStyle = '#1c2547';
      ctx.lineWidth = 3 * S;
      ctx.stroke();
      ctx.beginPath();
      for (x = left; x <= right; x += 8) ctx.lineTo(sx(x), sy(world.ground(x)));
      ctx.lineWidth = 2 * S;
      ctx.stroke();

      // 캐릭터
      players.forEach(function (p) { drawPlayer(p, sx(p.x), sy(p.y)); });
      if (window.SB_DEBUG) players.forEach(function (p) {   // 히트박스 확인용 (콘솔에서 SB_DEBUG = true)
        var b = bodySeg(p), R = (b.r + BALL_R) * S;
        ctx.strokeStyle = '#ff00ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(sx(b.ax), sy(b.ay)); ctx.lineTo(sx(b.bx), sy(b.by)); ctx.stroke();
        circle(ctx, sx(b.ax), sy(b.ay), b.r * S); ctx.stroke();
        circle(ctx, sx(b.bx), sy(b.by), b.r * S); ctx.stroke();
        ctx.setLineDash([4, 4]);
        circle(ctx, sx(b.ax), sy(b.ay), R); ctx.stroke();
        circle(ctx, sx(b.bx), sy(b.by), R); ctx.stroke();
        ctx.setLineDash([]);
      });
      players.forEach(function (p) {   // 누워 있을 때 머리 위 어질어질 별
        if (p.dead || p.knockT < K_FALL || p.knockT > K_UP + 0.1) return;
        var hx = p.x - p.facing * 80, hy = p.y - 52;
        for (var i = 0; i < 3; i++) {
          var a = p.knockT * 6 + i * Math.PI * 2 / 3;
          drawStar(sx(hx + Math.cos(a) * 26), sy(hy + Math.sin(a) * 8), 7 * S);
        }
      });

      // 조준 표시
      var cp = players[controlled()];
      if (state === 'play' && ctrl.phase === 'aim' && cp && !cp.dead) drawAim(cp, sx, sy);

      // 눈덩이
      projectiles.forEach(function (pr) {
        for (var i = 0; i < pr.trail.length; i++) {
          var t = pr.trail[i];
          ctx.fillStyle = 'rgba(255,255,255,' + (0.5 * i / pr.trail.length) + ')';
          circle(ctx, sx(t.x), sy(t.y), (2 + 4 * i / pr.trail.length) * S);
          ctx.fill();
        }
        circle(ctx, sx(pr.x), sy(pr.y), 8 * S);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.lineWidth = 2.5 * S; ctx.strokeStyle = '#1c2547'; ctx.stroke();
      });

      // 파편, 숫자
      ctx.fillStyle = '#fff';
      particles.forEach(function (p) {
        ctx.globalAlpha = Math.min(1, p.life * 2);
        ctx.fillStyle = p.c || '#fff';
        circle(ctx, sx(p.x), sy(p.y), p.r * S); ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      texts.forEach(function (t) {
        ctx.globalAlpha = Math.min(1, t.life * 2);
        ctx.font = '900 ' + Math.round((t.small ? 26 : 40) * S) + 'px "Malgun Gothic", sans-serif';
        ctx.lineWidth = 6 * S; ctx.strokeStyle = '#1c2547';
        ctx.strokeText(t.text, sx(t.x), sy(t.y));
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, sx(t.x), sy(t.y));
      });
      ctx.globalAlpha = 1;

      // 화면 밖 플레이어 표시 (화살표 + 거리)
      players.forEach(function (p) {
        var px = sx(p.x), py = sy(p.y - 40);
        var m = 30 * dpr;
        if (px > -m && px < cw + m && py > -m && py < ch + m) return;
        drawIndicator(p, px, py, cx, cy);
      });

      // 각도 게이지 (왼쪽 아래)
      if (state === 'play' || state === 'countdown') drawGauge();
    }

    function drawStar(x, y, r) {
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = -Math.PI / 2 + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r;
        ctx.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
      }
      ctx.closePath();
      ctx.fillStyle = '#ffdf3d'; ctx.fill();
      ctx.lineWidth = 1.5 * S; ctx.strokeStyle = '#1c2547'; ctx.stroke();
    }

    function drawPlayer(p, x, y) {
      var team = TEAM[p.slot];
      var ps = pose(p);
      ctx.save();
      // 그림자 (땅에 고정)
      ctx.fillStyle = 'rgba(20,30,70,0.18)';
      ctx.beginPath();
      ctx.ellipse(x + (ps.x - p.x - p.facing * 48 * ps.rf) * S, y, (20 + 40 * ps.rf) * S * 1.25, 4 * S * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(x + (ps.x - p.x) * S, y - ps.lift * S);
      ctx.scale(S * 1.25 * p.facing, S * 1.25);
      if (ps.rf > 0) {
        var wob = (p.knockT > K_BOUNCE && p.knockT < K_UP) ? Math.sin(p.knockT * 18) * 0.05 * (K_UP - p.knockT) : 0;
        ctx.translate(0, -18 * ps.rf);
        ctx.rotate(-Math.PI / 2 * ps.rf + wob);
      }
      if (p.hitT > 0 && ps.rf === 0) ctx.translate(Math.sin(p.hitT * 70) * 3, 0);

      // 다리
      ctx.fillStyle = '#232a44';
      rr(ctx, -12, -18, 10, 18, 3); ctx.fill();
      rr(ctx, 3, -18, 10, 18, 3); ctx.fill();
      // 몸통
      ctx.fillStyle = team.main;
      rr(ctx, -17, -50, 34, 36, 12); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(-1, -46, 3, 28);
      // 팔 각도
      var armA;
      var isAiming = state === 'play' && ctrl.phase === 'aim' && p.slot === controlled() && !p.dead && p.knockT < 0;
      if (p.throwT > 0) {
        var k = 1 - p.throwT / 0.32;
        armA = -2.5 + k * 3.3;
      } else if (isAiming) armA = -2.5;
      else armA = 1.15;
      if ((p.shield || p.shieldBreakT > 0) && ps.rf < 0.3) drawShield(p, team, isAiming);
      var shX = -2, shY = -42;
      var hx = shX + Math.cos(armA) * 20, hy = shY + Math.sin(armA) * 20;
      ctx.strokeStyle = team.dark; ctx.lineWidth = 8; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.fillStyle = '#fff';
      circle(ctx, hx, hy, isAiming ? 6.5 : 5); ctx.fill();
      if (isAiming) { ctx.lineWidth = 1.5; ctx.strokeStyle = '#1c2547'; ctx.stroke(); }
      // 머리 (모자)
      ctx.fillStyle = team.main;
      circle(ctx, 0, -62, 16); ctx.fill();
      ctx.fillStyle = '#ffe2c4';
      circle(ctx, 3, -60, 11); ctx.fill();
      ctx.fillStyle = team.dark;
      rr(ctx, -16, -72, 32, 8, 4); ctx.fill();
      ctx.fillStyle = '#fff';
      circle(ctx, -4, -80, 5.5); ctx.fill();
      // 얼굴
      ctx.fillStyle = '#1d2235';
      if (p.dead || p.hitT > 0 || ps.rf > 0) {
        ctx.lineWidth = 1.8; ctx.strokeStyle = '#1d2235';
        [[1, -61], [8, -61]].forEach(function (e) {
          ctx.beginPath(); ctx.moveTo(e[0] - 2, e[1] - 2); ctx.lineTo(e[0] + 2, e[1] + 2);
          ctx.moveTo(e[0] + 2, e[1] - 2); ctx.lineTo(e[0] - 2, e[1] + 2); ctx.stroke();
        });
      } else {
        circle(ctx, 1, -61, 1.9); ctx.fill();
        circle(ctx, 8, -61, 1.9); ctx.fill();
      }
      ctx.restore();
    }

    // 방패: 앞쪽 팔로 몸 앞에 듦. 던질 때는 방패를 옆으로 젖혀 길을 터 주고, 조준할 땐 살짝 내림
    function drawShield(p, team, isAiming) {
      var up = Math.min(1, p.shieldT / 0.18);
      var th = p.throwT > 0 ? Math.sin((1 - p.throwT / 0.32) * Math.PI) : 0;
      var ak = isAiming ? 1 : 0;
      var cx = 16 + th * 7 - ak * 2, cy = -36 + (1 - up) * 18 + th * 9 + ak * 5;
      var rot = th * 0.6 + ak * 0.18;
      ctx.save();
      // 방패 쥔 팔
      ctx.strokeStyle = team.dark; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(4, -42); ctx.lineTo(cx - 4, cy + 2); ctx.stroke();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      if (!p.shield && p.shieldBreakT > 0) {      // 부서지는 중: 두 조각으로 갈라져 날아감
        var b = 1 - p.shieldBreakT / 0.5;
        ctx.globalAlpha = Math.max(0, 1 - b * 1.2);
        [[-1, -0.5], [1, 0.6]].forEach(function (d) {
          ctx.save();
          ctx.translate(d[1] * b * 16, d[0] * b * 14 + b * b * 20);
          ctx.rotate(d[0] * b * 0.9);
          ctx.beginPath();
          if (d[0] < 0) { ctx.ellipse(0, 0, 11, 20, 0, Math.PI, Math.PI * 2); ctx.lineTo(-11, 2); }
          else { ctx.ellipse(0, 0, 11, 20, 0, 0, Math.PI); ctx.lineTo(11, -2); }
          ctx.closePath();
          ctx.fillStyle = '#eaf8ff'; ctx.fill();
          ctx.lineWidth = 3; ctx.strokeStyle = '#1c2547'; ctx.stroke();
          ctx.restore();
        });
        ctx.restore();
        return;
      }
      ctx.beginPath(); ctx.ellipse(0, 0, 11, 20, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#eaf8ff'; ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#1c2547'; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 0, 7.5, 15.5, 0, 0, Math.PI * 2);
      ctx.lineWidth = 2.5; ctx.strokeStyle = team.main; ctx.stroke();
      // 가운데 팀 색 눈꽃 무늬
      ctx.strokeStyle = team.main; ctx.lineWidth = 2;
      for (var k = 0; k < 3; k++) {
        var a = k * Math.PI / 3;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * -5, Math.sin(a) * -7); ctx.lineTo(Math.cos(a) * 5, Math.sin(a) * 7); ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.ellipse(-4, -8, 2.5, 5, -0.3, 0, Math.PI * 2); ctx.fill();
      // 반짝 (막 들었을 때)
      if (p.shieldT < 0.4) {
        ctx.globalAlpha = 1 - p.shieldT / 0.4;
        ctx.lineWidth = 2; ctx.strokeStyle = '#fff';
        ctx.beginPath(); ctx.ellipse(0, 0, 11 + p.shieldT * 30, 20 + p.shieldT * 30, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }

    function drawAim(p, sx, sy) {
      var a = ctrl.angle * Math.PI / 180;
      var x0 = p.x + p.facing * 14, y0 = p.y - 60;
      var vx = Math.cos(a) * V0 * p.facing, vy = -Math.sin(a) * V0;
      for (var i = 1; i <= 6; i++) {
        var t = i * 0.035;
        var x = x0 + vx * t, y = y0 + vy * t + 0.5 * G * t * t;
        ctx.fillStyle = 'rgba(255,255,255,' + (1 - i / 8) + ')';
        circle(ctx, sx(x), sy(y), (5 - i * 0.4) * S); ctx.fill();
      }
      // 각도 말풍선
      var bx = sx(p.x), by = sy(p.y - 150);
      var txt = Math.round(ctrl.angle) + '°';
      ctx.font = '900 ' + Math.round(26 * S) + 'px "Malgun Gothic", sans-serif';
      var w = Math.max(70 * S, ctx.measureText(txt).width + 26 * S), hh = 40 * S;
      ctx.fillStyle = '#fff';
      rr(ctx, bx - w / 2, by - hh / 2, w, hh, 10 * S); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx - 8 * S, by + hh / 2 - 1); ctx.lineTo(bx + 8 * S, by + hh / 2 - 1); ctx.lineTo(bx, by + hh / 2 + 9 * S);
      ctx.fill();
      ctx.fillStyle = '#1c2547';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, bx, by + 1);
    }

    function drawIndicator(p, px, py, cx, cy) {
      var team = TEAM[p.slot];
      var mL = 50 * dpr, mR = cw - 50 * dpr, mT = 110 * dpr, mB = ch - 190 * dpr;
      var ix = Math.max(mL, Math.min(mR, px));
      var iy = Math.max(mT, Math.min(mB, py));
      var ang = Math.atan2(py - iy, px - ix);
      if (px === ix && py === iy) ang = Math.atan2(py - cy, px - cx);
      var r = 26 * dpr;
      // 화살표
      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate(ang);
      ctx.fillStyle = team.main;
      ctx.beginPath();
      ctx.moveTo(r + 14 * dpr, 0); ctx.lineTo(r - 2 * dpr, -11 * dpr); ctx.lineTo(r - 2 * dpr, 11 * dpr);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      // 동그라미 + 얼굴
      circle(ctx, ix, iy, r);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.lineWidth = 4 * dpr; ctx.strokeStyle = team.main; ctx.stroke();
      ctx.fillStyle = team.main;
      circle(ctx, ix, iy - 3 * dpr, 13 * dpr); ctx.fill();
      ctx.fillStyle = '#ffe2c4';
      circle(ctx, ix, iy - 1 * dpr, 8 * dpr); ctx.fill();
      ctx.fillStyle = '#1d2235';
      circle(ctx, ix - 3 * dpr, iy - 2 * dpr, 1.4 * dpr); ctx.fill();
      circle(ctx, ix + 3 * dpr, iy - 2 * dpr, 1.4 * dpr); ctx.fill();
      // 거리
      var dist = Math.round(Math.abs(p.x - cam.x) / PX_PER_M) + 'm';
      ctx.font = '900 ' + Math.round(13 * dpr) + 'px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1c2547';
      ctx.fillText(dist, ix, iy + 15 * dpr);
    }

    function drawGauge() {
      var cp = players[controlled()];
      if (!cp) return;
      var R = 70 * dpr;
      var gx = 40 * dpr + (cp.facing > 0 ? 0 : R), gy = ch - 40 * dpr;
      var dir = cp.facing;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.scale(dir, 1);
      ctx.fillStyle = 'rgba(20,32,80,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, -Math.PI / 2, 0, false);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2 * dpr;
      for (var deg = 0; deg <= 90; deg += 15) {
        var a = -deg * Math.PI / 180;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * R * 0.82, Math.sin(a) * R * 0.82);
        ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
        ctx.stroke();
      }
      var active = state === 'play' && ctrl.phase === 'aim';
      var ang = -(active ? ctrl.angle : 0) * Math.PI / 180;
      ctx.strokeStyle = active ? '#ffdf3d' : 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 5 * dpr; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(ang) * R * 0.95, Math.sin(ang) * R * 0.95); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#fff';
      ctx.font = '900 ' + Math.round(22 * dpr) + 'px "Malgun Gothic", sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(active ? Math.round(ctrl.angle) + '°' : '각도', 40 * dpr + R + 12 * dpr, gy - 4 * dpr);
    }

    // ---------- 루프 ----------
    function loop(now) {
      if (destroyed) return;
      var dt = Math.min(0.05, (now - (lastT || now)) / 1000);
      lastT = now;
      update(dt);
      draw();
      raf = requestAnimationFrame(loop);
    }

    function keepFocus(e) {
      if (e.target && (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || overlay.contains(e.target))) return;
      setTimeout(function () { typing.focus(); }, 0);
    }

    // 테스트용 (콘솔): __sbGame.hit(1, 25, true)
    window.__sbGame = { hit: applyDamage, players: function () { return players; }, world: function () { return world; } };

    window.addEventListener('resize', resize);
    wrap.addEventListener('mousedown', keepFocus);
    resize();
    if (isNet) startNet(); else startLocal();
    raf = requestAnimationFrame(loop);

    return {
      destroy: function () {
        destroyed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', resize);
        if (isNet) { N.close(); if (netRole) N.unhost(); }
      }
    };
  }

  Arcade.register({
    id: 'snowball',
    title: '눈싸움',
    icon: '❄️',
    desc: '단어를 쳐서 각도를 잡고, 한 번 더 쳐서 눈덩이 발사!',
    modes: [
      { id: 'local', title: '한 PC 턴제', desc: '한 컴퓨터에서 번갈아 가며 대결' },
      { id: 'online', title: '인터넷 대전', desc: '인터넷만 되면 어디서든! 방어 문장을 치면 방패도 들 수 있어요 (비밀번호 4자리)' },
      { id: 'net', title: '네트워크전', desc: '컴퓨터 2대로 동시에! 새 게임 또는 참가 (비밀번호 4자리)', needsServer: true }
    ],
    create: create
  });
})();
