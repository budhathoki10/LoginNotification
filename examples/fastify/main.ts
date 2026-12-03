import Fastify from "fastify";
import { notify } from "./notify.js";
const app = Fastify();
app.post<{ Body: { username?: string } }>("/events/signup", async (request) =>
  notify.signup({ username: request.body.username }),
);
app.addHook("onClose", async () => notify.close());
await app.listen({ port: 3000, host: "127.0.0.1" });
process.on("SIGTERM", () => {
  void app.close();
});
