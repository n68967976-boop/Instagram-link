import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import {db, q, canSeeStudent, studentsOf, groupIdsOf} from './db.js';
import {t, LANGS} from './i18n.js';
import {layout, homePage, pageHead, field, esc, para, fmtDate} from './views.js';

const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({extended: false, limit: '200kb'}));
app.use(express.static(path.join(import.meta.dirname, 'public'), {maxAge: '1h'}));

// ---------- helpers ----------
const SESSION_DAYS = 30;
const cookieOpts = (maxDays) =>
  `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxDays * 86400}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;

const parseCookies = (h = '') =>
  Object.fromEntries(
    h
      .split(';')
      .map((c) => c.trim().split('='))
      .filter(([k]) => k)
      .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
  );

const hashPassword = (pw) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
};
const checkPassword = (pw, stored) => {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const newCode = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do code = Array.from(crypto.randomBytes(6), (b) => abc[b % abc.length]).join('');
  while (q.get('SELECT 1 FROM groups WHERE code = ?', code));
  return code;
};

const clean = (s, max = 5000) => String(s ?? '').trim().slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

// Per-request context: language, user, flash message, render helper.
app.use((req, res, next) => {
  const cookies = parseCookies(req.headers.cookie);
  req.lang = LANGS[cookies.lang] ? cookies.lang : 'uz';
  req.tr = t(req.lang);
  req.user = null;
  if (cookies.sid) {
    const row = q.get(
      `SELECT u.id, u.name, u.login, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`,
      cookies.sid,
      Date.now(),
    );
    if (row) req.user = {...row};
  }
  req.flash = cookies.flash || '';
  const headers = [];
  if (req.flash) headers.push('flash=; Path=/; Max-Age=0');
  res.setFlash = (msg) => headers.push(`flash=${encodeURIComponent(msg)}; Path=/; Max-Age=60; SameSite=Lax`);
  res.go = (url, msg) => {
    if (msg) res.setFlash(msg);
    res.setHeader('Set-Cookie', headers);
    res.redirect(303, url);
  };
  res.page = (title, body, status = 200) => {
    if (headers.length) res.setHeader('Set-Cookie', headers);
    res
      .status(status)
      .type('html')
      .send(layout({tr: req.tr, lang: req.lang, user: req.user, title, body, flash: req.flash, path: req.path}));
  };
  res.cookieHeaders = headers;
  next();
});

const needUser = (req, res, next) => {
  if (!req.user) return res.go(`/kirish?next=${encodeURIComponent(req.originalUrl)}`, req.tr('needLogin'));
  next();
};
const needRole =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.page(req.tr('forbidden'), `<div class="panel empty">${req.tr('forbidden')}</div>`, 403);
    next();
  };

// ---------- language ----------
app.post('/til', (req, res) => {
  const lang = LANGS[req.body.lang] ? req.body.lang : 'uz';
  res.cookieHeaders.push(`lang=${lang}; Path=/; Max-Age=${365 * 86400}; SameSite=Lax`);
  const back = req.get('referer');
  res.go(back && new URL(back).host === req.get('host') ? new URL(back).pathname + new URL(back).search : '/');
});

// ---------- home & sample ----------
app.get('/', (req, res) => {
  let recent = [];
  if (req.user?.role === 'talaba') {
    recent = q.all('SELECT * FROM lessons WHERE student_id = ? ORDER BY lesson_date DESC, id DESC LIMIT 5', req.user.id);
  } else if (req.user) {
    const ids = studentsOf(req.user).map((s) => s.id);
    if (ids.length)
      recent = q.all(
        `SELECT l.*, u.name AS student_name FROM lessons l JOIN users u ON u.id = l.student_id
         WHERE l.student_id IN (${ids.map(() => '?').join(',')}) ORDER BY l.lesson_date DESC, l.id DESC LIMIT 5`,
        ...ids,
      );
  }
  const qIndex = Number.parseInt(req.query.q, 10) || Math.floor(Date.now() / 86400000);
  res.page('', homePage({tr: req.tr, lang: req.lang, user: req.user, recent, qIndex}));
});

app.get('/namuna', (req, res) => {
  const tr = req.tr;
  const s = SAMPLE[req.lang] || SAMPLE.uz;
  res.page(
    tr('sampleTitle'),
    `${pageHead(tr, '📋', 'sampleTitle')}
    <article class="panel lesson">
      <div class="meta">${s.meta}</div>
      <h2>${s.topic}</h2>
      <h3>${tr('situation')}</h3>${para(s.situation)}
      <h3>${tr('evidence')}</h3>${para(s.evidence)}
      <h3>${tr('analysis')}</h3>${para(s.analysis)}
      <h3>${tr('nextStep')}</h3>${para(s.next)}
    </article>
    <article class="panel obs">
      <div class="q-label"><span class="orb">🧑‍🏫</span>${tr('mentor')}</div>
      <h3>${tr('observation')}</h3>${para(s.obs)}
      <h3>${tr('questions')}</h3>${para(s.questions)}
      <h3>${tr('recommendations')}</h3>${para(s.rec)}
    </article>
    <a class="btn primary" href="/kundalik/yangi"><span class="orb small">📝</span>${tr('newReflection')}</a>`,
  );
});

// ---------- auth ----------
const authForm = (tr, mode, values = {}, next = '/') => `
<section class="panel narrow">
  <h1><span class="orb">${mode === 'login' ? '🚪' : '🪪'}</span>${tr(mode === 'login' ? 'login' : 'register')}</h1>
  <form method="post" class="form">
    <input type="hidden" name="next" value="${esc(next)}">
    ${mode === 'register' ? field(tr('name'), 'name', {value: values.name, required: true}) : ''}
    ${field(tr('loginField'), 'login', {value: values.login, required: true})}
    ${field(tr('password'), 'password', {type: 'password', required: true, hint: mode === 'register' ? tr('passwordHint') : ''})}
    ${
      mode === 'register'
        ? `<fieldset class="roles"><legend>${tr('role')}</legend>
            ${['talaba', 'mentor', 'rahbar']
              .map(
                (r) =>
                  `<label><input type="radio" name="role" value="${r}"${(values.role || 'talaba') === r ? ' checked' : ''}> ${tr('role_' + r)}</label>`,
              )
              .join('')}
          </fieldset>`
        : ''
    }
    <button class="btn primary">${tr(mode === 'login' ? 'login' : 'register')}</button>
  </form>
  <p class="muted">${
    mode === 'login'
      ? `${tr('noAccount')} <a href="/royxat?next=${encodeURIComponent(next)}">${tr('register')}</a>`
      : `${tr('haveAccount')} <a href="/kirish?next=${encodeURIComponent(next)}">${tr('login')}</a>`
  }</p>
