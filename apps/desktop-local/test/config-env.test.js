import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

test("loadLocalEnvFile reads untracked env file without overriding existing env", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tadber-env-"));
  const file = path.join(dir, ".env.local");
  fs.writeFileSync(file, "SUPABASE_URL=http://127.0.0.1:9999\nTADBER_ENV_MARK=loaded\n", "utf8");
  try {
    const moduleUrl = new URL("../src/config.js", import.meta.url).href;
    const script = `import { getConfig } from ${JSON.stringify(moduleUrl)};
console.log(JSON.stringify({ cfg: getConfig(), mark: process.env.TADBER_ENV_MARK }));`;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: dir,
      env: { ...process.env, TADBER_ENV_FILE: file, SUPABASE_URL: "http://127.0.0.1:8888" },
      encoding: "utf8",
    });
    const parsed = JSON.parse(out.trim());
    assert.equal(parsed.mark, "loaded");
    assert.equal(parsed.cfg.supabaseUrl, "http://127.0.0.1:8888");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
