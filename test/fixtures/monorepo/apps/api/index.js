const express = require("express");
const app = express();
app.get("/", (_req, res) => res.json({ ok: true, db: Boolean(process.env.DATABASE_URL) }));
app.listen(process.env.PORT || 4000);