</section>`;

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/');

const startSession = (res, userId) => {
  const token = crypto.randomBytes(32).toString('hex');
  q.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, userId, Date.now() + SESSION_DAYS * 86400000);
  q.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  res.cookieHeaders.push(`sid=${token}; ${cookieOpts(SESSION_DAYS)}`);
};

app.get('/kirish', (req, res) => res.page(req.tr('login'), authForm(req.tr, 'login', {}, safeNext(req.query.next))));
app.post('/kirish', (req, res) => {
  const login = clean(req.body.login, 60);
  const user = q.get('SELECT * FROM users WHERE login = ?', login);
  if (!user || !checkPassword(String(req.body.password || ''), user.pass_hash)) {
    req.flash = req.tr('badLogin');
    return res.page(req.tr('login'), authForm(req.tr, 'login', {login}, safeNext(req.body.next)), 401);
  }
  startSession(res, user.id);
  res.go(safeNext(req.body.next));
});

app.get('/royxat', (req, res) => res.page(req.tr('register'), authForm(req.tr, 'register', {}, safeNext(req.query.next))));
app.post('/royxat', (req, res) => {
  const v = {name: clean(req.body.name, 120), login: clean(req.body.login, 60), role: req.body.role};
  const pw = String(req.body.password || '');
  const fail = (msg) => {
    req.flash = msg;
    res.page(req.tr('register'), authForm(req.tr, 'register', v, safeNext(req.body.next)), 400);
  };
  if (!v.name || !v.login || pw.length < 6 || !['talaba', 'mentor', 'rahbar'].includes(v.role)) return fail(req.tr('fillAll'));
  if (q.get('SELECT 1 FROM users WHERE login = ?', v.login)) return fail(req.tr('loginTaken'));
  const {lastInsertRowid} = q.run('INSERT INTO users (name, login, pass_hash, role) VALUES (?, ?, ?, ?)', v.name, v.login, hashPassword(pw), v.role);
  startSession(res, Number(lastInsertRowid));
  res.go(safeNext(req.body.next));
});

app.post('/chiqish', (req, res) => {
  const sid = parseCookies(req.headers.cookie).sid;
  if (sid) q.run('DELETE FROM sessions WHERE token = ?', sid);
  res.cookieHeaders.push('sid=; Path=/; Max-Age=0');
  res.go('/');
});

// ---------- groups ----------
app.get('/guruhlar', needUser, (req, res) => {
  const {tr, user} = req;
  const groups =
    user.role === 'rahbar'
      ? q.all('SELECT * FROM groups WHERE owner_id = ? ORDER BY id DESC', user.id)
      : q.all('SELECT g.* FROM groups g JOIN memberships m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.id DESC', user.id);

  const groupHtml = groups
    .map((g) => {
      const owner = q.get('SELECT name FROM users WHERE id = ?', g.owner_id);
      const members = q.all(
        `SELECT u.id, u.name, u.role, (SELECT COUNT(*) FROM lessons l WHERE l.student_id = u.id) AS n
         FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.role, u.name`,
        g.id,
      );
      const memberList = members.length
        ? `<ul class="list">${members
            .map(
              (m) =>
                `<li><span><strong>${esc(m.name)}</strong> <span class="badge">${tr('role_' + m.role)}</span></span>${
                  m.role === 'talaba' && user.role !== 'talaba'
                    ? `<a class="muted" href="/kundalik?talaba=${m.id}">${m.n} ${tr('lessonsCount')} ›</a>`
                    : ''
                }</li>`,
            )
            .join('')}</ul>`
        : `<div class="empty">${tr('noMembers')}</div>`;
      return `<article class="panel">
        <h2>${esc(g.name)}</h2>
        <div class="muted">${esc(g.school)}${g.school ? ' · ' : ''}${tr('role_rahbar')}: ${esc(owner?.name)}</div>
        ${
          user.role === 'rahbar'
            ? `<div class="code-box"><span>${tr('inviteCode')}</span><code>${g.code}</code><small>${tr('inviteHint')}</small></div>`
            : ''
        }
        <h3>${tr('members')}</h3>${memberList}
      </article>`;
    })
    .join('');

  const form =
    user.role === 'rahbar'
      ? `<form method="post" action="/guruhlar" class="panel form">
          <h2>${tr('createGroup')}</h2>
          ${field(tr('groupName'), 'name', {required: true})}
          ${field(tr('school'), 'school')}
          <button class="btn primary">${tr('save')}</button>
        </form>`
      : `<form method="post" action="/guruhlar/qoshilish" class="panel form">
          <h2>${tr('joinGroup')}</h2>
          ${field(tr('inviteCode'), 'code', {required: true})}
          <button class="btn primary">${tr('join')}</button>
        </form>`;

  res.page(tr('groups'), `${pageHead(tr, '🧩', 'groups')}${form}${groupHtml || `<div class="panel empty">${tr('noGroups')}</div>`}`);
});

app.post('/guruhlar', needUser, needRole('rahbar'), (req, res) => {
  const name = clean(req.body.name, 120);
  if (!name) return res.go('/guruhlar', req.tr('fillAll'));
  q.run('INSERT INTO groups (name, school, code, owner_id) VALUES (?, ?, ?, ?)', name, clean(req.body.school, 200), newCode(), req.user.id);
  res.go('/guruhlar', req.tr('saved'));
});

app.post('/guruhlar/qoshilish', needUser, needRole('talaba', 'mentor'), (req, res) => {
  const g = q.get('SELECT id FROM groups WHERE code = ?', clean(req.body.code, 20).toUpperCase());
  if (!g) return res.go('/guruhlar', req.tr('badCode'));
  q.run('INSERT OR IGNORE INTO memberships (group_id, user_id) VALUES (?, ?)', g.id, req.user.id);
  res.go('/guruhlar', req.tr('joined'));
});

// ---------- lessons (diary) ----------
const lessonListItem = (tr, l, showStudent) => `
<li><a href="/kundalik/${l.id}"><strong>${esc(l.topic)}</strong>
  <span class="muted">${fmtDate(l.lesson_date)}${l.class_name ? ' · ' + esc(l.class_name) : ''}${l.subject ? ' · ' + esc(l.subject) : ''}${
    showStudent ? ' · ' + esc(l.student_name) : ''
  }${l.obs_count ? ` · 🧑‍🏫 ${l.obs_count}` : ''}</span></a></li>`;

app.get('/kundalik', needUser, (req, res) => {
  const {tr, user} = req;
  let lessons;
  let studentId = user.id;
  if (user.role !== 'talaba') {
    const students = studentsOf(user);
    const requested = Number(req.query.talaba);
    const ids = requested ? students.filter((s) => s.id === requested).map((s) => s.id) : students.map((s) => s.id);
    studentId = requested || null;
    lessons = ids.length
      ? q.all(
          `SELECT l.*, u.name AS student_name, (SELECT COUNT(*) FROM observations o WHERE o.lesson_id = l.id) AS obs_count
           FROM lessons l JOIN users u ON u.id = l.student_id
           WHERE l.student_id IN (${ids.map(() => '?').join(',')}) ORDER BY l.lesson_date DESC, l.id DESC`,
          ...ids,
        )
      : [];
  } else {
    lessons = q.all(
      `SELECT l.*, (SELECT COUNT(*) FROM observations o WHERE o.lesson_id = l.id) AS obs_count
       FROM lessons l WHERE l.student_id = ? ORDER BY l.lesson_date DESC, l.id DESC`,
      user.id,
    );
  }
  const action = user.role === 'talaba' ? `<a class="btn primary" href="/kundalik/yangi"><span class="orb small">📝</span>${tr('newReflection')}</a>` : '';
  res.page(
    tr('diary'),
    `${pageHead(tr, '📖', 'diary', action)}
    <section class="panel">${
      lessons.length ? `<ul class="list">${lessons.map((l) => lessonListItem(tr, l, user.role !== 'talaba' && !studentId)).join('')}</ul>` : `<div class="empty">${tr('noLessons')}</div>`
    }</section>`,
  );
});

const lessonForm = (tr) => `
<form method="post" action="/kundalik" class="panel form">
  <div class="row">
    ${field(tr('lessonDate'), 'lesson_date', {type: 'date', value: new Date().toISOString().slice(0, 10), required: true})}
    ${field(tr('className'), 'class_name')}
    ${field(tr('subject'), 'subject')}
  </div>
  ${field(tr('topic'), 'topic', {required: true})}
  ${field(tr('situation'), 'situation', {rows: 5, required: true, hint: tr('situationHint')})}
  ${field(tr('evidence'), 'evidence', {rows: 4, hint: tr('evidenceHint')})}
  ${field(tr('analysis'), 'analysis', {rows: 5})}
  ${field(tr('nextStep'), 'next_step', {rows: 3})}
  <button class="btn primary">${tr('save')}</button>
