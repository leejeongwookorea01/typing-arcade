// 네트워크 대전 통신 (모든 게임 공용). 타자아케이드.exe 앱 안에서만 동작.
//   Net.host(cb)            새 게임: 방을 열고 비밀번호 4자리를 받음 → cb({pin, ips, port})
//   Net.find(pin, cb)       참가: 같은 네트워크에서 그 비밀번호의 방을 찾음 → cb(true/false)
//   Net.direct(addr, pin, cb)  참가(주소 직접 입력): "192.168.0.5:7777"
//   Net.connect(onMessage, onClosed)  방에 접속 (방장도 자기 방에 접속)
//   Net.send(obj, type)     상대에게 메시지
window.Net = (function () {
  var es = null;
  var id = null;
  var base = '';       // '' = 내 앱(방장), '/remote' = 내 앱을 거쳐 방장 앱으로
  var pin = null;

  function available() {
    // 타자아케이드.exe 앱이 띄운 화면일 때만 (웹사이트에서는 X)
    return location.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  }

  function getJson(url, cb) {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.onload = function () { var j = null; try { j = JSON.parse(xhr.responseText); } catch (e) { /* 무시 */ } cb(j); };
    xhr.onerror = function () { cb(null); };
    xhr.send();
  }

  function host(cb) {
    getJson('/api/host', function (j) {
      if (j && j.pin) { base = ''; pin = j.pin; }
      cb(j);
    });
  }

  // cb(ok, mode): mode 'remote' = 방장 PC로 접속, 'local' = 방장 PC가 막혀 있어서 내 PC가 중계를 맡음
  function find(p, cb) {
    getJson('/api/find?pin=' + encodeURIComponent(p), function (j) {
      if (j && j.ok) {
        base = j.mode === 'local' ? '' : '/remote';
        pin = p;
        cb(true, j.mode || 'remote');
      } else cb(false, j && j.blocked ? 'blocked' : null);
    });
  }

  function direct(addr, p, cb) {
    getJson('/api/direct?addr=' + encodeURIComponent(addr), function (j) {
      if (j && j.ok) { base = '/remote'; pin = p; cb(true); } else cb(false);
    });
  }

  function unhost() { getJson('/api/unhost', function () {}); }

  var handlers = null;
  function connect(onMessage, onClosed) {
    handlers = [onMessage, onClosed];
    close();
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    var src = new EventSource(base + '/api/events?id=' + encodeURIComponent(id) + '&pin=' + encodeURIComponent(pin || ''));
    es = src;
    src.onmessage = function (e) {
      var msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      if (msg && msg.type === 'reverse' && base === '') {
        // 내 PC(방장)로 상대가 못 들어와서, 상대 PC 쪽 중계로 옮겨 접속
        base = '/remote';
        connect(handlers[0], handlers[1]);
        return;
      }
      onMessage(msg);
    };
    src.onerror = function () {
      // 완전히 끊긴 경우(방장 앱이 꺼짐 등)에만 알림. 잠깐 끊긴 건 자동 재접속.
      if (src.readyState === 2 && es === src && onClosed) onClosed();
    };
  }

  function send(obj, type) {
    if (!id) return;
    var url = base + '/api/send?id=' + encodeURIComponent(id) + '&pin=' + encodeURIComponent(pin || '') +
      (type ? '&type=' + encodeURIComponent(type) : '');
    try {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('Content-Type', 'text/plain;charset=UTF-8');
      xhr.send(JSON.stringify(obj || {}));
    } catch (e) { /* 무시 */ }
  }

  function close() {
    if (es) { es.close(); es = null; }
  }

  function isHost() { return base === ''; }

  return {
    available: available, host: host, find: find, direct: direct, unhost: unhost,
    connect: connect, send: send, close: close, isHost: isHost
  };
})();
