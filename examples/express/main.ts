import express from "express";
import { notify } from "./notify.js";
const app = express();
app.use(express.json());
// Demo event endpoint only. Real authentication belongs to your application.
app.post("/events/signup", async (req, res) => {
  const result = await notify.signup({
    username:
      typeof req.body.username === "string" ? req.body.username : undefined,
  });
  res.json(result);
});
const server = app.listen(3000);
process.on("SIGTERM", () =>
  server.close(() => {
    void notify.close();
  }),
);
