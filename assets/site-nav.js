(() => {
  const nav = document.querySelector('body > nav');
  const list = nav?.querySelector('.nav-links');
  if (!list) return;
  const narrow = matchMedia('(max-width: 950px)');
  const button = document.createElement('button');
  const label = document.createElement('span');
  const icon = document.createElement('span');
  icon.className = 'site-menu-icon';
  icon.setAttribute('aria-hidden', 'true');
  button.type = 'button';
  button.className = 'site-menu-button';
  button.append(label, icon);
  list.id ||= 'site-navigation';
  button.setAttribute('aria-controls', list.id);

  const canonical = path => path.replace(/index\.html$/, '');
  for (const link of list.querySelectorAll('a[href]')) {
    if (!link.hash && canonical(link.pathname) === canonical(location.pathname)) link.setAttribute('aria-current', 'page');
  }
  const toggle = open => {
    button.setAttribute('aria-expanded', String(open));
    label.textContent = open ? 'Close' : 'Menu';
    nav.classList.toggle('site-menu-open', open);
    list.inert = narrow.matches && !open;
  };
  nav.classList.add('site-menu-ready');
  toggle(false);
  list.before(button);
  button.addEventListener('click', () => toggle(button.getAttribute('aria-expanded') === 'false'));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('site-menu-open')) {
      toggle(false);
      button.focus();
    }
  });
  document.addEventListener('click', event => {
    if (!nav.contains(event.target) && nav.classList.contains('site-menu-open')) toggle(false);
  });
  list.addEventListener('click', event => {
    if (event.target.closest('a') && narrow.matches) {
      toggle(false);
      button.focus({preventScroll:true});
    }
  });
  narrow.addEventListener('change', () => toggle(false));
})();
