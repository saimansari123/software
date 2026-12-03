# GiftWALA Local Business Software

GiftWALA (giftwalapk.store) — a customised-gifts store in Pakistan — ke liye
local business software. Products, sales, purchases, inventory, website
orders, courier parcels, returns, customers, suppliers, expenses, reports,
staff & roles, coupons aur backup — sab kuch aik jagah.

Ye repository **laptop local version** hai: wahi software jo aap ke laptop par
offline chalta hai. Asal live system (website sync + PostEx parcel sync) Muse
wala online version hai — ye local version us ka data laptop par dikhata hai.

## Is mein kya hai

- `local-app/` — laptop par chalne wala version (Node.js, koi external
  dependency nahi). `npm install` → `npm run import` → `npm start`, phir
  browser mein http://localhost:3000
- `data/` — mojooda data: 240 products, 308 SKU variants, 5 customers,
  11 website orders, 1 courier profile (PostEx) — CSVs + JSON Data Pack
- `source/` — poora source code (frontend, server actions, database schema
  aur Drizzle migrations) taake aage koi developer isay aage barha sake
- `README-LOCAL.md` — laptop par chalane ki step-by-step guide (Urdu + English)
- `START-WINDOWS.bat` — Windows par double-click se install + import + start
- `version.json` — latest version aur download link (update check ke liye)

## Laptop par chalane ka tareeqa

1. Node.js LTS install karein (nodejs.org).
2. Is repo ko download/extract karein, ya `git clone` karein.
3. `START-WINDOWS.bat` par double-click karein — ya `local-app/` folder mein:
   - `npm install` (sirf pehli dafa)
   - `npm run import` (data import karne ke liye)
   - `npm start`
4. Browser mein kholein: http://localhost:3000
5. Band karne ke liye Command Prompt mein `Ctrl+C` dabayein.

## Update kaise check karein (GitHub update system)

Software mein **Settings → Software Update — GitHub** mein "Check for Update"
button hai. Woh is repo ki `version.json` file ko parh kar batata hai ke naya
version hai ya nahi. Naya version ho to GitHub Releases se naya .exe / zip
download kar lein.

`version.json` ka format:

```json
{
  "version": "1.0.1",
  "downloadUrl": "https://github.com/saimansari123/software/releases/download/v1.0.1/GiftWALA-Local-Portable-1.0.0.exe",
  "notes": "Initial GitHub release — laptop local version v1.0.1"
}
```

Har naye release ke saath `version.json` ka `version` aur `downloadUrl`
update karein, aur naya .exe GitHub Releases mein asset ke tor par upload
karein (`.exe` binary is repo mein commit nahi hota — woh Release asset hota
hai).

## Zaroori baat — secrets

Is repo mein **koi API key, token ya password NAHI hai** (security ki wajah
se jaan boojh kar nahi rakha gaya):

- PostEx / courier ki API Key aur Secret → local copy ki
  Settings → Courier Profiles mein dobara daalein.
- GiftWALA website ka Admin Token → local copy ki
  Settings → Website Connection mein dobara daalein.
- Staff PINs bhi export nahi hote → local copy mein dobara set karein.

## Local version ki hudood (saaf baat)

- Local app data laptop par dikhata hai: products, customers, orders, parcels
  aur courier profiles. Ye bilkul local chalta hai — laptop band ho to
  software bhi band, aur doosre phone/computer se nahi khulta.
- Ye version **read-only viewer** hai — sale add karna, stock edit karna,
  order confirm karna ya PostEx sync chalana is mein nahi hota. Ye sab kaam
  online (Muse wala) software mein hote hain.
- Naya / taza data lena ho to online software mein
  Settings → Laptop Local Version se naya Data Pack download karein aur
  `local-app/data/giftwala-data-pack.json` se replace kar ke
  `npm run import` dobara chalain.
