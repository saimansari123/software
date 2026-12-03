// GiftWALA Local Business Software — laptop local server
// Chalayein:  npm start   (ya npm run dev)
// Phir browser mein kholein:  http://localhost:3000
// Sirf Node.js built-ins use hote hain — koi extra dependency nahi.
// Data db.json se aata hai (npm run import se banta hai); db.json na ho to
// data/giftwala-data-pack.json seedha parh leta hai.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

function loadData() {
  const candidates = [
    join(here, "db.json"),
    join(here, "data", "giftwala-data-pack.json"),
    join(here, "..", "data", "giftwala-data-pack.json"),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      try {
        return JSON.parse(readFileSync(p, "utf8"));
      } catch {
        /* agli file try karein */
      }
    }
  }
  return null;
}

const indexHtml = readFileSync(join(here, "public", "index.html"), "utf8");

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  if (url.pathname === "/api/data") {
    const data = loadData();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data ?? { error: "no_data" }));
    return;
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(indexHtml);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`GiftWALA Local chal raha hai:  http://localhost:${PORT}`);
  console.log("Band karne ke liye Ctrl+C dabayein.");
  if (!loadData()) {
    console.log("Note: abhi data nahi mila — pehle doosre terminal mein: npm run import");
  }
});
