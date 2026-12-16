'use strict';

/* ---------- Βάση δεδομένων (IndexedDB) ---------- */
const DB_NAME = 'exoda';
const DB_VERSION = 1;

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

let db;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const cats = req.result.createObjectStore('categories', { keyPath: 'id' });
      req.result.createObjectStore('expenses', { keyPath: 'id' });
      req.result.createObjectStore('meta');
      DEFAULT_CATEGORIES.forEach(([id, icon, name], order) =>
        cats.put({ id, icon, name, order, hidden: false }));
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Τρέχει το work σε μία συναλλαγή και ολοκληρώνεται μόνο αφού γραφτούν τα δεδομένα.
function tx(stores, mode, work) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const result = work(t);
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

const getAll = store => tx([store], 'readonly', t => t.objectStore(store).getAll());
const put = (store, value) => tx([store], 'readwrite', t => { t.objectStore(store).put(value); });
const remove = (store, key) => tx([store], 'readwrite', t => { t.objectStore(store).delete(key); });

/* ---------- Βοηθητικά ---------- */
const $ = id => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

const money = new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' });
const fmt = cents => money.format(cents / 100);

// Δέχεται 12,50 / 12.50 / 1.234,56 και επιστρέφει λεπτά, ή null.
function parseAmount(text) {
  let s = text.replace(/[\s€]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const cents = Math.round(Number(s) * 100);
  return cents > 0 && cents <= 1e11 ? cents : null;
}

const amountText = cents => (cents / 100).toFixed(2).replace('.', ',');

// Ημερομηνίες ως τοπικό 'YYYY-MM-DD' (όχι UTC, για να μην αλλάζει η μέρα τα μεσάνυχτα).
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
const today = () => iso(new Date());
const addDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = fromIso(s.slice(0, 7)); d.setMonth(d.getMonth() + n); return iso(d); };
const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(fromIso(s)) === s;

const dayLong = new Intl.DateTimeFormat('el-GR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dayShort = new Intl.DateTimeFormat('el-GR', { weekday: 'short', day: 'numeric', month: 'short' });
const monthLong = new Intl.DateTimeFormat('el-GR', { month: 'long', year: 'numeric' });

const sum = list => list.reduce((total, e) => total + e.amountCents, 0);

/* ---------- Κατάσταση ---------- */
const state = {
  categories: [],
  expenses: [],
  lastBackup: null,
  view: 'add',
  mode: 'month',
  date: today(),
  filter: null,
  pickedDay: null,
  addCategory: null,
  addDateTouched: false,
  editing: null,
  editingCategory: null,
};

async function load() {
  state.categories = (await getAll('categories')).sort((a, b) => a.order - b.order);
  state.expenses = await getAll('expenses');
  state.lastBackup = await tx(['meta'], 'readonly', t => t.objectStore('meta').get('lastBackup'));
}

const category = id => state.categories.find(c => c.id === id) || { id, icon: '❔', name: 'Άγνωστη' };

async function refresh() {
  await load();
  render();
}

/* ---------- Ειδοποιήσεις ---------- */
let toastTimer;
function toast(text, actionLabel, action, type = 'success') {
  const box = $('toast');
  $('toast-text').textContent = text;
  const button = $('toast-action');
  button.hidden = !action;
  button.textContent = actionLabel || '';
  button.onclick = () => { box.hidden = true; action(); };
  box.dataset.type = type;
  box.hidden = true;
  void box.offsetWidth; // ξαναξεκινά το animation
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

function ask({ title, text, ok, danger = false, cancel = true }) {
  const dialog = $('ask-dialog');
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-ok').textContent = ok;
  $('ask-ok').className = `btn ${danger ? 'danger-solid' : 'primary'}`;
  $('ask-cancel').hidden = !cancel;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve =>
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true }));
}

function markInvalid(id) {
  const field = $(id);
  field.classList.remove('shake');
  void field.offsetWidth;
  field.classList.add('invalid', 'shake');
  navigator.vibrate?.(40);
}
const clearInvalid = id => $(id).classList.remove('invalid', 'shake');

