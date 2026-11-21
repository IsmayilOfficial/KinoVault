(function () {
  var input = document.getElementById('php-cover-url-input');
  var img = document.getElementById('php-cover-preview-img');
  var emptyBox = document.getElementById('php-cover-preview-empty');
  var statusEl = document.getElementById('php-cover-preview-status');
  if (!input || !img || !emptyBox || !statusEl) return;

  function parseCoverUrl(raw) {
    var trimmed = String(raw || '').trim();
    if (!trimmed) {
      return { status: 'empty', src: '' };
    }
    if (trimmed.length > 512 || /[\u0000-\u001F\u007F\s<>"']/.test(trimmed)) {
      return { status: 'invalid', src: '', reason: 'URL contains whitespace or invalid characters.' };
    }
    if (
      (trimmed.indexOf('/assets/') === 0 || trimmed.indexOf('/api/covers/') === 0) &&
      trimmed.indexOf('..') === -1 &&
      trimmed.indexOf('//') !== 0
    ) {
      return { status: 'valid', src: trimmed };
    }
    if (trimmed.indexOf('https://') !== 0) {
      return { status: 'invalid', src: '', reason: 'Use an https:// URL or /assets/ path.' };
    }
    try {
      var parsed = new URL(trimmed);
      var host = parsed.hostname.toLowerCase();
      if (
        parsed.protocol !== 'https:' ||
        parsed.username ||
        parsed.password ||
        !host ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '0.0.0.0' ||
        host.slice(-6) === '.local' ||
        host.slice(-9) === '.internal' ||
        host.indexOf('.') === -1
      ) {
        return { status: 'invalid', src: '', reason: 'Public https:// hostname required.' };
      }
      return { status: 'valid', src: parsed.toString() };
    } catch (_err) {
      return { status: 'invalid', src: '', reason: 'Enter a complete https:// image URL.' };
    }
  }

  function showPlaceholder(message, toneClass) {
    img.hidden = true;
    img.removeAttribute('src');
    emptyBox.hidden = false;
    emptyBox.textContent = message;
    statusEl.textContent = toneClass === 'err' ? 'Unverified' : '';
    statusEl.className = 'cover-preview-status ' + (toneClass || '');
  }

  function refreshPreview() {
    var parsed = parseCoverUrl(input.value);
    if (parsed.status === 'empty') {
      showPlaceholder('Paste a valid cover URL to preview artwork', '');
      return;
    }
    if (parsed.status === 'invalid') {
      showPlaceholder(parsed.reason, 'err');
      return;
    }
    statusEl.textContent = 'Checking...';
    statusEl.className = 'cover-preview-status';
    emptyBox.hidden = true;
    img.hidden = false;
    img.src = parsed.src;
  }

  img.addEventListener('load', function () {
    var w = img.naturalWidth || 0;
    var h = img.naturalHeight || 0;
    if (w > 0 && h > 0) {
      var quality = w >= 640 ? 'HD asset ready' : 'Low resolution (<640px)';
      statusEl.textContent = quality + ' · ' + w + 'x' + h;
      statusEl.className = 'cover-preview-status ' + (w >= 640 ? 'ok' : 'warn');
    } else {
      statusEl.textContent = 'Verified';
      statusEl.className = 'cover-preview-status ok';
    }
  });

  img.addEventListener('error', function () {
    showPlaceholder('Image failed to load — verify URL permissions or format', 'err');
  });

  input.addEventListener('paste', function () {
    window.setTimeout(function () {
      var trimmed = input.value.trim();
      if (input.value !== trimmed) input.value = trimmed;
      refreshPreview();
    }, 0);
  });

  input.addEventListener('input', refreshPreview);
})();
