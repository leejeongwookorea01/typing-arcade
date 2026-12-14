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

  // ---------- 브라우저끼리 직접 연결 ----------
  // 중계 서버는 PeerJS 형식(type, connectionId 등)이 갖춰진 메시지만 전달해 줘요
  function newLink(peer, cid) {
    var L = { pc: new RTCPeerConnection({ iceServers: ICE }), dc: null, peer: peer, open: false, last: Date.now(), cands: [], remoteSet: false,
      cid: cid || ('dc_' + Math.random().toString(36).slice(2, 12)) };
    L.pc.onicecandidate = function (e) {
      if (e.candidate) sig({ type: 'CANDIDATE', dst: peer,
        payload: { candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate, type: 'data', connectionId: L.cid } });
    };
    L.pc.onconnectionstatechange = function () {
      var st = L.pc.connectionState;
      if (st === 'failed' || st === 'closed') dropLink(L);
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
  function wireChannel(L, dc, onOpen) {
    L.dc = dc;
    dc.onopen = function () { L.open = true; L.last = Date.now(); onOpen(L); };
    dc.onclose = function () { dropLink(L); };
    dc.onmessage = function (e) {
      L.last = Date.now();
      var m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m || m.t === 'ping') return;
      onLinkMessage(L, m);
    };
  }
  function linkSend(L, o) {
    if (L && L.dc && L.dc.readyState === 'open') { try { L.dc.send(JSON.stringify(o)); } catch (e) { /* 무시 */ } }
  }
  function closeLink(L) {
    if (!L) return;
    L.dead = true;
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
      else if (m.t === 'msg' && m.m && typeof m.m === 'object') deliver(m.m);
    } else {
      if (m.t === 'msg' && m.m && typeof m.m === 'object') deliver(m.m);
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
        var X = newLink(m.src, m.payload.connectionId);
        extra = X;
        X.pc.ondatachannel = function (e) {
          wireChannel(X, e.channel, function () {
            linkSend(X, { t: 'msg', m: { type: 'full' } });
            setTimeout(function () { closeLink(X); }, 800);
          });
        };
        X.extra = true;
        answer(X, m.payload.sdp);
        return;
      }
      if (link) closeLink(link);
      var L = newLink(m.src, m.payload.connectionId);
      link = L;
      L.pc.ondatachannel = function (e) {
        wireChannel(L, e.channel, function () {
          if (L !== link) return;
          linkSend(L, { t: 'msg', m: { type: 'welcome', slot: 1 } });
          startBeat();
          hostStart();
        });
      };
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
  function find(p, cb) {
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
        var L = newLink(PREFIX + p);
        link = L;
        L.failCb = finish;
        var dc = L.pc.createDataChannel(L.cid, { ordered: true });
        wireChannel(L, dc, function () {
          L.failCb = null;
          startBeat();
          finish(true);
          // 연결되고 나면 중계 서버는 필요 없음
          setTimeout(function () { if (g === gen) closeSignal(); }, 3000);
        });
        L.pc.createOffer().then(function (o) { return L.pc.setLocalDescription(o); }).then(function () {
          sig({ type: 'OFFER', dst: L.peer, payload: { sdp: L.pc.localDescription, type: 'data', connectionId: L.cid,
            label: L.cid, reliable: true, serialization: 'json', browser: 'chrome' } });
        }).catch(function () { finish(false, 'p2p'); });
      },
      fail: function (why) { finish(false, why === 'taken' ? 'server' : why); },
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
    role = null; onMsg = null; onClosed = null; inbox = [];
  }

  function isHost() { return role === 'host'; }

  return {
    available: available, host: host, find: find, connect: connect, send: send,
    close: teardown, unhost: teardown, isHost: isHost
  };
})();