</form>`;

app.get('/kundalik/yangi', needUser, (req, res) => {
  if (req.user.role !== 'talaba') return res.page(req.tr('newReflection'), `<div class="panel empty">${req.tr('onlyStudents')}</div>`, 403);
  res.page(req.tr('newReflection'), `${pageHead(req.tr, '📝', 'newReflection')}${lessonForm(req.tr)}`);
});

app.post('/kundalik', needUser, needRole('talaba'), (req, res) => {
  const b = req.body;
  const topic = clean(b.topic, 200);
  const situation = clean(b.situation);
  const date = clean(b.lesson_date, 10);
  if (!topic || !situation || !isDate(date)) return res.go('/kundalik/yangi', req.tr('fillAll'));
  const {lastInsertRowid} = q.run(
    `INSERT INTO lessons (student_id, lesson_date, class_name, subject, topic, situation, evidence, analysis, next_step)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    req.user.id,
    date,
    clean(b.class_name, 40),
    clean(b.subject, 80),
    topic,
    situation,
    clean(b.evidence),
    clean(b.analysis),
    clean(b.next_step),
  );
  res.go(`/kundalik/${lastInsertRowid}`, req.tr('saved'));
});

const loadLesson = (req, res) => {
  const l = q.get('SELECT l.*, u.name AS student_name FROM lessons l JOIN users u ON u.id = l.student_id WHERE l.id = ?', Number(req.params.id));
  if (!l) {
    res.page(req.tr('notFound'), `<div class="panel empty">${req.tr('notFound')}</div>`, 404);
    return null;
  }
  if (!canSeeStudent(req.user, l.student_id)) {
    res.page(req.tr('forbidden'), `<div class="panel empty">${req.tr('forbidden')}</div>`, 403);
    return null;
  }
  return l;
};

