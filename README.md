# Reminderist

Full-stackowa aplikacja webowa do zarządzania celami i zadaniami z mechaniką grywalizacji, która nagradza terminowość (**On-Time Combo**, **Daily Streak**, bonusy za cele tematyczne) i widocznie obniża punkty za odkładanie zadań (**Postpone Decay**).

## Stack technologiczny ($0/mies.)

- **Backend:** Cloudflare Workers (ESM) + Cloudflare D1 (SQLite)
- **Frontend:** Vanilla HTML/CSS/JS (ciemny motyw, zero zależności uruchomieniowych, renderowanie wyłącznie przez `.textContent`)
- **Development i testy lokalne:** Node.js `>= 22.5.0` (`node:sqlite` + adapter D1, wbudowany `node:test`)

## Szybki start lokalny

Wymagany Node.js `>= 22.5.0`. Nie są potrzebne żadne zewnętrzne zależności uruchomieniowe.

```bash
# Uruchomienie testów jednostkowych i integracyjnych
npm test

# Uruchomienie serwera deweloperskiego na http://127.0.0.1:3000
# Ustaw INVITE_CODE (lub wpisz go w .dev.vars), aby włączyć rejestrację:
INVITE_CODE="twoj-losowy-kod-zaproszenia" npm start
```

> Gdy `INVITE_CODE` nie jest ustawiony, rejestracja (`POST /api/auth/register`) jest automatycznie zablokowana (kill switch zwraca `403` bez dotykania D1).

## Wdrożenie na Cloudflare Workers + D1

1. Zainstaluj devDependency Wrangler (`npm install`).
2. Utwórz bazę D1:
   ```bash
   npx wrangler d1 create reminderist-db --location=eeur
   ```
3. Wpisz otrzymane `database_id` w `wrangler.jsonc`.
4. Zastosuj migrację początkową:
   ```bash
   npm run cf:migrate:remote
   ```
5. Ustaw sekret `INVITE_CODE` (np. wygenerowany przez `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`):
   ```bash
   npx wrangler secret put INVITE_CODE
   ```
6. Wdróż aplikację:
   ```bash
   npm run cf:deploy
   ```

## Automatyczny deploy na push do `main` (GitHub Actions)

Workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) uruchamia testy (`npm test`) na każdym PR oraz pushu do `main`, a po ich przejściu na `main` (lub ręcznym wywołaniu `workflow_dispatch`) automatycznie wykonuje migracje D1 (`wrangler d1 migrations apply reminderist-db --remote`) i wdraża Workera (`wrangler deploy`).

Jednorazowa konfiguracja w GitHubie (**Settings → Secrets and variables → Actions**):
1. `CLOUDFLARE_API_TOKEN` — token Cloudflare z uprawnieniami *Workers Scripts: Edit* oraz *D1: Edit*.
2. `CLOUDFLARE_ACCOUNT_ID` — ID konta Cloudflare.
3. W `wrangler.jsonc` podmień `REPLACE_WITH_YOUR_D1_DATABASE_ID` na docelowe ID bazy `reminderist-db`.

## Git hooki (`.githooks/`)

Repozytorium używa natywnego `core.hooksPath` (zero dodatkowych zależności typu Husky), aktywowanego automatycznie przy `npm install` (`prepare`) lub ręcznie przez `git config core.hooksPath .githooks`:
- **`pre-commit`** — blokuje przypadkowe pliki wrażliwe/bazy (`.dev.vars`, `.env`, `*.db`, `backup*.sql`), wykrywa niebezpieczne sinki XSS (`innerHTML`/`outerHTML`/`insertAdjacentHTML`) w `public/*.js`, sprawdza składnię zmienionych plików `.js` (`node --check`) i uruchamia `npm test`.
- **`pre-push`** — pilnuje poprawności `wrangler.jsonc` i uruchamia `npm test` przed wypchnięciem zmian.

## Backup bazy D1

```bash
npx wrangler d1 export reminderist-db --remote --output=backup_$(date +%F).sql
```
