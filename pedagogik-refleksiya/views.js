import {LANGS, QUESTIONS} from './i18n.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);

// Multi-line user text → paragraphs.
export const para = (s) =>
  esc(s)
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('');

export const fmtDate = (d) => {
  if (!d) return '';
  const [y, m, day] = String(d).slice(0, 10).split('-');
  return `${day}.${m}.${y}`;
};

const FOOTER_AUTHOR = process.env.FOOTER_AUTHOR || '';

export const SECTIONS = [
  {href: '/guruhlar', key: 'groups', icon: '🧩', tone: 'blue'},
  {href: '/kundalik', key: 'diary', icon: '📖', tone: 'indigo'},
  {href: '/mentor', key: 'mentor', icon: '🧑‍🏫', tone: 'violet'},
  {href: '/kunlar', key: 'days', icon: '📅', tone: 'teal'},
  {href: '/osish', key: 'growth', icon: '🧭', tone: 'green'},
  {href: '/portfolio', key: 'portfolio', icon: '🗂️', tone: 'gold'},
];

export function layout({tr, lang, user, title, body, flash, path = '/'}) {
  const langOptions = Object.entries(LANGS)
    .map(([k, v]) => `<option value="${k}"${k === lang ? ' selected' : ''}>${v}</option>`)
    .join('');
  const nav = SECTIONS.map(
    (s) => `<a href="${s.href}"${path.startsWith(s.href) ? ' aria-current="page"' : ''}><span>${s.icon}</span>${tr(s.key)}</a>`,
  ).join('');
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title ? `${title} · ${tr('appName')}` : tr('appName'))}</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>✍️</text></svg>">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Merriweather:wght@700;900&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="topbar">
  <a class="brand" href="/"><span class="orb small">✍️</span><span>${tr('appName').replace(' ', '<br>')}</span></a>
  <div class="top-actions">
    <form method="post" action="/til" class="lang">
      <span aria-hidden="true">🌐</span>
      <select name="lang" aria-label="Til / Язык" onchange="this.form.submit()">${langOptions}</select>
      <noscript><button>OK</button></noscript>
    </form>
    <details class="menu">
      <summary class="orb-btn" aria-label="${tr('menu')}">☰</summary>
      <nav>
        <a href="/">🏠${tr('home')}</a>
        ${nav}
        <a href="/namuna">📝${tr('seeSample')}</a>
      </nav>
    </details>
  </div>
</header>
<div class="userbar">
  ${
    user
      ? `<span>${esc(user.name)} · ${tr('role_' + user.role)}</span>
         <form method="post" action="/chiqish"><button class="link">🚪 ${tr('logout')}</button></form>`
      : `<a class="link" href="/kirish">🚪 ${tr('login')}</a>`
  }
</div>
<main>
${flash ? `<div class="flash">${esc(flash)}</div>` : ''}
${body}
</main>
<footer>
  <div><span class="orb small">✍️</span> ${tr('appName')}</div>
  ${FOOTER_AUTHOR ? `<div class="muted">${tr('scientificBasis')} · ${esc(FOOTER_AUTHOR)}</div>` : ''}
</footer>
</body>
</html>`;
}

const heroArt = `
<svg class="hero-art" viewBox="0 0 600 170" role="img" aria-hidden="true">
  <defs>
    <linearGradient id="b1" x1="0" x2="1"><stop offset="0" stop-color="#2f4f9a"/><stop offset="1" stop-color="#4b6fc4"/></linearGradient>
    <linearGradient id="b2" x1="0" x2="1"><stop offset="0" stop-color="#1f7a86"/><stop offset="1" stop-color="#3aa0a8"/></linearGradient>
    <linearGradient id="b3" x1="0" x2="1"><stop offset="0" stop-color="#5b4aa8"/><stop offset="1" stop-color="#7d6bd0"/></linearGradient>
  </defs>
  <rect x="20" y="118" width="250" height="34" rx="5" fill="url(#b1)"/>
  <text x="36" y="141" font-family="Merriweather, serif" font-size="15" fill="#e8eefc" letter-spacing="1">TEACHER EDUCATION</text>
  <rect x="34" y="86" width="230" height="32" rx="5" fill="url(#b2)"/>
  <text x="50" y="108" font-family="Merriweather, serif" font-size="15" fill="#e6f6f6" letter-spacing="1">REFLECTION</text>
  <rect x="28" y="56" width="215" height="30" rx="5" fill="url(#b3)"/>
  <text x="44" y="77" font-family="Merriweather, serif" font-size="15" fill="#efeafd" letter-spacing="1">PRACTICUM</text>
  <rect x="330" y="96" width="230" height="56" rx="6" fill="#fff" stroke="#c9d6ee"/>
  ${Array.from({length: 11}, (_, i) => `<circle cx="${345 + i * 20}" cy="96" r="5" fill="none" stroke="#8a9bbd" stroke-width="2"/>`).join('')}
  <line x1="350" y1="118" x2="540" y2="118" stroke="#dbe4f4" stroke-width="3"/>
  <line x1="350" y1="134" x2="500" y2="134" stroke="#dbe4f4" stroke-width="3"/>
  <rect x="380" y="70" width="190" height="9" rx="4" transform="rotate(-8 475 75)" fill="#2a4a92"/>
  <polygon points="568,58 586,55 570,66" fill="#9aa7c0"/>
