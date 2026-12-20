(() => {
  const nav = document.querySelector('.topnav');
  const sections = document.querySelectorAll('main > section');
  const links = nav.querySelectorAll('[data-s]');
  const progress = document.getElementById('pg');
  function updateSection() {
    const height = document.documentElement.scrollHeight - innerHeight;
    progress.style.width = (height > 0 ? Math.min(100, scrollY / height * 100) : 0) + '%';
    let current = sections[0];
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= nav.offsetHeight + 24) current = section;
    }
    const target = document.getElementById(location.hash.slice(1));
    if (height > 0 && scrollY >= height - 1 && target?.matches('main > section')) current = target;
    for (const link of links) {
      if (link.dataset.s === current.id) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }
  addEventListener('scroll', updateSection, {passive: true});
  addEventListener('hashchange', updateSection);
  updateSection();

  const popup = document.getElementById('pop');
  const image = popup.querySelector('img');
  const title = popup.querySelector('.pt');
  const tags = popup.querySelector('.pg');
  let active = null;
  let pinned = false;

  function positionPopup() {
    const rect = active.getBoundingClientRect();
    const top = rect.bottom + 8 + popup.offsetHeight <= innerHeight - 6
      ? rect.bottom + 8 : Math.max(6, rect.top - popup.offsetHeight - 8);
    popup.style.top = top + 'px';
    popup.style.left = Math.max(6, Math.min(rect.left, document.documentElement.clientWidth - popup.offsetWidth - 6)) + 'px';
  }

  function closePopup() {
    active?.setAttribute('aria-expanded', 'false');
    popup.hidden = true;
    active = null;
    pinned = false;
  }

  function openPopup(trigger, lock) {
    if (active !== trigger) closePopup();
    active = trigger;
    pinned = lock;
    const data = W[trigger.dataset.v];
    image.hidden = !data.i;
    if (data.i) image.src = data.i;
    title.textContent = data.t;
    tags.textContent = data.g;
    trigger.setAttribute('aria-expanded', 'true');
    popup.hidden = false;
    positionPopup();
  }

  image.addEventListener('error', () => {
    image.hidden = true;
    if (active) positionPopup();
  });
  for (const trigger of document.querySelectorAll('.work[data-v]')) {
    if (!Object.hasOwn(W, trigger.dataset.v)) continue;
    trigger.tabIndex = 0;
    trigger.setAttribute('role', 'button');
    trigger.setAttribute('aria-controls', 'pop');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.addEventListener('mouseover', () => { if (!pinned) openPopup(trigger, false); });
    trigger.addEventListener('focus', () => { if (!pinned) openPopup(trigger, false); });
    trigger.addEventListener('mouseout', () => {
      if (!pinned && document.activeElement !== trigger) closePopup();
    });
    trigger.addEventListener('blur', closePopup);
    trigger.addEventListener('click', event => {
      event.preventDefault();
      if (active === trigger && pinned) closePopup();
      else openPopup(trigger, true);
    });
    trigger.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        trigger.click();
      }
    });
  }
  document.addEventListener('click', event => { if (active && !active.contains(event.target)) closePopup(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closePopup(); });
  addEventListener('scroll', closePopup, {capture: true, passive: true});
  addEventListener('resize', closePopup);

  const filter = document.getElementById('post-filter');
  if (!filter) return;
  const query = document.getElementById('post-query');
  const topic = document.getElementById('post-topic');
  const count = document.getElementById('post-count');
  const empty = document.getElementById('post-empty');
  const normalize = text => text.normalize('NFKC').toLowerCase();
  const posts = Array.from(document.querySelectorAll('.post'), element => ({
    element, text: normalize(element.textContent)
  }));

  function applyFilters() {
    const words = normalize(query.value.trim()).split(/s+/);
    let visible = 0;
    for (const {element, text} of posts) {
      element.hidden = (topic.value !== '' && element.dataset.tag !== topic.value) ||
        !words.every(word => text.includes(word));
      if (!element.hidden) visible++;
    }
    count.textContent = visible + ' / ' + posts.length + ' 条';
    empty.hidden = visible !== 0;
    updateSection();
  }

  filter.addEventListener('submit', event => event.preventDefault());
  filter.addEventListener('input', applyFilters);
  filter.addEventListener('reset', () => requestAnimationFrame(applyFilters));
  filter.hidden = false;
  applyFilters();
})();
