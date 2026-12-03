import mongoose from "mongoose";
import { notify } from "./notify.js";
await mongoose.connect(process.env.MONGODB_URI!);
const User = mongoose.model(
  "DevNotifyExampleUser",
  new mongoose.Schema({ name: { type: String, required: true } }),
);
try {
  const user = await User.create({ name: "Example" });
  console.log(
    await notify.signup({
      username: user.name,
      totalUsers: await User.countDocuments(),
    }),
  );
} finally {
  await notify.close();
  await mongoose.disconnect();
}