</svg>`;

export const question = (lang, i) => {
  const list = QUESTIONS[lang] || QUESTIONS.uz;
  const idx = ((i % list.length) + list.length) % list.length;
  return {text: list[idx], next: (idx + 1) % list.length};
};

export function homePage({tr, lang, user, recent, qIndex}) {
  const q = question(lang, qIndex);
  const cards = SECTIONS.map(
    (s) => `
    <a class="card tone-${s.tone}" href="${s.href}">
      <div class="card-art"><span class="orb big">${s.icon}</span></div>
      <h3>${tr(s.key)}</h3>
      <p>${tr(s.key + 'Desc')}</p>
      <span class="open">${tr('open')} <span class="chev">›</span></span>
    </a>`,
  ).join('');
  const recentHtml = recent.length
    ? `<ul class="list">${recent
        .map(
          (l) => `<li><a href="/kundalik/${l.id}"><strong>${esc(l.topic)}</strong>
          <span class="muted">${fmtDate(l.lesson_date)}${l.class_name ? ' · ' + esc(l.class_name) : ''}${l.student_name && user?.role !== 'talaba' ? ' · ' + esc(l.student_name) : ''}</span></a></li>`,
        )
        .join('')}</ul>`
    : `<div class="empty">${tr('recentEmpty')}</div>`;
  return `
<section class="hero">
  <div class="eyebrow">${tr('eyebrow')}</div>
  <h1>${tr('heroTitle')}</h1>
  <p class="lead">${tr('heroText')}</p>
  <div class="hero-actions">
    <a class="btn primary" href="/kundalik/yangi"><span class="orb small">📝</span>${tr('newReflection')}</a>
    <a class="btn" href="/kundalik"><span class="orb small">📖</span>${tr('diary')}</a>
    <a class="link-arrow" href="/namuna"><span class="orb small">📋</span>${tr('seeSample')} <span class="chev">›</span></a>
  </div>
  ${heroArt}
</section>

<h2 class="section-title"><span class="orb">🗂️</span>${tr('sections')}</h2>
<div class="grid">${cards}</div>

<section class="panel">
  <div class="panel-head"><h2><span class="orb">📖</span>${tr('recent')}</h2></div>
  <a class="link-arrow" href="/kundalik">${tr('all')} <span class="chev">›</span></a>
  ${recentHtml}
</section>

<section class="panel question">
  <div class="q-label"><span class="orb">❓</span>${tr('reflectionQ')}</div>
  <p class="q-text">${esc(q.text)}</p>
  <a class="link-arrow" href="/?q=${q.next}#savol" id="savol"><span class="orb small">➡️</span>${tr('otherQ')}</a>
</section>`;
}

export const pageHead = (tr, icon, key, extra = '') => `
<div class="page-head">
  <a class="link-arrow back" href="/"><span class="chev">‹</span> ${tr('back')}</a>
  <h1><span class="orb">${icon}</span>${tr(key)}</h1>
  ${extra}
</div>`;

export const field = (label, name, {type = 'text', value = '', hint = '', required = false, rows = 0} = {}) => `
<label class="field">
  <span>${label}${required ? ' *' : ''}</span>
  ${
    rows
      ? `<textarea name="${name}" rows="${rows}"${required ? ' required' : ''}>${esc(value)}</textarea>`
      : `<input type="${type}" name="${name}" value="${esc(value)}"${required ? ' required' : ''}>`
  }
  ${hint ? `<small>${hint}</small>` : ''}
</label>`;
