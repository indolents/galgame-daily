(() => {
  for (const image of document.querySelectorAll('img[data-f="cover-src"]')) {
    function showPlaceholder() {
      image.hidden = true;
      image.nextElementSibling.hidden = false;
    }
    image.addEventListener('error', showPlaceholder);
    if (image.complete && image.naturalWidth === 0) showPlaceholder();
  }

  const dialog = document.querySelector('.portrait-dialog');
  if (typeof dialog.showModal === 'function') {
    const display = dialog.querySelector('img');
    const caption = document.getElementById('portrait-caption');
    document.querySelector('main').addEventListener('click', event => {
      const trigger = event.target.closest('.portrait-button');
      if (!trigger) return;
      const name = trigger.nextElementSibling.textContent;
      display.src = trigger.querySelector('img').src;
      display.alt = name + '的立绘';
      caption.textContent = name;
      dialog.showModal();
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right ||
            event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
      }
    });
  }

  const contents = document.querySelector('.contents');
  if (!contents) return;

  const mobile = matchMedia('(max-width: 860px)');
  const links = Array.from(contents.querySelectorAll('.nav-link'));
  const normalize = text => text.normalize('NFKC').toLowerCase();
  const sections = links.map(link => {
    const section = document.getElementById(link.hash.slice(1));
    const name = section.querySelector('h2').textContent;
    const works = Array.from(section.querySelectorAll('.work'), element => ({
      element,
      text: normalize(name + ' ' + element.dataset.names + ' ' +
        Array.from(element.querySelectorAll('[data-f="jp"], [data-f="cn"], [data-f="dev"], [data-f="tags"]'),
          node => node.textContent).join(' '))
    }));
    return {section, link, works, count: link.querySelector('.nav-count')};
  });
  if (mobile.matches) contents.open = false;
  contents.addEventListener('click', event => {
    if (mobile.matches && event.target.closest('.nav-link')) contents.open = false;
  });

  function markCurrent(hash) {
    for (const link of links) {
      if (!link.hidden && link.hash === hash) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  addEventListener('hashchange', () => markCurrent(location.hash));
  markCurrent(location.hash || links[0].hash);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) markCurrent('#' + entry.target.id);
      }
    }, {rootMargin: '-12% 0px -72% 0px'});
    for (const {section} of sections) observer.observe(section);
  }

  const filter = document.getElementById('guide-filter');
  const query = document.getElementById('guide-query');
  const originals = document.getElementById('only-originals');
  const portraits = document.getElementById('hide-portraits');
  const count = document.getElementById('guide-count');
  const empty = document.getElementById('guide-empty');
  const emptyNav = contents.querySelector('.nav-empty');
  const total = sections.reduce((sum, section) => sum + section.works.length, 0);
  const jump = document.querySelector('.browse-jump');
  function updateJump() {
    jump.hidden = filter.getBoundingClientRect().bottom >= 0;
  }

  function applyFilters() {
    const words = normalize(query.value.trim()).split(/s+/);
    let visible = 0;
    for (const {section, link, works, count: groupCount} of sections) {
      let groupVisible = 0;
      for (const {element, text} of works) {
        element.hidden = (originals.checked && element.dataset.original !== 'true') ||
          !words.every(word => text.includes(word));
        if (!element.hidden) groupVisible++;
      }
      section.hidden = link.hidden = groupVisible === 0;
      groupCount.textContent = groupVisible + ' 部';
      visible += groupVisible;
    }
    if (!links.some(link => !link.hidden && link.hasAttribute('aria-current'))) {
      markCurrent(links.find(link => !link.hidden)?.hash);
    }
    count.textContent = visible + ' / ' + total + ' 部';
    empty.hidden = visible !== 0;
    emptyNav.hidden = visible !== 0;
    document.body.classList.toggle('hide-portraits', portraits.checked);
    updateJump();
  }

  filter.addEventListener('submit', event => event.preventDefault());
  filter.addEventListener('input', applyFilters);
  filter.addEventListener('reset', () => requestAnimationFrame(applyFilters));
  addEventListener('scroll', updateJump, {passive: true});
  addEventListener('resize', updateJump);
  filter.hidden = false;
  applyFilters();
})();
