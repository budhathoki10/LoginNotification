import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32" && cmd === npm,
  });
const packed = JSON.parse(
  run(npm, ["pack", "--ignore-scripts", "--json"], process.cwd()),
)[0];
const tarball = resolve(packed.filename);
const dir = mkdtempSync(join(tmpdir(), "devnotify-consumer-"));
writeFileSync(
  join(dir, "package.json"),
  JSON.stringify({ private: true, type: "module" }),
);
run(
  npm,
  [
    "install",
    "--ignore-scripts",
    process.platform === "win32" ? JSON.stringify(tarball) : tarball,
  ],
  dir,
);
for (const [file, code] of [
  [
    "esm.mjs",
    "import { createNotifier } from '@kushal_b/devnotify'; if(typeof createNotifier!=='function')throw Error('ESM failed');",
  ],
  [
    "cjs.cjs",
    "const {createNotifier}=require('@kushal_b/devnotify');if(typeof createNotifier!=='function')throw Error('CJS failed');",
  ],
]) {
  writeFileSync(join(dir, file), code);
  run(process.execPath, [file], dir);
}
writeFileSync(
  join(dir, "consumer.mts"),
  "import {createNotifier,type Provider} from '@kushal_b/devnotify';const p:Provider={name:'test',async send(){}};const n=createNotifier({project:'test',providers:{custom:[p]}});await n.signup({totalUsers:1});await n.close();",
);
const tsc = resolve("node_modules/typescript/bin/tsc");
run(
  process.execPath,
  [
    tsc,
    "--noEmit",
    "--strict",
    "--target",
    "ES2022",
    "--module",
    "NodeNext",
    "--moduleResolution",
    "NodeNext",
    "--skipLibCheck",
    "consumer.mts",
  ],
  dir,
);
run(
  process.execPath,
  [
    tsc,
    "--noEmit",
    "--strict",
    "--target",
    "ES2022",
    "--module",
    "ESNext",
    "--moduleResolution",
    "bundler",
    "--skipLibCheck",
    "consumer.mts",
  ],
  dir,
);
const allowed = /^(dist\/|package.json$|README.md$|LICENSE$|CHANGELOG.md$)/;
if (packed.files.some((f) => !allowed.test(f.path)))
  throw Error("Unexpected packaged file");
const report = {
  tarball,
  consumer: dir,
  size: packed.size,
  unpackedSize: packed.unpackedSize,
  files: packed.files.map((f) => f.path),
  runtimeDependencies: Object.keys(
    JSON.parse(readFileSync("package.json", "utf8")).dependencies ?? {},
  ).length,
};
writeFileSync("package-report.json", JSON.stringify(report, null, 2));
console.log(report);