/* ---------- Νέο έξοδο ---------- */
function renderAdd() {
  const visible = state.categories.filter(c => !c.hidden);
  if (!visible.some(c => c.id === state.addCategory)) state.addCategory = null;
  $('add-categories').replaceChildren(...visible.map(c =>
    el('button', {
      type: 'button',
      className: 'chip',
      role: 'radio',
      'aria-checked': String(c.id === state.addCategory),
      onclick: () => { state.addCategory = c.id; clearInvalid('category-field'); renderAdd(); },
    }, el('span', { className: 'tile' }, c.icon), c.name)));
  syncDateButtons();
  $('today-total').textContent = `Σήμερα: ${fmt(sum(state.expenses.filter(e => e.date === today())))}`;
}

async function saveNew(event) {
  event.preventDefault();
  const cents = parseAmount($('add-amount').value);
  const date = $('add-date').value;
  if (!cents) markInvalid('amount-field');
  if (!state.addCategory) markInvalid('category-field');
  if (!cents || !state.addCategory) {
    $(cents ? 'category-field' : 'amount-field').scrollIntoView({ block: 'nearest' });
    if (!cents && state.addCategory) $('add-amount').focus();
    return;
  }
  if (!isDate(date)) { toast('Διάλεξε ημερομηνία', null, null, 'error'); return; }

  const expense = {
    id: crypto.randomUUID(),
    date,
    amountCents: cents,
    categoryId: state.addCategory,
    note: $('add-note').value.trim(),
    createdAt: Date.now(),
  };
  // Καθαρίζουμε αμέσως τη φόρμα, ώστε δεύτερο πάτημα να μη γράψει διπλή εγγραφή.
  $('add-amount').value = '';
  $('add-note').value = '';
  const categoryId = state.addCategory;
  state.addCategory = null;
  try {
    await put('expenses', expense);
  } catch (error) {
    $('add-amount').value = amountText(cents);
    $('add-note').value = expense.note;
    state.addCategory = categoryId;
    renderAdd();
    toast('Δεν αποθηκεύτηκε. Έλεγξε τον χώρο του κινητού.', null, null, 'error');
    return;
  }
  document.activeElement.blur();
  setAddDate(today(), false);
  await refresh();
  toast(`Αποθηκεύτηκε: ${fmt(cents)} · ${category(categoryId).name}`, 'Αναίρεση', async () => {
    await remove('expenses', expense.id);
    await refresh();
  });
}

function setAddDate(value, touched) {
  $('add-date').value = value;
  state.addDateTouched = touched;
  syncDateButtons();
}

function syncDateButtons() {
  const value = $('add-date').value;
  $('add-today').setAttribute('aria-pressed', String(value === today()));
  $('add-yesterday').setAttribute('aria-pressed', String(value === addDays(today(), -1)));
}

/* ---------- Πίνακας ---------- */
function periodExpenses() {
  const prefix = state.mode === 'month' ? state.date.slice(0, 7) : state.date;
  return state.expenses.filter(e => e.date.startsWith(prefix));
}

