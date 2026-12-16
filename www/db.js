'use strict';
/* ---------- Βάση δεδομένων (SQLite, στον ιδιωτικό χώρο της εφαρμογής) ---------- */
const DATABASE = 'exoda';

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

const SCHEMA = `
CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY NOT NULL,
  name       TEXT NOT NULL,
  icon       TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  hidden     INTEGER NOT NULL DEFAULT 0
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
);`;

// ON CONFLICT ... DO UPDATE και όχι INSERT OR REPLACE, που θα έσβηνε πρώτα τη γραμμή.
const UPSERT = {
  categories: c => ({
    statement: `INSERT INTO categories (id, name, icon, sort_order, hidden) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon,
      sort_order = excluded.sort_order, hidden = excluded.hidden`,
    values: [c.id, c.name, c.icon, c.order, c.hidden ? 1 : 0],
  }),
  expenses: e => ({
    statement: `INSERT INTO expenses (id, date, amount_cents, category_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET date = excluded.date, amount_cents = excluded.amount_cents,
      category_id = excluded.category_id, note = excluded.note`,
    values: [e.id, e.date, e.amountCents, e.categoryId, e.note, e.createdAt],
  }),
};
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
  if (!(await query("SELECT value FROM meta WHERE key = 'seeded'")).length) {
    await runAll([
      ...DEFAULT_CATEGORIES.map(([id, icon, name], order) =>
        UPSERT.categories({ id, icon, name, order, hidden: false })),
      SET_META('seeded', 1),
    ]);
  }
}

async function loadAll() {
  const categories = await query('SELECT id, name, icon, sort_order AS "order", hidden FROM categories ORDER BY sort_order');
  const expenses = await query(`SELECT id, date, amount_cents AS amountCents, category_id AS categoryId,
    note, created_at AS createdAt FROM expenses`);
  const backup = await query("SELECT value FROM meta WHERE key = 'lastBackup'");
  return {
    categories: categories.map(c => ({ ...c, hidden: Boolean(c.hidden) })),
    expenses,
    lastBackup: backup.length ? Number(backup[0].value) : null,
  };
}

const put = (table, row) => run(UPSERT[table](row));
const remove = (table, id) =>
  run({ statement: `DELETE FROM ${table === 'categories' ? 'categories' : 'expenses'} WHERE id = ?`, values: [id] });
const setLastBackup = time => run(SET_META('lastBackup', time));
const replaceAll = backup => runAll([
  { statement: 'DELETE FROM expenses', values: [] },
  { statement: 'DELETE FROM categories', values: [] },
  ...backup.categories.map(UPSERT.categories),
  ...backup.expenses.map(UPSERT.expenses),
]);
