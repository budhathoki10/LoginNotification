import { PrismaClient } from "@prisma/client";
import { notify } from "./notify.js";
const prisma = new PrismaClient();
try {
  const user = await prisma.user.create({ data: { name: "Example" } });
  console.log(
    await notify.signup({
      username: user.name,
      totalUsers: await prisma.user.count(),
    }),
  );
} finally {
  await notify.close();
  await prisma.$disconnect();
}
