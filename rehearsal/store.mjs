import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline";

const db = new PGlite(process.argv[2]);
await db.exec(await readFile(new URL("./migrations/001_rooms.sql", import.meta.url), "utf8"));
for await (const line of createInterface({input:process.stdin})) {
  try {
    const {code,state} = JSON.parse(line);
    if (state === undefined) {
      const result = await db.query("SELECT state FROM rooms WHERE code=$1",[code]);
      console.log(JSON.stringify({state:result.rows[0]?.state ?? null}));
    } else {
      await db.query("INSERT INTO rooms VALUES($1,$2) ON CONFLICT(code) DO UPDATE SET state=excluded.state",[code,state]);
      console.log("{}");
    }
  } catch {
    console.log(JSON.stringify({error:"資料庫操作失敗"}));
  }
}
await db.close();
