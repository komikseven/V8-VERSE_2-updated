# KOMIKU — Progress & Dokumentasi Update

> Dokumen ini berisi seluruh alur perbaikan, file yang diubah, dan prompt untuk melanjutkan sesi berikutnya.

---

## Stack & Arsitektur

- **Framework:** Next.js 14+ (App Router)
- **Data source:** WordPress `https://komik7.my.id` — custom post type `manga` tidak di-expose ke REST API, semua data detail diambil via HTML scraping
- **Cache:** In-memory (Redis-compatible via `lib/redis.ts`)
- **Image proxy:** `/api/img?url=...` karena komik7.my.id blokir hotlink
- **Deploy:** Vercel

---

## Alur Data

```
Browser (client)
  ↓ useSWR
lib/api.ts (fungsi getSeriesBySlug, getChapter, dll)
  ↓ fetch
/api/scrape-detail?slug=...   ← server route (Next.js)
  ↓ fetch
komik7.my.id/manga/[slug]/    ← HTML scraping di server
```

> **Kunci penting:** Scraping HARUS dilakukan di server route (`/api/scrape-detail`), bukan langsung dari browser — karena komik7.my.id memblokir request dari domain lain (CORS/hotlink block).

---

## Struktur Folder Final

```
project/
├── app/
│   ├── api/
│   │   ├── genres/route.ts          — scrape daftar genre dari komik7
│   │   ├── img/route.ts             — proxy gambar
│   │   ├── scrape-detail/route.ts   — ★ BARU: scrape detail series (type, sinopsis, thumbnail, dll)
│   │   └── scrape-list/route.ts     — scrape list komik by genre/type
│   ├── manga/
│   │   └── [slug]/
│   │       ├── page.tsx             — ★ BARU: halaman detail komik (/manga/[slug])
│   │       └── [chapter]/
│   │           └── page.tsx         — ★ BARU: halaman baca chapter (/manga/[slug]/chapter-[number])
│   ├── genre/
│   │   ├── page.tsx                 — halaman explore genre
│   │   └── [slug]/page.tsx          — list komik by genre/type
│   ├── favorit/page.tsx
│   ├── history/page.tsx
│   ├── search/page.tsx
│   └── layout.tsx
├── components/
│   ├── komik-detail.tsx             — ★ DIUPDATE: detail series (thumbnail, type, sinopsis, rating, status, genre)
│   ├── reader.tsx                   — ★ DIUPDATE: nav pakai slug+number bukan ID
│   ├── latest-chapters.tsx          — ★ DIUPDATE: link pakai /manga/[slug]/chapter-[number]
│   ├── series-card.tsx              — link ke /komik/[slug] (sudah benar sejak awal)
│   ├── search-results.tsx           — link ke /komik/[slug] (sudah benar sejak awal)
│   ├── home-feed.tsx
│   ├── site-header.tsx
│   ├── site-footer.tsx
│   ├── bottom-nav.tsx
│   └── states.tsx
└── lib/
    ├── api.ts                       — ★ DIUPDATE: scraping via server route, routing baru, seriesSlug di Chapter
    ├── redis.ts                     — cache layer (in-memory, Redis-compatible)
    ├── storage.ts                   — favorit & history (localStorage)
    └── utils.ts
```

---

## Semua Bug yang Diperbaiki

### V7 → Komik Detail (3 Bug)

**Bug 1 — MangaTypeBadge selalu fallback ke "Manga"**
- Root cause: `MANGA_TYPES` slug lowercase (`"manga"`), tapi `series.mangaType` dari scrape kapital (`"Manga"`) → `.find(t => t.slug === mangaType)` tidak match
- Fix: `mangaType.toLowerCase()` sebelum compare
- File: `components/komik-detail.tsx`

**Bug 2 — Rating hardcode "7.00" dan Status hardcode "Ongoing"**
- Root cause: nilai hardcode, tidak pakai data dari `series.score` dan `series.status`
- Fix: ganti dengan `series?.score ?? "–"` dan `series?.status ?? "–"`
- File: `components/komik-detail.tsx`

**Bug 3 — Genre dari `/wp/v2/tags` tidak akurat**
- Root cause: WP tags isinya judul komik, bukan genre
- Fix: hapus `useSWR getSeriesGenres`, ganti dengan `series.genres` langsung dari scrape
- File: `components/komik-detail.tsx`

---

### V8 — scrapeSeriesDetail Regex Salah Total

