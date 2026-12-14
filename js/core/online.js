// 인터넷 대전 통신 (모든 게임 공용). 같은 와이파이가 아니어도 인터넷만 되면 연결돼요.
// 브라우저끼리 직접 연결(WebRTC)하고, 처음에 서로를 찾을 때만 무료 공개 중계 서버(PeerJS)를 써요.
// 방장 브라우저가 방 역할을 맡아요. 쓰는 방법은 Net 과 같아요:
//   Online.host(cb)            새 게임: 비밀번호 4자리를 받음 → cb({pin}) / 실패 시 cb(null)
//   Online.find(pin, cb)       참가: 그 번호의 방에 연결 → cb(true) / cb(false, 'nofound' | 'p2p' | 'server')
//   Online.connect(onMessage, onClosed)
//   Online.send(obj, type)     상대에게 메시지 (type 'restart' = 다시 하기)
//   Online.close() / Online.unhost()
window.Online = (function () {
  var SIGNAL = 'wss://0.peerjs.com/peerjs?key=peerjs';
  var PREFIX = 'typingarcade-v1-';
  var ICE = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }
  ];

  // 직접 연결이 안 될 때(학교·회사 네트워크 등) 메시지를 대신 전달해 주는 공개 MQTT 서버들
  var BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  var RELAY_AFTER = 3000;   // 직접 연결이 이 시간 안에 안 열리면 우회 통로 사용

  var gen = 0;           // 끊고 다시 시작하면 늦게 온 옛 이벤트를 무시하려고
  var ws = null, wsBeat = null, myId = null;
  var role = null;       // 'host' | 'guest'
  var pin = null;
  var onMsg = null, onClosed = null, inbox = [];
  // 방장: 참가자 연결 / 참가자: 방장 연결
  var link = null;       // { pc, dc, peer, open, last, cands, remoteSet }
  var extra = null;      // 방장: 꽉 찬 방에 들어온 세 번째 사람 (안내만 하고 끊음)
  var beat = null;
  var lastStart = 0;
  var lastSeed = 0;
  var gotWelcome = false;   // 참가자: 방장에게서 시작 정보를 받았는지

  function available() { return typeof RTCPeerConnection === 'function' && typeof WebSocket === 'function'; }

  // ---------- 중계 서버 (서로 찾기) ----------
  function openSignal(id, handlers) {
    var g = gen;
    var token = Math.random().toString(36).slice(2);
    var s;
    try { s = new WebSocket(SIGNAL + '&id=' + encodeURIComponent(id) + '&token=' + token); }
    catch (e) { handlers.fail('server'); return; }
    ws = s; myId = id;
    var opened = false;
    var timer = setTimeout(function () { if (!opened && g === gen) { handlers.fail('server'); } }, 10000);
    s.onmessage = function (e) {
      if (g !== gen) return;
      var m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'OPEN') {
        opened = true; clearTimeout(timer);
        clearInterval(wsBeat);
        wsBeat = setInterval(function () { sig({ type: 'HEARTBEAT' }); }, 5000);
        handlers.open();
      } else if (m.type === 'ID-TAKEN') {
        clearTimeout(timer); handlers.fail('taken');
      } else if (m.type === 'ERROR') {
        if (!opened) { clearTimeout(timer); handlers.fail('server'); }
      } else handlers.message(m);
    };
    s.onclose = function () {
      if (g !== gen || ws !== s) return;
      clearInterval(wsBeat);
      if (!opened) { clearTimeout(timer); handlers.fail('server'); }
      else if (handlers.closed) handlers.closed();
    };
  }
  function sig(o) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(o)); } catch (e) { /* 무시 */ } } }
  function closeSignal() {
    clearInterval(wsBeat);
    if (ws) { var s = ws; ws = null; try { s.close(); } catch (e) { /* 무시 */ } }
  }

  // ---------- 우회 통로 (MQTT, 아주 작은 클라이언트) ----------
  function mstr(t) { var b = Array.from(new TextEncoder().encode(t)); return [b.length >> 8, b.length & 255].concat(b); }
  function remLen(n) { var out = []; do { var d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; out.push(d); } while (n > 0); return out; }
  // 두 서버에 동시에 붙고, 보낼 땐 붙은 곳 모두로 보냄 (중복은 받는 쪽에서 걸러냄)
  function Relay(subTopic, pubTopic, onText) {
    var socks = [];
    BROKERS.forEach(function (url) {
      var ws;
      try { ws = new WebSocket(url, 'mqtt'); } catch (e) { return; }
      ws.binaryType = 'arraybuffer';
      var S = { ws: ws, ready: false, ping: null };
      socks.push(S);
      ws.onopen = function () {
        var body = mstr('MQTT').concat([4, 2, 0, 60], mstr('ta' + Math.random().toString(36).slice(2, 12)));
        raw(S, [0x10].concat(remLen(body.length), body));
      };
      ws.onmessage = function (e) { parse(S, new Uint8Array(e.data)); };
      ws.onclose = ws.onerror = function () { S.ready = false; clearInterval(S.ping); };
    });
    function raw(S, arr) { try { S.ws.send(new Uint8Array(arr)); } catch (e) { /* 무시 */ } }
    function parse(S, b) {
      var i = 0;
      while (i < b.length) {
        var head = b[i], mult = 1, len = 0, j = i + 1, d;
        do { d = b[j++]; len += (d & 127) * mult; mult *= 128; } while ((d & 128) && j < b.length);
        var p = b.subarray(j, j + len);
        var type = head >> 4;
        if (type === 2 && p[1] === 0) {            // 접속됨 → 구독
          var body = [0, 1].concat(mstr(subTopic), [0]);
          raw(S, [0x82].concat(remLen(body.length), body));
          S.ready = true;
          S.ping = setInterval(function () { raw(S, [0xC0, 0]); }, 30000);
        } else if (type === 3) {                   // 메시지 도착
          var tl = (p[0] << 8) | p[1];
          var off = 2 + tl + (((head >> 1) & 3) ? 2 : 0);
          try { onText(new TextDecoder().decode(p.subarray(off))); } catch (e) { /* 무시 */ }
        }
        i = j + len;
      }
    }
    return {
      send: function (text) {
        var body = mstr(pubTopic).concat(Array.from(new TextEncoder().encode(text)));
        var pkt = [0x30].concat(remLen(body.length), body);
        socks.forEach(function (S) { if (S.ready) raw(S, pkt); });
      },
      close: function () {
        socks.forEach(function (S) { clearInterval(S.ping); try { S.ws.close(); } catch (e) { /* 무시 */ } });
        socks = [];
      }
    };
  }

  function startRelay(L) {
    if (L.relay || L.dead || L.extra) return;
    var base = 'typingarcade/v1/' + L.gid + '/';
    var toHost = base + 'h', toGuest = base + 'g';
    var mine = role === 'host' ? toHost : toGuest, theirs = role === 'host' ? toGuest : toHost;
    L.relay = Relay(mine, theirs, function (text) {
      var m; try { m = JSON.parse(text); } catch (e) { return; }
      incoming(L, m);
    });
    // 상대가 우회 통로에 들어올 때까지 계속 "여기 있어요" 신호
    L.relayHello = setInterval(function () {
      if (L.open || L.dead) { clearInterval(L.relayHello); return; }
      linkSend(L, { t: 'ping' });
    }, 1000);
  }

  // ---------- 브라우저끼리 직접 연결 ----------
  // 중계 서버는 PeerJS 형식(type, connectionId 등)이 갖춰진 메시지만 전달해 줘요
  function newLink(peer, cid, gid, onOpen) {
    // 주소 끝에 ?relay=1 → 직접 연결을 끄고 우회 통로만 시험
    var cfg = /[?&]relay=1/.test(location.search) ? { iceServers: [], iceTransportPolicy: 'relay' } : { iceServers: ICE };
    var L = { pc: new RTCPeerConnection(cfg), dc: null, peer: peer, open: false, last: Date.now(), cands: [], remoteSet: false,
      cid: cid || ('dc_' + Math.random().toString(36).slice(2, 12)), gid: gid, onOpen: onOpen, relay: null, seq: 0, seen: [] };
    L.relayTimer = setTimeout(function () { if (!L.open) startRelay(L); }, RELAY_AFTER);
    L.pc.onicecandidate = function (e) {
      if (e.candidate) sig({ type: 'CANDIDATE', dst: peer,
        payload: { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate, type: 'data', connectionId: L.cid } });
    };
    L.pc.onconnectionstatechange = function () {
      var st = L.pc.connectionState;
      if (st === 'failed') { if (!L.open) startRelay(L); }   // 직접 연결 실패 → 우회 통로
      else if (st === 'closed' && !L.relay) dropLink(L);
    };
    return L;
  }
  function setRemote(L, desc, then) {
    L.pc.setRemoteDescription(desc).then(function () {
      L.remoteSet = true;
      L.cands.forEach(function (c) { L.pc.addIceCandidate(c).catch(function () {}); });
      L.cands = [];
      if (then) then();
    }).catch(function () { dropLink(L); });
  }
  function addCand(L, c) {
    if (!c) return;
    if (L.remoteSet) L.pc.addIceCandidate(c).catch(function () {});
    else L.cands.push(c);
  }
  function fireOpen(L) {
    if (L.open || L.dead) return;
    L.open = true; L.last = Date.now();
    if (L.onOpen) L.onOpen(L);
  }
  // 직접 연결이든 우회 통로든 받은 메시지는 여기로 (같은 메시지가 두 길로 오면 한 번만 처리)
  function incoming(L, m) {
    if (!m || typeof m !== 'object' || L.dead) return;
    if (typeof m.q === 'number') {
      if (L.seen.indexOf(m.q) >= 0) return;
      L.seen.push(m.q); if (L.seen.length > 300) L.seen.shift();
    }
    L.last = Date.now();
    fireOpen(L);
    if (m.t === 'ping') return;
    onLinkMessage(L, m);
  }
  function wireChannel(L, dc) {
    L.dc = dc;
    dc.onopen = function () { fireOpen(L); };
    dc.onclose = function () { if (!L.relay) dropLink(L); };
    dc.onmessage = function (e) {
      var m; try { m = JSON.parse(e.data); } catch (err) { return; }
      incoming(L, m);
    };
  }
  function linkSend(L, o) {
    if (!L || L.dead) return;
    o.q = ++L.seq;
    var text = JSON.stringify(o);
    // 우회 통로가 열려 있으면 두 길 모두로 보냄 (한쪽이 반만 되는 경우 대비, 중복은 받는 쪽에서 걸러냄)
    if (L.dc && L.dc.readyState === 'open') { try { L.dc.send(text); } catch (e) { /* 무시 */ } }
    if (L.relay) L.relay.send(text);
  }
  function closeLink(L) {
    if (!L) return;
    L.dead = true;
    clearTimeout(L.relayTimer); clearInterval(L.relayHello);
    if (L.relay) { L.relay.close(); L.relay = null; }
    try { if (L.dc) L.dc.close(); } catch (e) { /* 무시 */ }
    try { L.pc.close(); } catch (e) { /* 무시 */ }
  }
  function dropLink(L) {
    if (L.dead) return;
    var wasOpen = L.open;
    closeLink(L);
    if (L !== link) return;
    link = null;
    if (role === 'host') {
      if (wasOpen) deliver({ type: 'left' });   // 같은 번호로 다시 기다림
    } else if (role === 'guest') {
      if (wasOpen) deliver({ type: 'left' });
      else if (L.failCb) { var cb = L.failCb; L.failCb = null; cb(false, 'p2p'); }
    }
  }
  function startBeat() {
    clearInterval(beat);
    beat = setInterval(function () {
      if (!link || !link.open) return;
      linkSend(link, { t: 'ping' });
      if (Date.now() - link.last > 9000) dropLink(link);   // 9초 동안 소식 없으면 끊긴 걸로
    }, 2000);
  }

  function deliver(m) {
    if (onMsg) onMsg(m); else inbox.push(m);
  }

  // ---------- 방장: 방 역할 ----------
  function hostStart() {
    if (!link || !link.open) return;
    lastStart = Date.now();
    var seed = 1 + Math.floor(Math.random() * 2147483000);
    lastSeed = seed;
    linkSend(link, { t: 'msg', m: { type: 'start', seed: seed } });
    deliver({ type: 'start', seed: seed });
  }
  function hostRestart() {
    if (link && link.open && Date.now() - lastStart > 1500) hostStart();
  }

  function onLinkMessage(L, m) {
    if (role === 'host') {
      if (L !== link) return;
      if (m.t === 'restart') hostRestart();
      else if (m.t === 'sync') {
        // 참가자가 시작 정보를 못 받았다고 함 → 다시 보내기 (내 게임은 그대로)
        linkSend(L, { t: 'msg', m: { type: 'welcome', slot: 1 } });
        if (lastSeed) linkSend(L, { t: 'msg', m: { type: 'start', seed: lastSeed } });
      }
      else if (m.t === 'msg' && m.m && typeof m.m === 'object') deliver(m.m);
    } else {
      if (m.t === 'msg' && m.m && typeof m.m === 'object') {
        if (m.m.type === 'welcome') gotWelcome = true;
        deliver(m.m);
      }
    }
  }

  function host(cb, tries) {
    tries = tries || 0;
    teardown();
    role = 'host';
    pin = String(Math.floor(Math.random() * 10000));
    while (pin.length < 4) pin = '0' + pin;
    var done = false;
    var g = gen;
    // 중계 서버 연결이 끊기면 같은 번호로 다시 붙음 (게임 중인 연결은 그대로)
    function reopen() {
      if (g !== gen) return;
      openSignal(PREFIX + pin, {
        open: function () {},
        fail: function () { setTimeout(reopen, 3000); },
        message: onHostSignal,
        closed: function () { setTimeout(reopen, 2000); }
      });
    }
    openSignal(PREFIX + pin, {
      open: function () { if (!done) { done = true; cb({ pin: pin }); } },
      fail: function (why) {
        if (done) return;
        done = true;
        if (why === 'taken' && tries < 6) host(cb, tries + 1);   // 누가 이미 쓰는 번호 → 다른 번호로
        else if (why === 'server' && tries < 2) setTimeout(function () { if (g === gen) host(cb, tries + 1); }, 2000);
        else { teardown(); cb(null); }
      },
      message: onHostSignal,
      closed: function () { setTimeout(reopen, 2000); }
    });
  }

  function onHostSignal(m) {
    if (m.type === 'OFFER' && m.src && m.payload && m.payload.sdp) {
      if (link && link.open) {
        // 이미 두 명: 새로 온 사람에게 "꽉 찼어요" 보내고 끊기
        if (extra) closeLink(extra);
        var X = newLink(m.src, m.payload.connectionId, m.src, function () {
          linkSend(X, { t: 'msg', m: { type: 'full' } });
          setTimeout(function () { closeLink(X); }, 800);
        });
        extra = X;
        X.extra = true;
        X.pc.ondatachannel = function (e) { wireChannel(X, e.channel); };
        answer(X, m.payload.sdp);
        return;
      }
      if (link) closeLink(link);
      var L = newLink(m.src, m.payload.connectionId, m.src, function () {
        if (L !== link) return;
        linkSend(L, { t: 'msg', m: { type: 'welcome', slot: 1 } });
        startBeat();
        hostStart();
      });
      link = L;
      L.pc.ondatachannel = function (e) { wireChannel(L, e.channel); };
      answer(L, m.payload.sdp);
    } else if (m.type === 'CANDIDATE' && m.payload) {
      if (link && link.peer === m.src) addCand(link, m.payload.candidate);
      else if (extra && extra.peer === m.src) addCand(extra, m.payload.candidate);
    }
  }
  function answer(L, sdp) {
    setRemote(L, sdp, function () {
      L.pc.createAnswer().then(function (a) { return L.pc.setLocalDescription(a); }).then(function () {
        sig({ type: 'ANSWER', dst: L.peer, payload: { sdp: L.pc.localDescription, type: 'data', connectionId: L.cid, browser: 'chrome' } });
      }).catch(function () { dropLink(L); });
    });
  }

  // ---------- 참가자 ----------
  function find(p, cb, tries) {
    tries = tries || 0;
    teardown();
    role = 'guest';
    pin = p;
    var g = gen;
    var finished = false;
    function finish(ok, why) {
      if (finished || g !== gen) return;
      finished = true;
      clearTimeout(timer);
      if (!ok) teardown();
      cb(ok, why);
    }
    var timer = setTimeout(function () { finish(false, link ? 'p2p' : 'nofound'); }, 20000);
    var gid = PREFIX + 'g' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    openSignal(gid, {
      open: function () {
        var L = newLink(PREFIX + p, null, gid, function () {
          L.failCb = null;
          startBeat();
          finish(true);
          // 시작 정보가 안 오면 방장에게 다시 요청
          var asks = 0;
          var syncT = setInterval(function () {
            if (g !== gen || gotWelcome || L.dead || ++asks > 8) { clearInterval(syncT); return; }
            linkSend(L, { t: 'sync' });
          }, 2000);
          // 연결되고 나면 서로 찾기 서버는 필요 없음
          setTimeout(function () { if (g === gen) closeSignal(); }, 3000);
        });
        link = L;
        L.failCb = finish;
        wireChannel(L, L.pc.createDataChannel(L.cid, { ordered: true }));
        L.pc.createOffer().then(function (o) { return L.pc.setLocalDescription(o); }).then(function () {
          sig({ type: 'OFFER', dst: L.peer, payload: { sdp: L.pc.localDescription, type: 'data', connectionId: L.cid,
            label: L.cid, reliable: true, serialization: 'json', browser: 'chrome' } });
        }).catch(function () { finish(false, 'p2p'); });
      },
      fail: function (why) {
        if (finished || g !== gen) return;
        if (why === 'server' && tries < 2) {   // 서버가 잠깐 막았을 수 있음 → 조금 뒤 다시
          finished = true; clearTimeout(timer);
          setTimeout(function () { if (g === gen) find(p, cb, tries + 1); }, 2000);
          return;
        }
        finish(false, why === 'taken' ? 'server' : why);
      },
      message: function (m) {
        if (!link) return;
        if (m.type === 'ANSWER' && m.payload && m.payload.sdp) setRemote(link, m.payload.sdp);
        else if (m.type === 'CANDIDATE' && m.payload) addCand(link, m.payload.candidate);
        else if (m.type === 'EXPIRE' || m.type === 'LEAVE') { if (!link.open) finish(false, 'nofound'); }
      }
    });
  }

  // ---------- 공통 ----------
  function connect(m, c) {
    onMsg = m; onClosed = c;
    if (role === 'host') { deliver({ type: 'welcome', slot: 0 }); deliver({ type: 'waiting' }); }
    var q = inbox; inbox = [];
    q.forEach(function (x) { if (onMsg) onMsg(x); });
  }

  function send(obj, type) {
    if (type === 'restart') {
      if (role === 'host') hostRestart(); else linkSend(link, { t: 'restart' });
      return;
    }
    linkSend(link, { t: 'msg', m: obj || {} });
  }

  function teardown() {
    gen++;
    clearInterval(beat);
    if (link) { var L = link; link = null; closeLink(L); }
    if (extra) { closeLink(extra); extra = null; }
    closeSignal();
    role = null; onMsg = null; onClosed = null; inbox = []; gotWelcome = false; lastSeed = 0;
  }

  function isHost() { return role === 'host'; }

  return {
    available: available, host: host, find: find, connect: connect, send: send,
    close: teardown, unhost: teardown, isHost: isHost,
    // 문제 확인용
    state: function () {
      return { role: role, hasHandler: !!onMsg, inbox: inbox.length, link: link && { open: link.open, dc: link.dc && link.dc.readyState,
        relay: !!link.relay, sent: link.seq, got: link.seen.length, pc: link.pc.connectionState } };
    }
  };
})();
