import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// DATA_DIR lets hosting (e.g. a Railway volume) keep the database between deploys.
const dir = process.env.DATA_DIR || path.join(import.meta.dirname, 'data');
fs.mkdirSync(dir, {recursive: true});

export const db = new DatabaseSync(path.join(dir, 'refleksiya.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('rahbar','talaba','mentor')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  school TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL UNIQUE,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS memberships (
  group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id)
);
CREATE TABLE IF NOT EXISTS lessons (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_date TEXT NOT NULL,
  class_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL,
  situation TEXT NOT NULL,
  evidence TEXT NOT NULL DEFAULT '',
  analysis TEXT NOT NULL DEFAULT '',
  next_step TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY,
  lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  observation TEXT NOT NULL DEFAULT '',
  questions TEXT NOT NULL DEFAULT '',
  recommendations TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS practice_days (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_date TEXT NOT NULL,
  activities TEXT NOT NULL,
  reflection TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS growth_notes (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  observation_id INTEGER REFERENCES observations(id) ON DELETE SET NULL,
  change_note TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS portfolio_items (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export const q = {
  get: (sql, ...p) => db.prepare(sql).get(...p),
  all: (sql, ...p) => db.prepare(sql).all(...p),
  run: (sql, ...p) => db.prepare(sql).run(...p),
};

// Group ids a user belongs to (as owner or member).
export const groupIdsOf = (userId) =>
  q
    .all(
      `SELECT id FROM groups WHERE owner_id = ?
       UNION SELECT group_id FROM memberships WHERE user_id = ?`,
      userId,
      userId,
    )
    .map((r) => r.id);

// Can `viewer` see the work of student `studentId`?
export const canSeeStudent = (viewer, studentId) => {
  if (viewer.id === studentId) return true;
  if (viewer.role === 'talaba') return false;
  const row = q.get(
    `SELECT 1 FROM memberships m
     WHERE m.user_id = ? AND m.group_id IN (
       SELECT id FROM groups WHERE owner_id = ?
       UNION SELECT group_id FROM memberships WHERE user_id = ?)`,
    studentId,
    viewer.id,
    viewer.id,
  );
  return Boolean(row);
};

// Students visible to a mentor or rahbar.
export const studentsOf = (viewer) =>
  q.all(
    `SELECT DISTINCT u.id, u.name, g.name AS group_name
     FROM memberships m
     JOIN users u ON u.id = m.user_id AND u.role = 'talaba'
     JOIN groups g ON g.id = m.group_id
     WHERE m.group_id IN (
       SELECT id FROM groups WHERE owner_id = ?
       UNION SELECT group_id FROM memberships WHERE user_id = ?)
     ORDER BY u.name`,
    viewer.id,
    viewer.id,
  );