**Root cause:** Fungsi `scrapeSeriesDetail` di V8 di-rewrite dengan regex yang mengasumsikan HTML sudah dikonversi ke Markdown (`## Sinopsis`, `*Ongoing*`, `![alt](url)`, `meta-og:image:`). Padahal `komik7.my.id` mengembalikan **raw HTML**.

- Semua regex miss → semua field `undefined` → thumbnail/sinopsis/type kosong
- Fix: kembalikan regex V7 (HTML-based) ke `lib/api.ts`
- File: `lib/api.ts`

---

### V8 — scrapeSeriesDetail Dipanggil dari Browser (CORS Block)

**Root cause:** `scrapeSeriesDetail` dipanggil langsung dari client browser via `useSWR`. Browser tidak bisa fetch `https://komik7.my.id` karena CORS/hotlink block — selalu return `{}`.

Halaman explore bisa benar karena sudah pakai pola yang tepat: browser → `/api/scrape-list` → server Next.js → komik7.my.id.

**Fix:**
1. Buat server route baru: `app/api/scrape-detail/route.ts`
   - Menerima `?slug=komik-solo-leveling`
   - Scrape HTML `komik7.my.id/manga/[slug]/` di sisi server
   - Return JSON: `{ mangaType, sinopsis, thumbnail, score, status, author, artist, genres }`
   - Pakai cache Redis TTL 1 jam

2. Ubah `lib/api.ts`:
   - Tambah fungsi `fetchSeriesDetail(slug)` yang fetch ke `/api/scrape-detail?slug=...`
   - Tambah fungsi `applyDetail(base, detail)` untuk merge data
   - `getSeriesBySlug` dan `getSeries` pakai `fetchSeriesDetail` (bukan `scrapeSeriesDetail` langsung)
   - `getSeriesBySlug` dan `getSeries` sekarang return `genres` sebagai `Genre[]`

---

### URL Routing — Dari ID ke Slug

**Sebelum:**
- Detail: `/detail/59014`
- Baca: `/baca/46203`

**Sesudah:**
- Detail: `/manga/komik-solo-leveling`
- Baca: `/manga/komik-solo-leveling/chapter-64`

**Perubahan:**

1. **`lib/api.ts`**
   - Tambah field `seriesSlug: string` ke `Chapter` interface
   - `getChaptersByCategory` dan `getChapter` sekarang lookup slug dari categoryId dan isi `seriesSlug`
   - Tambah fungsi baru `getChapterBySlugAndNumber(seriesSlug, chapterNumber)` — dipakai oleh halaman chapter baru

2. **`app/manga/[slug]/page.tsx`** ← buat folder baru
   - Render `<ComikDetail seriesSlug={slug} />`

3. **`app/manga/[slug]/[chapter]/page.tsx`** ← buat folder baru
   - Param `chapter` = `"chapter-64"` → strip prefix → `"64"`
   - Panggil `getChapterBySlugAndNumber(slug, number)` via `useSWR`
   - Render `<Reader id={data.id} />`

4. **`components/komik-detail.tsx`**
   - Tombol "Baca Ch. 1" dan "Baca Terbaru" → `/manga/${series.slug}/chapter-${chapterNumber}`
   - Daftar chapter tiap item → `/manga/${seriesSlug}/chapter-${chapterNumber}`
   - `ChapterListBlock` terima prop `seriesSlug`

5. **`components/reader.tsx`**
   - Tombol Prev/Next → `/manga/${chapter.seriesSlug}/chapter-${prev/next.chapterNumber}`
   - Link "Daftar Chapter" → `/manga/${chapter.seriesSlug}`
   - Link back → `/manga/${chapter.seriesSlug}`

6. **`components/latest-chapters.tsx`**
   - Link chapter card → `/manga/${chapter.seriesSlug}/chapter-${chapter.chapterNumber}`

---

## Regex Scraping yang Benar (HTML-based)