function renderDash() {
  const isMonth = state.mode === 'month';
  const list = periodExpenses();
  const total = sum(list);

  document.querySelectorAll('[data-mode]').forEach(b =>
    b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  $('period-text').textContent = (isMonth ? monthLong : dayLong).format(fromIso(state.date));
  const picker = $('period-picker');
  picker.type = isMonth ? 'month' : 'date';
  picker.value = isMonth ? state.date.slice(0, 7) : state.date;

  $('total').textContent = fmt(total);
  $('total-sub').textContent = list.length === 1 ? '1 εγγραφή' : `${list.length} εγγραφές`;

  renderCategories(list, total);
  $('days-card').hidden = !isMonth || !list.length;
  if (isMonth && list.length) renderDays(list);
  renderLines(list);
}

function percentages(values, total) {
  const result = values.map(v => Math.floor((v * 100) / total));
  const left = 100 - result.reduce((a, b) => a + b, 0);
  values.map((v, i) => [(v * 100) % total, i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, left)
    .forEach(([, i]) => { result[i] += 1; });
  return result;
}

function renderCategories(list, total) {
  const totals = new Map();
  for (const e of list) totals.set(e.categoryId, (totals.get(e.categoryId) || 0) + e.amountCents);
  if (!totals.has(state.filter)) state.filter = null;
  const rows = [...totals].sort((a, b) => b[1] - a[1]);
  const max = rows.length ? rows[0][1] : 0;

  $('cat-card').hidden = !rows.length;
  const shares = rows.length ? percentages(rows.map(r => r[1]), total) : [];
  $('by-category').replaceChildren(...rows.map(([id, cents], i) => {
    const c = category(id);
    const fill = el('span', { className: 'bar-fill' });
    fill.style.width = `${(cents / max) * 100}%`;
    return el('button', {
      type: 'button',
      className: 'bar-row',
      'aria-pressed': String(state.filter === id),
      onclick: () => { state.filter = state.filter === id ? null : id; renderDash(); },
    },
    el('span', { className: 'tile' }, c.icon),
    el('span', { className: 'bar-body' },
      el('span', { className: 'bar-top' },
        el('span', {}, c.name),
        el('span', { className: 'value' }, `${fmt(cents)} `, el('small', {}, `${shares[i] || '<1'}%`))),
      el('span', { className: 'bar-track' }, fill)));
  }));
}

function renderDays(list) {
  const month = state.date.slice(0, 7);
  const first = fromIso(month);
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  // Με φίλτρο κατηγορίας, το διάγραμμα δείχνει μόνο αυτήν.
  const shown = state.filter ? list.filter(e => e.categoryId === state.filter) : list;
  const totals = new Array(days).fill(0);
  for (const e of shown) totals[Number(e.date.slice(8)) - 1] += e.amountCents;
  const max = Math.max(...totals);
  if (!state.pickedDay || !state.pickedDay.startsWith(month)) state.pickedDay = null;

  const columns = totals.map((cents, i) => {
    const date = `${month}-${pad(i + 1)}`;
    const bar = el('span');
    bar.style.height = cents ? `${Math.max((cents / max) * 100, 2)}%` : '0';
    return el('button', {
      type: 'button',
      className: 'column',
      'aria-label': `${dayShort.format(fromIso(date))}: ${fmt(cents)}`,
      'aria-pressed': String(state.pickedDay === date),
      onclick: () => { state.pickedDay = date; renderDash(); },
    }, bar);
  });
  $('by-day').replaceChildren(
    el('div', { className: 'plot-max' }, `μέγιστο ${fmt(max)}`),
    el('div', { className: 'columns' }, ...columns),
    el('div', { className: 'axis', 'aria-hidden': 'true' },
      ...totals.map((_, i) => el('span', {}, i === 0 || (i + 1) % 5 === 0 ? String(i + 1) : ''))));

  const readout = $('day-readout');
  if (state.pickedDay) {
    const cents = totals[Number(state.pickedDay.slice(8)) - 1];
    readout.replaceChildren(
      el('strong', {}, `${dayShort.format(fromIso(state.pickedDay))}: ${fmt(cents)}`),
      el('button', {
        type: 'button',
        className: 'btn',
        onclick: () => { state.mode = 'day'; state.date = state.pickedDay; renderDash(); scrollTo(0, 0); },
      }, 'Δες την ημέρα'));
  } else {
    readout.replaceChildren(el('span', { className: 'muted' }, 'Πάτησε μια μπάρα για λεπτομέρειες'));
  }
}

function renderLines(list) {
  const clear = $('clear-filter');
  clear.hidden = !state.filter;
  if (state.filter) clear.textContent = `${category(state.filter).name} ✕`;

  const shown = (state.filter ? list.filter(e => e.categoryId === state.filter) : list)
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  if (!shown.length) {
    $('lines').replaceChildren(el('p', { className: 'muted' }, 'Δεν υπάρχουν έξοδα σε αυτή την περίοδο.'));
    return;
  }
  const nodes = [];
  let date;
  for (const e of shown) {
    if (e.date !== date) {
      date = e.date;
      nodes.push(el('div', { className: 'group-head' },
        el('span', {}, dayShort.format(fromIso(date))),
        el('span', {}, fmt(sum(shown.filter(x => x.date === date))))));
    }
    const c = category(e.categoryId);
    nodes.push(el('button', { type: 'button', className: 'line', onclick: () => openExpense(e) },
      el('span', { className: 'tile' }, c.icon),
      el('span', { className: 'what' }, c.name, el('small', {}, e.note)),
      el('span', { className: 'value' }, fmt(e.amountCents))));
  }
  $('lines').replaceChildren(...nodes);
}

function step(direction) {
  state.date = state.mode === 'month' ? addMonths(state.date, direction) : addDays(state.date, direction);
  state.filter = null;
  renderDash();
}

/* ---------- Επεξεργασία εξόδου ---------- */
function openExpense(expense) {
  state.editing = expense;
  $('edit-amount').value = amountText(expense.amountCents);
  $('edit-category').replaceChildren(...state.categories
    .filter(c => !c.hidden || c.id === expense.categoryId)
    .map(c => el('option', { value: c.id }, `${c.icon} ${c.name}`)));
  $('edit-category').value = expense.categoryId;
  $('edit-date').value = expense.date;
  $('edit-note').value = expense.note;
  $('edit-error').textContent = '';
  $('expense-dialog').showModal();
}

async function saveExpense(event) {
  event.preventDefault();
  const cents = parseAmount($('edit-amount').value);
  const date = $('edit-date').value;
  if (!cents) { $('edit-error').textContent = 'Γράψε ένα έγκυρο ποσό, π.χ. 12,50'; return; }
  if (!isDate(date)) { $('edit-error').textContent = 'Διάλεξε ημερομηνία'; return; }
  await put('expenses', {
    ...state.editing,
    amountCents: cents,
    date,
    categoryId: $('edit-category').value,
    note: $('edit-note').value.trim(),
  });
  $('expense-dialog').close();
  await refresh();
}

async function deleteExpense() {
  const expense = state.editing;
  await remove('expenses', expense.id);
  $('expense-dialog').close();
  await refresh();
  toast(`Διαγράφηκε: ${fmt(expense.amountCents)}`, 'Αναίρεση', async () => {
    await put('expenses', expense);
    await refresh();
  });
}

/* ---------- Κατηγορίες ---------- */
function renderSettings() {
  const item = (c, action, onclick) => el('li', {},
    el('button', { type: 'button', className: 'item', onclick },
      el('span', { className: 'tile' }, c.icon),
      el('span', { className: 'grow' }, c.name),
      el('span', { className: 'muted' }, action)));
  $('category-list').replaceChildren(...state.categories.filter(c => !c.hidden)
    .map(c => item(c, 'Αλλαγή', () => openCategory(c))));
  const hidden = state.categories.filter(c => c.hidden);
  $('hidden-wrap').hidden = !hidden.length;
  $('hidden-list').replaceChildren(...hidden.map(c => item(c, 'Επαναφορά', async () => {
    await put('categories', { ...c, hidden: false });
    await refresh();
  })));

  $('backup-status').textContent = state.lastBackup
    ? `Τελευταίο αντίγραφο: ${dayLong.format(new Date(state.lastBackup))}`
    : 'Δεν έχεις κρατήσει ακόμα αντίγραφο.';
}

function openCategory(c) {
  state.editingCategory = c;
  $('category-title').textContent = c ? 'Αλλαγή κατηγορίας' : 'Νέα κατηγορία';
  $('cat-name').value = c ? c.name : '';
  $('cat-icon').value = c ? c.icon : '🏷️';
  $('cat-delete').hidden = !c;
  $('cat-error').textContent = '';
  $('category-dialog').showModal();
}

async function saveCategory(event) {
  event.preventDefault();
  const current = state.editingCategory;
  const name = $('cat-name').value.trim();
  const icon = $('cat-icon').value.trim() || '🏷️';
  if (!name) { $('cat-error').textContent = 'Γράψε ένα όνομα'; return; }
  const key = s => s.toLocaleLowerCase('el').normalize('NFD').replace(/\p{M}/gu, '');
  if (state.categories.some(c => c.id !== current?.id && key(c.name) === key(name))) {
    $('cat-error').textContent = 'Υπάρχει ήδη κατηγορία με αυτό το όνομα (ίσως στις κρυφές)';
    return;
  }
  const order = Math.max(-1, ...state.categories.map(c => c.order)) + 1;
  await put('categories', { id: crypto.randomUUID(), order, hidden: false, ...current, name, icon });
  $('category-dialog').close();
  await refresh();
}

// Αν η κατηγορία έχει έξοδα, κρύβεται αντί να σβηστεί, για να μείνει το ιστορικό.
async function deleteCategory() {
  const c = state.editingCategory;
  const used = state.expenses.some(e => e.categoryId === c.id);
  const confirmed = await ask(used
    ? { title: `Απόκρυψη «${c.name}»;`, text: 'Έχει έξοδα, οπότε θα κρυφτεί. Τα έξοδα μένουν.', ok: 'Απόκρυψη' }
    : { title: `Διαγραφή «${c.name}»;`, text: 'Η κατηγορία δεν έχει έξοδα.', ok: 'Διαγραφή', danger: true });
  if (!confirmed) return;
  if (used) await put('categories', { ...c, hidden: true });
  else await remove('categories', c.id);
  $('category-dialog').close();
  await refresh();
}

/* ---------- Αντίγραφο ασφαλείας ---------- */
async function exportBackup() {
  const backup = {
    app: 'exoda',
    version: 1,
    exportedAt: new Date().toISOString(),
    categories: state.categories,
    expenses: state.expenses,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: `exoda-backup-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  await tx(['meta'], 'readwrite', t => { t.objectStore('meta').put(Date.now(), 'lastBackup'); });
  await refresh();
  toast('Το αρχείο στάλθηκε στις Λήψεις');
}

// Ελέγχει το αρχείο πριν αγγίξουμε τη βάση και κρατάει μόνο τα γνωστά πεδία.
function readBackup(data) {
  const fail = () => { throw new Error('invalid'); };
  const text = v => (typeof v === 'string' ? v : fail());
  if (data?.app !== 'exoda' || data.version !== 1 ||
      !Array.isArray(data.categories) || !Array.isArray(data.expenses)) fail();
  const categories = data.categories.map((c, i) => ({
    id: text(c.id),
    name: text(c.name),
    icon: text(c.icon),
    order: Number.isFinite(c.order) ? c.order : i,
    hidden: c.hidden === true,
  }));
  const ids = new Set(categories.map(c => c.id));
  const expenses = data.expenses.map(e => {
    if (!isDate(e.date) || !Number.isSafeInteger(e.amountCents) || e.amountCents <= 0 || !ids.has(e.categoryId)) fail();
    return {
      id: text(e.id),
      date: e.date,
      amountCents: e.amountCents,
      categoryId: e.categoryId,
      note: text(e.note),
      createdAt: Number.isFinite(e.createdAt) ? e.createdAt : 0,
    };
  });
  return { categories, expenses };
}

async function importBackup(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  let backup;
  try {
    backup = readBackup(JSON.parse(await file.text()));
  } catch {
    await ask({ title: 'Μη έγκυρο αρχείο', text: 'Δεν είναι αντίγραφο αυτής της εφαρμογής.', ok: 'Εντάξει', cancel: false });
    return;
  }
  const replace = await ask({
    title: 'Αντικατάσταση δεδομένων;',
    text: `Όλα τα τωρινά (${state.expenses.length} έξοδα) θα αντικατασταθούν με τα ${backup.expenses.length} του αρχείου.`,
    ok: 'Αντικατάσταση',
    danger: true,
  });
  if (!replace) return;
  // Μία συναλλαγή: ή γράφονται όλα ή τίποτα.
  await tx(['categories', 'expenses'], 'readwrite', t => {
    for (const name of ['categories', 'expenses']) {
      const store = t.objectStore(name);
      store.clear();
      backup[name].forEach(row => store.put(row));
    }
  });
  await refresh();
  toast(`Επαναφέρθηκαν ${backup.expenses.length} έξοδα`);
}

/* ---------- Εκκίνηση ---------- */
function render() {
  for (const name of ['add', 'dash', 'settings']) $(`view-${name}`).hidden = state.view !== name;
  document.querySelectorAll('[data-view]').forEach(b => {
    if (b.dataset.view === state.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (state.view === 'add') renderAdd();
  if (state.view === 'dash') renderDash();
  if (state.view === 'settings') renderSettings();
}

function bind() {
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
    state.view = b.dataset.view;
    render();
    scrollTo(0, 0);
  }));
  document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    const next = b.dataset.mode;
    if (next === state.mode) return;
    // Από τον τρέχοντα μήνα στην ημέρα: πήγαινε στο σήμερα, όχι στην 1η του μήνα.
    if (next === 'day') {
      state.date = state.pickedDay?.startsWith(state.date.slice(0, 7)) ? state.pickedDay
        : today().startsWith(state.date.slice(0, 7)) ? today() : `${state.date.slice(0, 7)}-01`;
    }
    state.mode = next;
    state.filter = null;
    renderDash();
  }));
  document.querySelectorAll('[data-close]').forEach(b =>
    b.addEventListener('click', () => b.closest('dialog').close()));

  $('add-form').addEventListener('submit', saveNew);
  $('add-date').addEventListener('change', () => { state.addDateTouched = true; syncDateButtons(); });
  $('add-amount').addEventListener('input', () => clearInvalid('amount-field'));
  $('add-today').addEventListener('click', () => setAddDate(today(), false));
  $('add-yesterday').addEventListener('click', () => setAddDate(addDays(today(), -1), true));

  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('period-picker').addEventListener('click', event => {
    try { event.target.showPicker(); } catch { /* ο browser ανοίγει τον επιλογέα μόνος του */ }
  });
  $('period-picker').addEventListener('change', event => {
    const value = event.target.value;
    if (!value) return;
    state.date = state.mode === 'month' ? `${value}-01` : value;
    state.filter = null;
    renderDash();
  });
  $('clear-filter').addEventListener('click', () => { state.filter = null; renderDash(); });

  $('expense-form').addEventListener('submit', saveExpense);
  $('edit-delete').addEventListener('click', deleteExpense);

  $('new-category').addEventListener('click', () => openCategory(null));
  $('category-form').addEventListener('submit', saveCategory);
  $('cat-delete').addEventListener('click', deleteCategory);
  $('emoji-row').replaceChildren(...['🏷️', '🎁', '✈️', '🏋️', '📱', '🚗', '🔧', '💇', '🍺', '🥖', '🎮', '👶'].map(e =>
    el('button', { type: 'button', onclick: () => { $('cat-icon').value = e; } }, e)));

  $('export').addEventListener('click', exportBackup);
  $('import').addEventListener('change', importBackup);

  // Η εφαρμογή μένει ανοιχτή στο κινητό: ενημέρωσε το «σήμερα» όταν επιστρέφεις.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (!state.addDateTouched) $('add-date').value = today();
    syncDateButtons();
    render();
  });
}

async function start() {
  db = await openDb();
  await load();
  bind();
  setAddDate(today(), false);
  render();

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  // Ζητάμε από τον browser να μη σβήνει τη βάση αν γεμίσει ο χώρος.
  const persisted = await navigator.storage?.persist?.();
  $('storage-info').textContent = persisted
    ? 'Μόνιμη αποθήκευση: ενεργή.'
    : 'Μόνιμη αποθήκευση: όχι ακόμα. Εγκατέστησε την εφαρμογή και κράτα αντίγραφα.';
}

start().catch(error => {
  console.error(error);
  document.querySelector('main').textContent = 'Η εφαρμογή δεν μπόρεσε να ανοίξει τη βάση δεδομένων.';
});
