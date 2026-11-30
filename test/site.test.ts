import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
test("site build outputs version + every KEYMAP key + no external assets", async () => {
  const proc = Bun.spawnSync(["bun", "site/build.ts"], { cwd: process.cwd() });
  expect(proc.exitCode).toBe(0);
  const html = readFileSync("site/dist/index.html", "utf8");
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  const { KEYMAP } = await import("../src/ui/view/help.ts");
  expect(html).toContain(version);
  for (const k of KEYMAP) expect(html).toContain(k.key);
  expect(html).not.toMatch(/https?:\/\/[^"']*\.(png|jpg|css|woff|ttf)/); // no external fonts/assets
});