```typescript
// Thumbnail
html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/)

// Type (Manga/Manhwa/Manhua)
html.match(/\?order=title&(?:amp;)?type=(Manga|Manhwa|Manhua)/i)
// fallback
html.match(/Tipe\s*<[^>]+>(Manga|Manhwa|Manhua)<\/a>/i)

// Sinopsis
html.match(/(?:Sinopsis|Synopsis)[^<]*<\/h[23]>\s*([\s\S]*?)(?=<h[23]|<div class="chapter|<section)/i)
// fallback meta description
html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/)

// Status
html.match(/Status\s*<\/(?:b|strong|span)[^>]*>\s*<(?:em|span|a)[^>]*>\s*(Ongoing|Completed|Hiatus)/i)

// Score
html.match(/>\s*(\d+(?:\.\d+)?)\s*<\/(?:span|div|p)[^>]*>\s*(?:Status|Tipe)/i)

// Genre
html.matchAll(/\/genres\/([^/]+)\/[^>]*>([^<]+)</gi)
```

---

## Yang Masih Perlu Dicek

- [ ] **Thumbnail** — og:image di komik7 mungkin mengarah ke logo situs bukan cover komik. Perlu cek dengan debug route: `app/api/debug-scrape/route.ts` sudah dibuat, buka `/api/debug-scrape?slug=komik-archmage-restaurant` untuk lihat snippet HTML asli.
- [ ] **Type badge** — perlu konfirmasi apakah regex `?order=title&type=Manhwa` match di halaman detail komik7 (bukan hanya di halaman list).
- [ ] **Route lama** — `app/baca/[id]` dan `app/detail/[id]` masih ada, bisa dihapus atau dijadikan redirect ke URL baru.
- [ ] **`/komik/[slug]`** — folder `app/komik/[slug]/page.tsx` masih ada, perlu disesuaikan atau dihapus agar tidak konflik dengan `/manga/[slug]`.

---

## Prompt untuk Sesi Berikutnya

Salin prompt ini untuk melanjutkan:

---

```
Halo, saya sedang mengembangkan aplikasi baca komik bernama KOMIKU.
Ini adalah Next.js 14 App Router yang scraping data dari WordPress komik7.my.id.

Konteks penting:
- Data source: komik7.my.id (WordPress, custom post type manga tidak di-expose ke REST API)
- Semua detail series (thumbnail, type, sinopsis, rating, status, genre) diambil via HTML scraping
- Scraping HARUS lewat server route /api/scrape-detail karena browser diblokir CORS oleh komik7.my.id
- Image proxy: /api/img?url=... karena hotlink diblokir
- URL routing: /manga/[slug] untuk detail, /manga/[slug]/chapter-[number] untuk baca

File-file yang sudah diupdate terakhir:
- lib/api.ts — fetchSeriesDetail via /api/scrape-detail, getChapterBySlugAndNumber, seriesSlug di Chapter
- app/api/scrape-detail/route.ts — server-side scraper dengan cache
- app/manga/[slug]/page.tsx — halaman detail
- app/manga/[slug]/[chapter]/page.tsx — halaman baca
- components/komik-detail.tsx — semua link pakai /manga/[slug]/chapter-[number]
- components/reader.tsx — nav prev/next pakai slug+number
- components/latest-chapters.tsx — link pakai /manga/[slug]/chapter-[number]

Yang masih perlu diperbaiki:
1. Thumbnail di halaman detail masih menampilkan logo K7 bukan cover komik
   - Regex og:image mungkin tidak cocok dengan HTML komik7 yang sebenarnya
   - Debug route sudah ada: /api/debug-scrape?slug=[slug] untuk lihat HTML snippet
2. Type badge (Manga/Manhwa/Manhua) masih default "Manga" untuk sebagian komik
   - Regex yang dipakai: /?order=title&type=Manhwa di href halaman detail
   - Perlu cek apakah link itu ada di halaman detail atau hanya di halaman list

Tolong bantu perbaiki masalah thumbnail dan type badge berdasarkan output debug route.
```

---

## Catatan API Penting

| Endpoint | Keterangan |
|---|---|
| `GET /wp/v2/categories?slug=[slug]` | Data dasar series (id, name, count) |
| `GET /wp/v2/categories/[id]` | Single series by ID |
| `GET /wp/v2/posts?categories=[id]` | Chapter list by series |
| `GET /wp/v2/posts/[id]` | Single chapter |
| `GET /api/scrape-detail?slug=[slug]` | Detail scrape (thumbnail, type, sinopsis, dll) |
| `GET /api/scrape-list?url=[encoded-url]` | List komik by genre/type |
| `GET /api/genres` | Daftar semua genre |
| `GET /api/img?url=[encoded-url]` | Proxy gambar |
| `GET /api/debug-scrape?slug=[slug]` | Debug: lihat HTML snippet dari komik7 |

---

*Terakhir diupdate: Juni 2026*
