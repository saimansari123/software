# GiftWALA Local Business Software — Laptop par chalane ki guide
(Laptop Local Version — Step-by-Step, Urdu + English)

## Is package mein kya hai / What's inside
- source/ — software ka poora source code: frontend (client), backend/server actions, database schema aur migrations (drizzle)
- local-app/ — laptop par chalne wala version (Node.js server, http://localhost:3000)
- data/ — aap ka mojooda data: products, customers, website orders, courier profiles — SECRETS KE BAGHAIR (neeche dekhein)
- README-LOCAL.md — yehi guide

## STEP 1 — Node.js install karein
1. Laptop ke browser mein nodejs.org kholein.
2. "LTS" version download karke install karein (Next → Next → Finish).
3. Check karne ke liye Command Prompt khol kar likhein: node --version
   (version number aa jaye to Node tayyar hai.)

## STEP 2 — ZIP extract karein
1. giftwala-laptop-local-package.zip par right-click → Extract All.
2. Folder ko kisi aasan jagah rakhein, jaise E:\giftwala-local

## STEP 3 — Data import karein
1. Extract hue folder mein local-app folder kholein.
2. Us folder ke address bar mein cmd likh kar Enter dabayein — Command Prompt wahi khul jayega.
3. Likhein: npm install   (sirf pehli dafa)
4. Likhein: npm run import
   Ye data/ wale Data Pack ko local database (db.json) mein daal dega aur gin kar batayega: kitne products, customers, orders aur courier profiles aaye.

## STEP 4 — Software start karein
1. Usi Command Prompt mein likhein: npm start   (npm run dev bhi chalega)
2. Browser mein kholein: http://localhost:3000
3. Band karne ke liye Command Prompt mein Ctrl+C dabayein.
Shortcut: package ke root mein START-WINDOWS.bat bhi hai — double-click karne se install + import + start khud ho jayega.

## Data dobara taza karna ho to
1. Online (Muse wale) software mein Settings → "Laptop Local Version" se naya Data Pack download karein.
2. Woh file local-app ke data folder mein giftwala-data-pack.json ke naam se replace karein (ya local-app folder mein hi rakh dein — import dono jagah dhoondta hai).
3. npm run import dobara chalain.

## ⚠ SECRETS / TOKENS — ZAROORI BAAT
Is package aur Data Pack mein koi API key, token ya password NAHI hai — security ki wajah se jaan boojh kar nahi rakha gaya:
- PostEx / courier ki API Key aur API Secret → local copy ki Settings → Courier Profiles mein dobara daalein.
- GiftWALA website ka Admin Token → local copy ki Settings → Website Connection mein dobara daalein.
- Staff PINs bhi export nahi hote → local copy mein dobara set karein.
Courier profiles ke naam, account number aur API URL data mein aa jate hain — sirf keys dobara daalni hongi.

## Note — local version ki hudood (saaf baat)
- local-app aap ka saara data laptop par dikhata hai: products, customers, orders, parcels (shipments) aur courier profiles. Ye bilkul local chalta hai — laptop band ho to software bhi band, aur doosre phone/computer se nahi khulta.
- Online (Muse wala) version hi asal live system hai — website products/orders sync aur PostEx parcel sync wahi chalte hain.
- Poora source code source/ folder mein hai, taake aage koi bhi developer isay aage barha sake.
