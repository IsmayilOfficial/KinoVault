(() => {
  const grid = document.querySelector('.grid-browse');
  if (!grid) return;

  const cards = Array.from(grid.querySelectorAll('article.card'));
  if (cards.length === 0) return;

  const searchInput = document.getElementById('kv-browse-search');
  const statusEl = document.getElementById('kv-kbd-status');
  const csrfToken = grid.getAttribute('data-csrf') || '';
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let selectedIdx = -1;

  function getColumnCount() {
    const raw = window.getComputedStyle(grid).gridTemplateColumns || '';
    const cols = raw.trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, cols);
  }

  function updateStatus() {
    if (!statusEl) return;
    if (selectedIdx >= 0 && selectedIdx < cards.length) {
      statusEl.textContent = `Selected ${selectedIdx + 1} of ${cards.length}`;
    } else {
      statusEl.textContent = '';
    }
  }

  function applySelection(nextIdx, scrollIntoView) {
    cards.forEach((card, idx) => {
      const isSelected = idx === nextIdx;
      card.classList.toggle('is-kbd-selected', isSelected);
      card.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    });
    selectedIdx = nextIdx;
    updateStatus();
    if (scrollIntoView && selectedIdx >= 0 && cards[selectedIdx]) {
      cards[selectedIdx].scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'nearest',
      });
    }
  }

  async function toggleCardAction(action, card) {
    const mediaId = card.getAttribute('data-media-id') || '';
    if (!mediaId || !csrfToken) return;

    const body = new URLSearchParams({
      csrf_token: csrfToken,
      media_id: mediaId,
    });

    try {
      const res = await fetch(`/?action=${action}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        credentials: 'same-origin',
        body: body.toString(),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !data.ok) return;

      if (action === 'toggle_favorite') {
        const favBtn = card.querySelector('.fav-btn');
        if (favBtn) {
          const isFav = Boolean(data.is_favorite);
          favBtn.classList.toggle('is-fav', isFav);
          favBtn.setAttribute('aria-label', isFav ? 'Remove from Favorites' : 'Add to Favorites');
          favBtn.title = isFav ? 'Remove from Favorites' : 'Favorite';
          const svg = favBtn.querySelector('svg');
          if (svg) svg.setAttribute('fill', isFav ? 'currentColor' : 'none');
        }
      } else if (action === 'toggle_watchlist') {
        const watchBtn = card.querySelector('.watchlist-btn');
        if (watchBtn) {
          const inList = Boolean(data.in_watchlist);
          const isUpcoming = card.getAttribute('data-upcoming') === '1';
          watchBtn.textContent = isUpcoming
            ? (inList ? 'Reminder Set' : 'Remind Me')
            : (inList ? 'In My List' : '+ My List');
        }
      }
    } catch {
      // Fail gracefully without reloading
    }
  }

  function isEditableElement(target) {
    if (!target || !(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;

    const activeEl = document.activeElement;
    if (searchInput && activeEl === searchInput) {
      if (e.key === 'Escape') {
        e.preventDefault();
        searchInput.blur();
      }
      return;
    }

    if (isEditableElement(e.target) || isEditableElement(activeEl)) {
      return;
    }

    if (e.key === '/') {
      if (searchInput) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
      return;
    }

    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (selectedIdx === -1) {
        applySelection(0, true);
        return;
      }
      const cols = getColumnCount();
      let nextIdx = selectedIdx;
      if (e.key === 'ArrowRight') nextIdx = Math.min(cards.length - 1, selectedIdx + 1);
      else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, selectedIdx - 1);
      else if (e.key === 'ArrowDown') nextIdx = Math.min(cards.length - 1, selectedIdx + cols);
      else if (e.key === 'ArrowUp') nextIdx = Math.max(0, selectedIdx - cols);
      applySelection(nextIdx, true);
      return;
    }

    if (e.key === 'Escape') {
      if (selectedIdx !== -1) {
        e.preventDefault();
        applySelection(-1, false);
      }
      return;
    }

    if (selectedIdx < 0 || selectedIdx >= cards.length) return;
    const selectedCard = cards[selectedIdx];

    if (e.key === 'Enter') {
      if (
        activeEl instanceof HTMLElement &&
        (activeEl.tagName === 'BUTTON' || activeEl.tagName === 'A') &&
        !grid.contains(activeEl)
      ) {
        return;
      }
      e.preventDefault();
      const isUpcoming = selectedCard.getAttribute('data-upcoming') === '1';
      const targetUrl = isUpcoming
        ? selectedCard.getAttribute('data-detail-url')
        : selectedCard.getAttribute('data-watch-url');
      if (targetUrl) window.location.assign(targetUrl);
      return;
    }

    const lower = e.key.toLowerCase();
    if (lower === 'i') {
      e.preventDefault();
      const detailUrl = selectedCard.getAttribute('data-detail-url');
      if (detailUrl) window.location.assign(detailUrl);
    } else if (lower === 'l') {
      e.preventDefault();
      void toggleCardAction('toggle_watchlist', selectedCard);
    } else if (lower === 'f') {
      e.preventDefault();
      void toggleCardAction('toggle_favorite', selectedCard);
    }
  });
})();
