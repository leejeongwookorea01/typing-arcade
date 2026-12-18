// 간단한 효과음 (파일 없이 브라우저에서 합성)
window.Sound = (function () {
  var ac = null;
  var muted = false;

  function ctx() {
    if (muted) return null;
    if (!ac) {
      try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; }
    }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }

  function tone(freq, dur, type, vol, slideTo, delay) {
    var a = ctx(); if (!a) return;
    var t0 = a.currentTime + (delay || 0);
    var o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(vol || 0.12, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }

  function noise(dur, vol, freq, freqTo) {
    var a = ctx(); if (!a) return;
    var len = Math.floor(a.sampleRate * dur);
    var buf = a.createBuffer(1, len, a.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    var src = a.createBufferSource(); src.buffer = buf;
    var f = a.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.setValueAtTime(freq || 1000, a.currentTime);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, a.currentTime + dur);
    var g = a.createGain();
    g.gain.setValueAtTime(vol || 0.2, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    src.connect(f); f.connect(g); g.connect(a.destination);
    src.start();
  }

  return {
    setMuted: function (m) { muted = m; },
    ok: function () { tone(700, 0.07, 'square', 0.05); },
    aim: function () { tone(420, 0.15, 'triangle', 0.12, 900); },
    fire: function () { noise(0.28, 0.25, 600, 2500); },
    land: function () { noise(0.2, 0.18, 700, 300); },
    hit: function () { tone(220, 0.25, 'square', 0.12, 70); noise(0.22, 0.25, 900, 300); },
    shield: function () { tone(520, 0.08, 'triangle', 0.07, 880); tone(880, 0.12, 'triangle', 0.05, 1320, 0.07); },
    block: function () { tone(1400, 0.05, 'square', 0.06, 600); tone(300, 0.25, 'sawtooth', 0.05, 90, 0.02); },
    wrong: function () { tone(150, 0.18, 'sawtooth', 0.07); },
    turn: function () { tone(880, 0.1, 'sine', 0.12); tone(1320, 0.16, 'sine', 0.12, null, 0.09); },
    count: function () { tone(600, 0.12, 'square', 0.07); },
    go: function () { tone(1000, 0.25, 'square', 0.08); },
    win: function () {
      [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.14, null, i * 0.12); });
    },
    lose: function () {
      [392, 330, 262].forEach(function (f, i) { tone(f, 0.3, 'triangle', 0.12, null, i * 0.18); });
    }
  };
})();
