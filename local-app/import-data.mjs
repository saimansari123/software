// GiftWALA Local — Data Pack import
// Chalayein:  npm run import
// data/giftwala-data-pack.json (package ke root wale data folder se, ya isi
// folder ke data/ se) ko parh kar local database db.json banata hai.
// Data Pack mein koi API key / token / PIN nahi hota — woh local Settings
// mein dobara daalne hote hain (README-LOCAL.md dekhein).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const candidates = [
  join(here, "data", "giftwala-data-pack.json"),
  join(here, "..", "data", "giftwala-data-pack.json"),
  join(here, "giftwala-data-pack.json"),
];
const src = candidates.find((p) => existsSync(p));
if (!src) {
  console.error("Data Pack nahi mila. giftwala-data-pack.json ko package ke data/ folder mein rakhein, phir dobara chalain: npm run import");
  process.exit(1);
}

let pack;
try {
  pack = JSON.parse(readFileSync(src, "utf8"));
} catch {
  console.error(`Data Pack parh nahi ho saka (${src}) — file kharab hai. Online software se naya Data Pack download karke dobara try karein.`);
  process.exit(1);
}
if (pack.kind !== "local-data-pack" || !pack.tables) {
  console.error("Ye file GiftWALA Data Pack nahi lagti (kind/tables missing). Sahi file rakhein.");
  process.exit(1);
}

const out = join(here, "db.json");
writeFileSync(out, JSON.stringify(pack, null, 2), "utf8");
const t = pack.tables;
const n = (k) => (Array.isArray(t[k]) ? t[k].length : 0);
console.log("Data import ho gaya:", out);
console.log(`  Products: ${n("products")}  |  Variants/SKU: ${n("variants")}`);
console.log(`  Customers: ${n("customers")}  |  Suppliers: ${n("suppliers")}`);
console.log(`  Website Orders: ${n("webOrders")}  |  Parcels/Shipments: ${n("shipments")}`);
console.log(`  Courier Profiles: ${n("courierProfiles")} (API keys is pack mein NAHI hain — local Settings mein dobara daalein)`);
console.log("Ab software start karein:  npm start   phir browser mein http://localhost:3000 kholein.");
