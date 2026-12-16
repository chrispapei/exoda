# Έξοδα — expense tracker (PWA)

Data is stored only on the phone (IndexedDB). The hosted files are just the app code.

## Put it on your Android phone (GitHub Pages)
1. Create a public GitHub repository, e.g. `exoda` (Pages on the Free plan needs a public repo).
2. Upload everything in this folder to the repo root, keeping the `icons/` folder.
3. Repo → Settings → Pages → "Deploy from a branch" → `main`, `/ (root)` → Save.
4. After a few minutes open `https://<your-username>.github.io/exoda/` in Chrome on the phone.
5. Chrome menu ⋮ → "Add to Home screen" → "Install".

## Keep your data safe
- Ρυθμίσεις → "Αποθήκευση αντιγράφου" regularly, and copy the file to Drive.
- Clearing Chrome's site data for this address deletes your expenses.
- If the app moves to another address, export first and restore there.

## Changing the code
- After any file change, bump `VERSION` in `sw.js` (e.g. `exoda-v2`), then close and reopen the app (twice if needed).
- Default categories are in `app.js` (`DEFAULT_CATEGORIES`) and apply only to a fresh install.

## Run locally
`python3 -m http.server 8000`, then open http://localhost:8000
