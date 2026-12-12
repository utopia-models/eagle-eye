// node --experimental-sqlite site-worker/waitlist-migration.test.cjs (run from the repo root): the v1 signups table migrates to the product-aware one, twice, losing no row.
const {DatabaseSync}=require("node:sqlite"); const db=new DatabaseSync(":memory:");
db.exec("CREATE TABLE signups (email TEXT PRIMARY KEY, plan TEXT NOT NULL, at TEXT NOT NULL, ip TEXT)");
db.exec("INSERT INTO signups VALUES ('o@x.com','pro','2026-12-01','h')");
const sql={exec:(q,...a)=>{const st=db.prepare(q);return /^\s*(select|pragma)/i.test(q)?{toArray:()=>st.all(...a)}:(st.run(...a),{toArray:()=>[]})}};
const src=require("fs").readFileSync("site-worker/worker.js","utf8");
const m=src.match(/export class Waitlist \{[\s\S]*?\n  count\(/)[0].replace("export class","class").replace(/\n  count\($/,"\n}");
const C=eval("("+m+")");
for(let i=0;i<2;i++){new C({storage:{sql}});}
console.log(db.prepare("select email,product,plan,source from signups").all(), db.prepare("select name from sqlite_master where type='table'").all());
