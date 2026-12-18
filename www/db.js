'use strict';
/* ---------- Βάση δεδομένων (SQLite, στον ιδιωτικό χώρο της εφαρμογής) ---------- */
const DATABASE = 'exoda';
const SCHEMA_VERSION = 2;

const DEFAULT_CATEGORIES = [
  ['supermarket', '🛒', 'Σούπερ μάρκετ'],
  ['food', '🍽️', 'Φαγητό έξω'],
  ['coffee', '☕', 'Καφές'],
  ['fuel', '⛽', 'Καύσιμα'],
  ['transport', '🚌', 'Μεταφορές'],
  ['home', '🏠', 'Σπίτι / Ενοίκιο'],
  ['bills', '💡', 'Λογαριασμοί'],
  ['health', '💊', 'Υγεία'],
  ['fun', '🎬', 'Διασκέδαση'],
  ['clothes', '👕', 'Ρούχα'],
  ['pet', '🐾', 'Κατοικίδιο'],
  ['education', '📚', 'Εκπαίδευση'],
  ['other', '📦', 'Άλλα'],
];
const DEFAULT_INCOME = [
  ['in-salary', '💼', 'Μισθός'],
  ['in-extra', '🧑‍💻', 'Έξτρα δουλειά'],
  ['in-rent', '🏘️', 'Ενοίκια'],
  ['in-gift', '🎁', 'Δώρα'],
  ['in-refund', '↩️', 'Επιστροφές'],
  ['in-other', '💶', 'Άλλα έσοδα'],
];
const defaultCategories = () => [
  ...DEFAULT_CATEGORIES.map(([id, icon, name], order) => ({ id, icon, name, order, hidden: false, kind: 'expense' })),
  ...DEFAULT_INCOME.map(([id, icon, name], i) => ({ id, icon, name, order: 100 + i, hidden: false, kind: 'income' })),
];

// Ο πίνακας expenses κρατάει όλες τις κινήσεις. Έσοδο ή έξοδο το λέει η κατηγορία (kind).
const SCHEMA = `
CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY NOT NULL,
  name       TEXT NOT NULL,
  icon       TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  hidden     INTEGER NOT NULL DEFAULT 0,
  kind       TEXT NOT NULL DEFAULT 'expense'
);
CREATE TABLE IF NOT EXISTS expenses (
  id           TEXT PRIMARY KEY NOT NULL,
  date         TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category_id  TEXT NOT NULL REFERENCES categories(id),
  note         TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS goals (
  id           TEXT PRIMARY KEY NOT NULL,
  name         TEXT NOT NULL,
  icon         TEXT NOT NULL,
  target_cents INTEGER NOT NULL DEFAULT 0,
  sort_order   INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS goal_moves (
  id           TEXT PRIMARY KEY NOT NULL,
  goal_id      TEXT NOT NULL REFERENCES goals(id),
  date         TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
  note         TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goal_moves_goal ON goal_moves(goal_id);`;

// ON CONFLICT ... DO UPDATE και όχι INSERT OR REPLACE, που θα έσβηνε πρώτα τη γραμμή.
const UPSERT = {
  categories: c => ({
    statement: `INSERT INTO categories (id, name, icon, sort_order, hidden, kind) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon,
      sort_order = excluded.sort_order, hidden = excluded.hidden, kind = excluded.kind`,
    values: [c.id, c.name, c.icon, c.order, c.hidden ? 1 : 0, c.kind === 'income' ? 'income' : 'expense'],
  }),
  expenses: e => ({
    statement: `INSERT INTO expenses (id, date, amount_cents, category_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET date = excluded.date, amount_cents = excluded.amount_cents,
      category_id = excluded.category_id, note = excluded.note`,
    values: [e.id, e.date, e.amountCents, e.categoryId, e.note, e.createdAt],
  }),
  goals: g => ({
    statement: `INSERT INTO goals (id, name, icon, target_cents, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon,
      target_cents = excluded.target_cents, sort_order = excluded.sort_order`,
    values: [g.id, g.name, g.icon, g.targetCents, g.order, g.createdAt],
  }),
  goal_moves: m => ({
    statement: `INSERT INTO goal_moves (id, goal_id, date, amount_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET date = excluded.date, amount_cents = excluded.amount_cents, note = excluded.note`,
    values: [m.id, m.goalId, m.date, m.amountCents, m.note, m.createdAt],
  }),
};
const TABLES = Object.keys(UPSERT);
const SET_META = (key, value) => ({
  statement: 'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  values: [key, String(value)],
});