const obsHtml = (tr, o) => `
<article class="panel obs">
  <div class="q-label"><span class="orb">🧑‍🏫</span>${esc(o.author_name)} · <span class="muted">${fmtDate(o.created_at)}</span></div>
  ${o.observation ? `<h3>${tr('observation')}</h3>${para(o.observation)}` : ''}
  ${o.questions ? `<h3>${tr('questions')}</h3>${para(o.questions)}` : ''}
  ${o.recommendations ? `<h3>${tr('recommendations')}</h3>${para(o.recommendations)}` : ''}
</article>`;

app.get('/kundalik/:id', needUser, (req, res) => {
  const {tr, user} = req;
  const l = loadLesson(req, res);
  if (!l) return;
  const obs = q.all(
    'SELECT o.*, u.name AS author_name FROM observations o JOIN users u ON u.id = o.author_id WHERE o.lesson_id = ? ORDER BY o.id',
    l.id,
  );
  const canObserve = user.role !== 'talaba';
  res.page(
    l.topic,
    `<div class="page-head"><a class="link-arrow back" href="/kundalik"><span class="chev">‹</span> ${tr('back')}</a></div>
    <article class="panel lesson">
      <div class="meta">${fmtDate(l.lesson_date)}${l.class_name ? ' · ' + esc(l.class_name) : ''}${l.subject ? ' · ' + esc(l.subject) : ''} · ${esc(l.student_name)}</div>
      <h1>${esc(l.topic)}</h1>
      <h3>${tr('situation')}</h3>${para(l.situation)}
      ${l.evidence ? `<h3>${tr('evidence')}</h3>${para(l.evidence)}` : ''}
      ${l.analysis ? `<h3>${tr('analysis')}</h3>${para(l.analysis)}` : ''}
      ${l.next_step ? `<h3>${tr('nextStep')}</h3>${para(l.next_step)}` : ''}
      ${
        user.id === l.student_id
          ? `<form method="post" action="/kundalik/${l.id}/ochirish" onsubmit="return confirm('?')"><button class="link danger">${tr('delete')}</button></form>`
          : ''
      }
    </article>
    <h2 class="section-title"><span class="orb">🧑‍🏫</span>${tr('mentor')}</h2>
    ${obs.length ? obs.map((o) => obsHtml(tr, o)).join('') : `<div class="panel empty">${tr('noObservations')}</div>`}
    ${
      canObserve
        ? `<form method="post" action="/kundalik/${l.id}/kuzatuv" class="panel form">
            <h2>${tr('addObservation')}</h2>
            ${field(tr('observation'), 'observation', {rows: 4})}
            ${field(tr('questions'), 'questions', {rows: 3})}
            ${field(tr('recommendations'), 'recommendations', {rows: 3})}
            <button class="btn primary">${tr('save')}</button>
          </form>`
        : ''
    }`,
  );
});

