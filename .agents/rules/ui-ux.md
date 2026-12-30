---
trigger: model_decision
description: Zasady projektowania UI/UX, mikrointerakcji i animacji dla aplikacji Reminderist (HTML, CSS, Vanilla JS). Używaj zawsze przy tworzeniu, modyfikowaniu lub przeglądaniu interfejsu, stylów, komponentów i zachowań w public/.
---

# Zasady projektowania UI/UX i mikrointerakcji (Reminderist)

## Kontekst technologiczny projektu
Frontend `reminderist` działa jako lekka aplikacja **HTML + CSS + Vanilla JS** (`public/index.html`, `public/styles.css`, `public/app.js`) bez Reacta i bez bundlera.
* **Nie instaluj Reacta ani ciężkich frameworków UI**, chyba że użytkownik wyraźnie poprosi o migrację stacku.
* Poniższe zasady traktuj jako **standard jakości ruchu i detalu**. Wdrażaj je natywnie w CSS (zmienne, `cubic-bezier`, `backdrop-filter`, `tabular-nums`, CSS Transitions / View Transitions API) oraz lekkim Vanilla JS (np. technika FLIP, Web Animations API). Biblioteki z tabeli referencyjnej traktuj jako wzorzec zachowania (a ich lekkie warianty bez Reacta, jak `motion` czy `bezier-easing`, rozważaj tylko gdy natywny CSS/JS nie wystarcza).

---

## 8 zasad ruchu, powierzchni i mikrointerakcji

### 1. Powierzchnie typu Liquid Glass (efekt szkła)
* **Zasada:** Elementy pływające (modale, karty kontekstowe, paski narzędzi, badge) mogą używać subtelnej, wielowarstwowej faktury „ciekłego szkła” zamiast płaskich, nieprzezroczystych prostokątów.
* **Jak wdrażać:** Stosuj półprzezroczyste tła + `backdrop-filter: blur(...) saturate(...)`, delikatną wewnętrzną poświatę (`inset` box-shadow) i cienką krawędź o lekko wyższym kontraście. Zawsze pilnuj czytelności tekstu na szkle (kontrast WCAG AA).
* **Wzorzec referencyjny:** `rdev/liquid-glass-react`

### 2. Sprężynowe przejścia i płynny układ (koniec ze sztywnymi skokami)
* **Zasada:** Gdy panel zmienia szerokość/wysokość, a lista się rozszerza, zwija lub filtruje, sąsiednie elementy muszą **płynnie ustępować miejsca**, zamiast przeskakiwać w jednej klatce.
* **Jak wdrażać:** Używaj animacji opartych na `transform` i `opacity`, techniki **FLIP** (First-Last-Invert-Play) lub `document.startViewTransition()` przy zmianach układu (np. rozwijanie szczegółów zadania, zwijanie sekcji, dodawanie/usuwanie elementu z listy).
* **Wzorzec referencyjny:** `motiondivision/motion`

### 3. Płynnie przewijane cyfry w licznikach i statystykach
* **Zasada:** Wartości liczbowe (np. **Daily Streak**, **On-Time Combo**, **punkty**, procenty w paskach/pierścieniach postępu, statystyki tygodniowe) powinny przy zmianie płynnie się przewijać/interpolować zamiast natychmiastowo podmieniać tekst.
* **Jak wdrażać:** Zawsze stosuj `font-variant-numeric: tabular-nums`, aby cyfry i znaki jednostek (`%`, `d`, `x`) nie „drgały” poziomo podczas zmiany wartości. Przy zmianie wyniku animuj przejście cyfry (CSS transform / krótkie przejście pionowe lub płynny tween w JS).
* **Wzorzec referencyjny:** `barvian/number-flow`

### 4. Naturalne przeciąganie i sortowanie (Drag & Drop)
* **Zasada:** Podczas podnoszenia i przesuwania karty zadania sąsiednie elementy powinny **z wyprzedzeniem płynnie ustępować jej miejsca**, a po upuszczeniu karta ma naturalnie „osiąść” w docelowym slocie.
* **Jak wdrażać:** Wyraźnie odróżniaj stan podniesionej karty (lekka skala, cień, kursor `grabbing`), animuj przesunięcie sąsiadów przez `transform` i zapewnij pełny fallback klawiaturowy / przyciskowy dla dostępności.
* **Wzorzec referencyjny:** `clauderic/dnd-kit`

### 5. Sprężyste przełączniki, przyciski i stany oczekiwania
* **Zasada:** Każdy przycisk i przełącznik (checkbox zadania, toggle, przycisk akcji asynchronicznej) powinien dawać natychmiastową, fizyczną informację zwrotną: delikatne wciśnięcie/odbicie oraz czytelny stan ładowania/zakończenia.
* **Jak wdrażać:**
  * Dodawaj subtelny `active` feedback (np. lekkie `scale(0.97)` i sprężysty powrót).
  * Przy akcjach sieciowych (zapis zadania, ukończenie, odłożenie) przechodź w stan oczekiwania (`loading` / `disabled`) bez zmiany szerokości przycisku i z **idealnie wyśrodkowaną ikoną/spinnerem** (unikaj layout shiftu).
* **Wzorzec referencyjny:** `imskyleen/animate-ui`

