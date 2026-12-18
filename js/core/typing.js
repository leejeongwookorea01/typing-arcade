// 타자 입력 상자 (한글 입력기 조합 중 Enter 처리 포함). 모든 게임이 같이 씀.
//   var box = new TypingBox(parentEl, { onSubmit: function (text) {...} });
//   box.setWord('사과'); box.clear(); box.shake(); box.setEnabled(false); box.setColor('#f00');
window.TypingBox = function (parent, opts) {
  var root = document.createElement('div');
  root.className = 'tb';
  var target = document.createElement('div');
  target.className = 'tb-target';
  var input = document.createElement('input');
  input.className = 'tb-input';
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('autocapitalize', 'off');
  var hint = document.createElement('div');
  hint.className = 'tb-hint';
  root.appendChild(target);
  root.appendChild(input);
  root.appendChild(hint);
  parent.appendChild(root);

  var word = '';
  var composing = false;
  var pendingEnter = false;
  var lastSubmit = 0;
  var enabled = true;
  var isHangul = /[가-힣]/;
  var dim = false;   // 다른 글(방어 문장 등)을 치는 중이면 단어는 색칠하지 않음

  function render() {
    var v = input.value;
    target.innerHTML = '';
    for (var i = 0; i < word.length; i++) {
      var sp = document.createElement('span');
      sp.textContent = word[i];
      if (i < v.length && !dim) {
        if (composing && i === v.length - 1) sp.className = 'cur';
        else sp.className = v[i] === word[i] ? 'ok' : 'bad';
      }
      target.appendChild(sp);
    }
    // 한/영 안내
    var msg = '';
    if (isHangul.test(word) && /[a-zA-Z]/.test(v)) msg = '한/영 키를 눌러 한글로 바꾸세요';
    else if (!isHangul.test(word) && /[ㄱ-힣]/.test(v)) msg = '한/영 키를 눌러 영어로 바꾸세요';
    hint.textContent = msg;
    root.classList.toggle('dim', dim);
    if (opts && opts.onRender) opts.onRender(v, composing);
  }

  function submit() {
    if (!enabled) return;
    var now = Date.now();
    if (now - lastSubmit < 80) return; // 일부 브라우저의 Enter 중복 이벤트 방지
    var v = input.value.normalize ? input.value.normalize('NFC') : input.value;
    v = v.trim();
    if (!v) return;
    lastSubmit = now;
    if (opts && opts.onSubmit) opts.onSubmit(v);
  }

  input.addEventListener('compositionstart', function () { composing = true; });
  input.addEventListener('compositionend', function () {
    composing = false;
    render();
    if (pendingEnter) { pendingEnter = false; setTimeout(submit, 0); }
  });
  input.addEventListener('input', render);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.keyCode === 13) {
      e.preventDefault();
      if (e.isComposing || composing) { pendingEnter = true; return; }
      submit();
    }
  });

  return {
    el: root,
    input: input,
    setWord: function (w) { word = w || ''; render(); },
    getWord: function () { return word; },
    setDim: function (b) { if (dim !== b) { dim = b; render(); } },
    clear: function () { input.value = ''; render(); },
    focus: function () { if (enabled) input.focus(); },
    setEnabled: function (b) {
      enabled = b;
      root.classList.toggle('disabled', !b);
      input.readOnly = !b;
      if (!b) input.value = '';
      render();
      if (b) input.focus();
    },
    setColor: function (c) { root.style.borderColor = c; },
    shake: function () {
      root.classList.remove('shake');
      void root.offsetWidth;
      root.classList.add('shake');
    },
    destroy: function () { if (root.parentNode) root.parentNode.removeChild(root); }
  };
};