app.post('/kundalik/:id/kuzatuv', needUser, needRole('mentor', 'rahbar'), (req, res) => {
  const l = loadLesson(req, res);
  if (!l) return;
  const o = clean(req.body.observation);
  const qs = clean(req.body.questions);
  const r = clean(req.body.recommendations);
  if (!o && !qs && !r) return res.go(`/kundalik/${l.id}`, req.tr('fillAll'));
  q.run('INSERT INTO observations (lesson_id, author_id, observation, questions, recommendations) VALUES (?, ?, ?, ?, ?)', l.id, req.user.id, o, qs, r);
  res.go(`/kundalik/${l.id}`, req.tr('saved'));
});

app.post('/kundalik/:id/ochirish', needUser, (req, res) => {
  const l = loadLesson(req, res);
  if (!l) return;
  if (l.student_id !== req.user.id) return res.go(`/kundalik/${l.id}`, req.tr('forbidden'));
  q.run('DELETE FROM lessons WHERE id = ?', l.id);
  res.go('/kundalik', req.tr('saved'));
});

// ---------- mentor observations ----------
app.get('/mentor', needUser, (req, res) => {
  const {tr, user} = req;
  if (user.role === 'talaba') {
    const obs = q.all(
      `SELECT o.*, u.name AS author_name, l.topic, l.id AS lesson_id, l.lesson_date
       FROM observations o JOIN lessons l ON l.id = o.lesson_id JOIN users u ON u.id = o.author_id
       WHERE l.student_id = ? ORDER BY o.id DESC`,
      user.id,
    );
    return res.page(
      tr('mentor'),
      `${pageHead(tr, '🧑‍🏫', 'mentor')}${
        obs.length
          ? obs
              .map(
                (o) => `<div class="obs-link"><a class="link-arrow" href="/kundalik/${o.lesson_id}">📖 ${esc(o.topic)} · ${fmtDate(o.lesson_date)} <span class="chev">›</span></a></div>${obsHtml(tr, o)}`,
              )
              .join('')
          : `<div class="panel empty">${tr('noObservations')}</div>`
      }`,
    );
  }
  const ids = studentsOf(user).map((s) => s.id);
  const lessons = ids.length
    ? q.all(
        `SELECT l.*, u.name AS student_name, (SELECT COUNT(*) FROM observations o WHERE o.lesson_id = l.id) AS obs_count
         FROM lessons l JOIN users u ON u.id = l.student_id
         WHERE l.student_id IN (${ids.map(() => '?').join(',')}) ORDER BY l.lesson_date DESC, l.id DESC`,
        ...ids,
      )
    : [];
  const waiting = lessons.filter((l) => !l.obs_count);
  const done = lessons.filter((l) => l.obs_count);
  const list = (arr) => (arr.length ? `<ul class="list">${arr.map((l) => lessonListItem(tr, l, true)).join('')}</ul>` : `<div class="empty">${tr('noLessons')}</div>`);
  res.page(
    tr('mentor'),
    `${pageHead(tr, '🧑‍🏫', 'mentor')}
    <section class="panel"><h2>${tr('awaiting')} <span class="badge">${waiting.length}</span></h2>${list(waiting)}</section>
    <section class="panel"><h2>${tr('reviewed')} <span class="badge">${done.length}</span></h2>${list(done)}</section>`,
  );
});

