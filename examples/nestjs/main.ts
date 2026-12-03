import "reflect-metadata";
import { Controller, Module, Post } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { notify } from "./notify.js";
@Controller("events")
class EventsController {
  @Post("signup") signup() {
    return notify.signup({});
  }
}
@Module({ controllers: [EventsController] })
class AppModule {}
const app = await NestFactory.create(AppModule);
await app.listen(3000, "127.0.0.1");
process.on("SIGTERM", () => {
  void app.close().then(() => notify.close());
});
