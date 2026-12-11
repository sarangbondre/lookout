import { upsertMany, run, many, one, close } from "./db.mjs";

let failed = 0, ran = 0;
const check = (n, ok, d = "") => { ran++; if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${n}${d ? " — " + d : ""}`); };

await run(`create temp table t (id text primary key, name text, n int)`);

const n1 = await upsertMany("t", [{ id: "a", name: "A", n: 1 }, { id: "b", name: "B", n: 2 }], { conflict: "id" });
check("writes several rows at once", n1 === 2, `${n1} rows`);

const dup = await upsertMany("t", [{ id: "a", name: "CHANGED", n: 9 }], { conflict: "id" });
check("ignores a duplicate when no update is given", dup === 0);
check("the existing row is untouched", (await one(`select name from t where id='a'`)).name === "A");

await upsertMany("t", [{ id: "a", name: "CHANGED", n: 9 }], { conflict: "id", update: ["name"] });
const row = await one(`select name, n from t where id='a'`);
check("updates only the named columns", row.name === "CHANGED" && row.n === 1, `name=${row.name} n=${row.n}`);

// Rows that do not all carry the same keys must still line up.
await upsertMany("t", [{ id: "c", name: "C" }, { id: "d", n: 7 }], { conflict: "id" });
const c = await one(`select name, n from t where id='c'`);
const d = await one(`select name, n from t where id='d'`);
check("a missing key becomes null, not a shifted column", c.name === "C" && c.n === null && d.name === null && d.n === 7);

check("an empty batch writes nothing", (await upsertMany("t", [], { conflict: "id" })) === 0);

// A value that looks like SQL must stay a value.
await upsertMany("t", [{ id: "e", name: "'); drop table t; --" }], { conflict: "id" });
check("values are never interpreted as SQL", (await many(`select id from t`)).length === 5);

// Enough rows to force more than one statement.
const many_rows = Array.from({ length: 1200 }, (_, i) => ({ id: `bulk${i}`, name: `n${i}`, n: i }));
const bulk = await upsertMany("t", many_rows, { conflict: "id" });
check("batches a large write", bulk === 1200, `${bulk} rows`);

await close();
console.log(failed ? `\n${failed} of ${ran} FAILED` : `\nupsert: all ${ran} tests passed`);
process.exit(failed ? 1 : 0);