// ---------- practice days ----------
const studentOnly = (req, res, next) => {
  if (req.user.role !== 'talaba' && !req.query.talaba) {
    const students = studentsOf(req.user);
    const key = req.path.slice(1);
    return res.page(
      req.tr('student'),
      `<div class="page-head"><a class="link-arrow back" href="/"><span class="chev">‹</span> ${req.tr('back')}</a></div>
      <section class="panel"><h2>${req.tr('student')}</h2>${
        students.length
          ? `<ul class="list">${students.map((s) => `<li><a href="/${key}?talaba=${s.id}"><strong>${esc(s.name)}</strong><span class="muted">${esc(s.group_name)}</span></a></li>`).join('')}</ul>`
          : `<div class="empty">${req.tr('noMembers')}</div>`
      }</section>`,
    );
  }
  const sid = req.user.role === 'talaba' ? req.user.id : Number(req.query.talaba);
  if (!canSeeStudent(req.user, sid)) return res.page(req.tr('forbidden'), `<div class="panel empty">${req.tr('forbidden')}</div>`, 403);
  req.studentId = sid;
  req.studentName = q.get('SELECT name FROM users WHERE id = ?', sid)?.name;
  next();
};

app.get('/kunlar', needUser, studentOnly, (req, res) => {
  const {tr, user} = req;
  const days = q.all('SELECT * FROM practice_days WHERE student_id = ? ORDER BY day_date DESC, id DESC', req.studentId);
  const own = user.id === req.studentId;
  res.page(
    tr('days'),
    `${pageHead(tr, '📅', 'days', `<div class="stat"><strong>${days.length}</strong> ${tr('daysTotal')}${own ? '' : ' · ' + esc(req.studentName)}</div>`)}
    ${
      own
        ? `<form method="post" action="/kunlar" class="panel form">
            <h2>${tr('addDay')}</h2>
            ${field(tr('dayDate'), 'day_date', {type: 'date', value: new Date().toISOString().slice(0, 10), required: true})}
            ${field(tr('activities'), 'activities', {rows: 3, required: true})}
            ${field(tr('dayReflection'), 'reflection', {rows: 3})}
            <button class="btn primary">${tr('save')}</button>
          </form>`
        : ''
    }
    ${
      days.length
        ? `<div class="timeline">${days
            .map(
              (d) => `<article class="panel day"><div class="day-date">📅 ${fmtDate(d.day_date)}</div>
              <h3>${tr('activities')}</h3>${para(d.activities)}
              ${d.reflection ? `<h3>${tr('dayReflection')}</h3>${para(d.reflection)}` : ''}</article>`,
            )
            .join('')}</div>`
        : `<div class="panel empty">${tr('noDays')}</div>`
    }`,
  );
});

app.post('/kunlar', needUser, needRole('talaba'), (req, res) => {
  const date = clean(req.body.day_date, 10);
  const acts = clean(req.body.activities);
  if (!isDate(date) || !acts) return res.go('/kunlar', req.tr('fillAll'));
  q.run('INSERT INTO practice_days (student_id, day_date, activities, reflection) VALUES (?, ?, ?, ?)', req.user.id, date, acts, clean(req.body.reflection));
  res.go('/kunlar', req.tr('saved'));
});

