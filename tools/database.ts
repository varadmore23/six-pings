// Makes the tables. Safe to run again.
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL first");
const sql = neon(url);
const text = readFileSync(new URL("../server/schema.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
for (const statement of text.split(";").map((s) => s.trim()).filter(Boolean)) await sql.query(statement);
console.log("The tables are ready");
