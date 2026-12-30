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

## Backup bazy D1

```bash
npx wrangler d1 export reminderist-db --remote --output=backup_$(date +%F).sql
```