// ---------- professional growth ----------
app.get('/osish', needUser, studentOnly, (req, res) => {
  const {tr, user} = req;
  const own = user.id === req.studentId;
  const recs = q.all(
    `SELECT o.*, u.name AS author_name, l.topic, l.id AS lesson_id, l.lesson_date
     FROM observations o JOIN lessons l ON l.id = o.lesson_id JOIN users u ON u.id = o.author_id
     WHERE l.student_id = ? ORDER BY o.id DESC`,
    req.studentId,
  );
  const notes = q.all('SELECT * FROM growth_notes WHERE student_id = ? ORDER BY id DESC', req.studentId);
  const notesFor = (oid) => notes.filter((n) => n.observation_id === oid);
  const body = recs.length
    ? recs
        .map(
          (o) => `<article class="panel growth">
        <a class="link-arrow" href="/kundalik/${o.lesson_id}">📖 ${esc(o.topic)} · ${fmtDate(o.lesson_date)} <span class="chev">›</span></a>
        <div class="q-label"><span class="orb small">🧑‍🏫</span>${esc(o.author_name)}</div>
        ${o.recommendations ? `<h3>${tr('recommendations')}</h3>${para(o.recommendations)}` : o.observation ? para(o.observation) : ''}
        ${notesFor(o.id)
          .map((n) => `<div class="note">✅ <span class="muted">${fmtDate(n.created_at)}</span>${para(n.change_note)}</div>`)
          .join('')}
        ${
          own
            ? `<form method="post" action="/osish" class="form inline">
                <input type="hidden" name="observation_id" value="${o.id}">
                ${field(tr('changeNote'), 'change_note', {rows: 2, required: true})}
                <button class="btn">${tr('save')}</button>
              </form>`
            : ''
        }
      </article>`,
        )
        .join('')
    : `<div class="panel empty">${tr('noGrowth')}</div>`;
  res.page(tr('growth'), `${pageHead(tr, '🧭', 'growth', own ? '' : `<div class="stat">${esc(req.studentName)}</div>`)}${body}`);
});

app.post('/osish', needUser, needRole('talaba'), (req, res) => {
  const note = clean(req.body.change_note);
  const oid = Number(req.body.observation_id);
  const ok = q.get(
    'SELECT 1 FROM observations o JOIN lessons l ON l.id = o.lesson_id WHERE o.id = ? AND l.student_id = ?',
    oid,
    req.user.id,
  );
  if (!note || !ok) return res.go('/osish', req.tr('fillAll'));
  q.run('INSERT INTO growth_notes (student_id, observation_id, change_note) VALUES (?, ?, ?)', req.user.id, oid, note);
  res.go('/osish', req.tr('saved'));
});

// ---------- e-portfolio ----------
app.get('/portfolio', needUser, studentOnly, (req, res) => {
  const {tr, user} = req;
  const own = user.id === req.studentId;
  const lessons = q.all('SELECT * FROM lessons WHERE student_id = ? ORDER BY lesson_date', req.studentId);
  const days = q.get('SELECT COUNT(*) AS n FROM practice_days WHERE student_id = ?', req.studentId).n;
  const notes = q.all('SELECT * FROM growth_notes WHERE student_id = ? ORDER BY id', req.studentId);
  const items = q.all('SELECT * FROM portfolio_items WHERE student_id = ? ORDER BY id DESC', req.studentId);
  res.page(
    tr('portfolio'),
    `${pageHead(tr, '🗂️', 'portfolio', `<button class="btn no-print" onclick="window.print()">🖨️ ${tr('print')}</button>`)}
    <section class="panel portfolio-head">
      <h2>${esc(req.studentName)}</h2>
      <div class="stats">
        <div><strong>${lessons.length}</strong><span>${tr('lessonsCount')}</span></div>
        <div><strong>${days}</strong><span>${tr('daysTotal')}</span></div>
        <div><strong>${notes.length}</strong><span>${tr('myNotes')}</span></div>
      </div>
    </section>
    <section class="panel"><h2>${tr('diary')}</h2>${
      lessons.length
        ? lessons
            .map(
              (l) => `<div class="pf-lesson"><h3>${fmtDate(l.lesson_date)} · ${esc(l.topic)}</h3>${para(l.situation)}${
                l.next_step ? `<p class="muted"><strong>${tr('nextStep')}</strong> ${esc(l.next_step)}</p>` : ''
              }</div>`,
            )
            .join('')
        : `<div class="empty">${tr('noLessons')}</div>`
    }</section>
    ${notes.length ? `<section class="panel"><h2>${tr('myNotes')}</h2>${notes.map((n) => `<div class="note">✅ ${para(n.change_note)}</div>`).join('')}</section>` : ''}
    <section class="panel"><h2>${tr('otherItems')}</h2>
      ${items.map((i) => `<div class="pf-item"><h3>${esc(i.title)}</h3>${para(i.body)}</div>`).join('') || `<div class="empty">—</div>`}
    </section>
    ${
      own
        ? `<form method="post" action="/portfolio" class="panel form no-print">
            <h2>${tr('addItem')}</h2>
            ${field(tr('title'), 'title', {required: true})}
            ${field(tr('body'), 'body', {rows: 4, required: true})}
            <button class="btn primary">${tr('save')}</button>
          </form>`
        : ''
    }`,
  );
});