const sqlite = () => window.Capacitor.Plugins.CapacitorSQLite;
const query = async (statement, values = []) =>
  (await sqlite().query({ database: DATABASE, statement, values })).values;
const run = ({ statement, values }) => sqlite().run({ database: DATABASE, statement, values });
// Όλες οι εντολές σε μία συναλλαγή: ή γράφονται όλες ή καμία.
const runAll = set => sqlite().executeSet({ database: DATABASE, set, transaction: true });
const metaValue = async key => (await query('SELECT value FROM meta WHERE key = ?', [key]))[0]?.value;

async function openDb() {
  try {
    await sqlite().createConnection({
      database: DATABASE, version: 1, encrypted: false, mode: 'no-encryption', readonly: false,
    });
  } catch (error) {
    // Μετά από επαναφόρτωση της σελίδας η σύνδεση υπάρχει ήδη.
    if (!/already exists/i.test(error?.message)) throw error;
  }
  await sqlite().open({ database: DATABASE });
  await sqlite().execute({ database: DATABASE, statements: SCHEMA });

  if (!(await metaValue('seeded'))) {
    // Πρώτο άνοιγμα: ο πίνακας categories μόλις φτιάχτηκε, με τη στήλη kind.
    await runAll([...defaultCategories().map(UPSERT.categories), SET_META('seeded', 1), SET_META('schema', SCHEMA_VERSION)]);
  } else if (Number(await metaValue('schema') || 1) < 2) {
    // Αναβάθμιση από την 1η έκδοση: έσοδα (στήλη kind) και οι βασικές κατηγορίες εσόδων.
    // Τα υπάρχοντα έξοδα και οι κατηγορίες μένουν ως έχουν.
    try {
      await sqlite().execute({ database: DATABASE, statements: "ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT 'expense';" });
    } catch (error) {
      // Αν η στήλη μπήκε σε προηγούμενη προσπάθεια που δεν ολοκληρώθηκε, συνεχίζουμε.
      if (!/duplicate column/i.test(error?.message)) throw error;
    }
    await runAll([
      ...defaultCategories().filter(c => c.kind === 'income').map(c => ({
        ...UPSERT.categories(c),
        statement: UPSERT.categories(c).statement.replace(/ON CONFLICT[\s\S]*$/, 'ON CONFLICT(id) DO NOTHING'),
      })),
      SET_META('schema', SCHEMA_VERSION),
    ]);
  }
}

async function loadAll() {
  const categories = await query(`SELECT id, name, icon, sort_order AS "order", hidden, kind
    FROM categories ORDER BY sort_order`);
  const entries = await query(`SELECT id, date, amount_cents AS amountCents, category_id AS categoryId,
    note, created_at AS createdAt FROM expenses`);
  const goals = await query(`SELECT id, name, icon, target_cents AS targetCents, sort_order AS "order",
    created_at AS createdAt FROM goals ORDER BY sort_order`);
  const moves = await query(`SELECT id, goal_id AS goalId, date, amount_cents AS amountCents, note,
    created_at AS createdAt FROM goal_moves`);
  const backup = await metaValue('lastBackup');
  return {
    categories: categories.map(c => ({ ...c, hidden: Boolean(c.hidden), kind: c.kind === 'income' ? 'income' : 'expense' })),
    entries,
    goals,
    moves,
    lastBackup: backup ? Number(backup) : null,
  };
}

const put = (table, row) => run(UPSERT[table](row));
function remove(table, id) {
  if (!TABLES.includes(table)) throw new Error(`Άγνωστος πίνακας ${table}`);
  return run({ statement: `DELETE FROM ${table} WHERE id = ?`, values: [id] });
}
const removeGoal = id => runAll([
  { statement: 'DELETE FROM goal_moves WHERE goal_id = ?', values: [id] },
  { statement: 'DELETE FROM goals WHERE id = ?', values: [id] },
]);
const setLastBackup = time => run(SET_META('lastBackup', time));
const replaceAll = backup => runAll([
  { statement: 'DELETE FROM goal_moves', values: [] },
  { statement: 'DELETE FROM goals', values: [] },
  { statement: 'DELETE FROM expenses', values: [] },
  { statement: 'DELETE FROM categories', values: [] },
  ...backup.categories.map(UPSERT.categories),
  ...backup.entries.map(UPSERT.expenses),
  ...backup.goals.map(UPSERT.goals),
  ...backup.moves.map(UPSERT.goal_moves),
]);