### 6. Czytelne animacje tekstu i tła (bez odciągania uwagi)
* **Zasada:** Animacje wejścia nagłówków oraz subtelnie pracujące tła mają budować klimat i hierarchię, **nigdy nie mogą spowalniać korzystania z aplikacji ani obniżać czytelności**.
* **Jak wdrażać:** Stosuj krótkie, delikatne wejścia (np. staggered reveal dla kluczowych nagłówków lub kart przy pierwszym ładowaniu) i bardzo wolne, niskokontrastowe animacje tła. Unikaj powtarzania ciężkich animacji przy każdym drobniejszym odświeżeniu stanu.
* **Wzorzec referencyjny:** `DavidHDev/react-bits`

### 7. Kompletne mikrointerakcje w codziennych komponentach
* **Zasada:** Drobne komponenty użytkowe (paski postępu, przyciski kopiowania, toasty, badge combo/streaka, stany puste) powinny mieć dopracowane, spójne mikrointerakcje — np. potwierdzenie akcji ikoną checkmarku, płynny wypełniający się pasek postępu, wyraźny sygnał nagrody przy ukończeniu zadania.
* **Jak wdrażać:** Projektuj każdy komponent ze wszystkimi stanami: `default`, `hover`, `focus-visible`, `active`, `loading`, `success`, `error`.
* **Wzorzec referencyjny:** `magicuidesign/magicui`

### 8. Precyzyjne krzywe wygładzania (Bézier Easing)
* **Zasada:** Unikaj domyślnego, mechanicznego `linear` lub generycznego `ease` dla kluczowych przejść. Dobieraj krzywe `cubic-bezier(x1, y1, x2, y2)` świadomie do rodzaju ruchu.
* **Jak wdrażać:** Zdefiniuj spójne tokeny krzywych w `:root` w `public/styles.css`, np.:
  * `--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);` — szybki start, miękkie wyhamowanie (wejścia paneli, kart, modali).
  * `--ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1);` — lekkie sprężyste odbicie (przełączniki, badge, ukończenie zadania).
  * `--ease-in-out-smooth: cubic-bezier(0.4, 0, 0.2, 1);` — płynne zmiany układu i przesunięcia elementów.
* **Wzorzec referencyjny:** `gre/bezier-easing`

---

## Zasady nadrzędne (mobile-first, wydajność i dostępność)
1. **Mobile-first:** Projektuj i styluj interfejs w pierwszej kolejności pod ekrany smartfonów (obsługa jedną ręką, kluczowe akcje w zasięgu kciuka), a układ desktopowy dokładaj progresywnie przez `@media (min-width: ...)`.
   * Zapewnij wygodne cele dotykowe (min. **44×44 px**) dla przycisków, przełączników i uchwytów przeciągania.
   * Nie opieraj kluczowych akcji ani informacji wyłącznie na `:hover` — wszystko musi być w pełni dostępne dotykiem (`tap` / `active` / `focus-visible`).
   * **Natywne kontrolki iOS/Android:** Do wyboru daty, godziny i opcji używaj natywnych elementów HTML (`<input type="date">`, `<input type="time">`, `<input type="datetime-local">`, `<select>`) oraz odpowiednich atrybutów `inputmode` / `autocomplete`, zamiast budować własne ciężkie datepickery w JS — dzięki temu użytkownik dostaje znajome, płynne systemowe pickery i właściwą klawiaturę ekranową.
   * Dbaj o brak poziomego przewijania, czytelne odstępy na wąskich ekranach (360–390 px) oraz bezpieczne marginesy (`env(safe-area-inset-*)`) dla pasków na dole ekranu.
2. **Dostępność ruchu:** Zawsze respektuj `@media (prefers-reduced-motion: reduce)` — wyłączaj lub skracaj animacje przesunięć i odbić do prostego, natychmiastowego przejścia.
3. **60 FPS bez zacięć:** Animuj przede wszystkim właściwości kompozytowane przez GPU (`transform`, `opacity`, `filter`), unikaj animowania `top`/`left`/`width`/`height`, jeśli można użyć `transform` (szczególnie ważne na urządzeniach mobilnych).
4. **Funkcja ponad ozdobnik:** Animacje w `reminderist` mają wzmacniać poczucie sprawczości i gamifikację (ukończenie zadania, utrzymanie streaka, czytelność kolejki), a nie opóźniać codzienną pracę z zadaniami.

---

## Tabela referencyjna inspiracji

| Obszar | Biblioteka / wzorzec | Repozytorium |
| :--- | :--- | :--- |
| Szkło ciekłe | Liquid Glass React | https://github.com/rdev/liquid-glass-react |
| Sprężyny i układ | Motion | https://github.com/motiondivision/motion |
| Przewijanie cyfr | NumberFlow | https://github.com/barvian/number-flow |
| Przeciąganie i sortowanie | dnd kit | https://github.com/clauderic/dnd-kit |
| Przełączniki i przyciski | Animate UI | https://github.com/imskyleen/animate-ui |
| Tekst i tło | React Bits | https://github.com/DavidHDev/react-bits |
| Komponenty mikrointerakcji | Magic UI | https://github.com/magicuidesign/magicui |
| Wygładzanie Béziera | Bézier Easing | https://github.com/gre/bezier-easing |