app.post('/portfolio', needUser, needRole('talaba'), (req, res) => {
  const title = clean(req.body.title, 200);
  const body = clean(req.body.body);
  if (!title || !body) return res.go('/portfolio', req.tr('fillAll'));
  q.run('INSERT INTO portfolio_items (student_id, title, body) VALUES (?, ?, ?)', req.user.id, title, body);
  res.go('/portfolio', req.tr('saved'));
});

// ---------- 404 ----------
app.use((req, res) => res.page(req.tr('notFound'), `<div class="panel empty">${req.tr('notFound')}</div>`, 404));

// Sample lesson analysis shown without login.
const SAMPLE = {
  uz: {
    meta: '5-B sinf · Ona tili · 45 daqiqa',
    topic: 'Ot so\'z turkumi: birlik va ko\'plik',
    situation:
      'Darsning 15-daqiqasida juftlikda ishlash topshirig\'ini berdim. Orqa partadagi uchta o\'quvchi topshiriqni boshlamadi va o\'zaro boshqa mavzuda gaplashdi.\n\nUlardan biri "Nima qilish kerakligini tushunmadik" dedi.',
    evidence:
      '3 ta juftlikdan 2 tasi topshiriqni 7 daqiqada bajardi. Orqa partadagi juftlik 10 daqiqada faqat 1 ta misolni yozdi. Topshiriq faqat og\'zaki tushuntirilgan, doskaga yozilmagan edi.',
    analysis:
      'Muammo o\'quvchilarning intizomida emas, ko\'rsatmaning aniqligida bo\'ldi. Og\'zaki ko\'rsatma orqa partaga yaxshi eshitilmagan, namuna ko\'rsatilmagan.',
    next: 'Keyingi darsda topshiriqni doskaga yozaman va bitta misolni birga bajarib ko\'rsataman. Boshlagandan 2 daqiqa o\'tgach orqa partalarni aylanib chiqaman.',
    obs: 'Talaba vaziyatni aniq va xolis tasvirlagan, o\'quvchilarni ayblamagan. Dalil sifatida vaqt va natija ko\'rsatilgani yaxshi.',
    questions: 'Qolgan ikki juftlik topshiriqni qanday tushundi? Ular sizdan qanday ko\'rsatma oldi?',
    rec: 'Ko\'rsatma berishda "ayting – ko\'rsating – tekshiring" usulini sinab ko\'ring: ko\'rsatmani ayting, namunani ko\'rsating, bitta o\'quvchidan takrorlatib tekshiring.',
  },
  ru: {
    meta: '5-Б класс · Родной язык · 45 минут',
    topic: 'Имя существительное: единственное и множественное число',
    situation:
      'На 15-й минуте урока я дала задание для работы в парах. Трое учеников за задней партой не начали работу и разговаривали на другую тему.\n\nОдин из них сказал: «Мы не поняли, что нужно делать».',
    evidence:
      '2 пары из 3 выполнили задание за 7 минут. Пара за задней партой за 10 минут записала только 1 пример. Задание объяснялось только устно и не было записано на доске.',
    analysis:
      'Проблема была не в дисциплине, а в ясности инструкции. Устную инструкцию плохо слышно с задних парт, образец не был показан.',
    next: 'На следующем уроке запишу задание на доске и выполню один пример вместе с классом. Через 2 минуты после начала обойду задние парты.',
    obs: 'Студентка точно и объективно описала ситуацию, не обвиняя учеников. Хорошо, что в качестве фактов приведены время и результат.',
    questions: 'Как поняли задание остальные две пары? Какую инструкцию они получили?',
    rec: 'Попробуйте приём «скажи – покажи – проверь»: озвучьте инструкцию, покажите образец, попросите одного ученика повторить её.',
  },
};

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Pedagogik refleksiya: http://localhost:${port}`));

process.on('SIGTERM', () => {
  db.close();
  process.exit(0);
});

export {groupIdsOf};
