'use strict';

window.MonetraComponents = window.MonetraComponents || {};

window.MonetraComponents.renderSidebar = function renderSidebar(container, activeId, moreOpen, onSelect, onToggleMore) {
  const { PRIMARY_NAV, MORE_NAV } = window.MonetraUtils;
  container.textContent = '';

  const mkBtn = (item, isSub = false) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nav-btn${isSub ? ' nav-sub' : ''}${item.id === activeId ? ' active' : ''}`;
    btn.dataset.view = item.id;
    btn.title = item.label;
    btn.setAttribute('aria-label', item.label);
    btn.setAttribute('aria-current', item.id === activeId ? 'page' : 'false');

    const ico = document.createElement('span');
    ico.className = 'nav-icon';
    ico.setAttribute('aria-hidden', 'true');
    ico.textContent = item.icon;

    const lbl = document.createElement('span');
    lbl.className = 'nav-label';
    lbl.textContent = item.label;

    btn.append(ico, lbl);
    btn.addEventListener('click', () => onSelect(item.id));
    return btn;
  };

  for (const item of PRIMARY_NAV) {
    container.appendChild(mkBtn(item));
  }

  const isMoreActive = MORE_NAV.some((m) => m.id === activeId);
  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = `nav-btn nav-more-toggle${isMoreActive && !moreOpen ? ' active' : ''}`;
  moreBtn.title = 'More';
  moreBtn.setAttribute('aria-label', 'More navigation items');
  moreBtn.setAttribute('aria-expanded', moreOpen ? 'true' : 'false');

  const mIco = document.createElement('span');
  mIco.className = 'nav-icon';
  mIco.setAttribute('aria-hidden', 'true');
  mIco.textContent = moreOpen ? '▾' : '▸';

  const mLbl = document.createElement('span');
  mLbl.className = 'nav-label';
  mLbl.textContent = 'More';

  moreBtn.append(mIco, mLbl);
  moreBtn.addEventListener('click', onToggleMore);
  container.appendChild(moreBtn);

  if (moreOpen) {
    const subWrap = document.createElement('div');
    subWrap.className = 'nav-sublist';
    for (const sub of MORE_NAV) {
      subWrap.appendChild(mkBtn(sub, true));
    }
    container.appendChild(subWrap);
  }
};
