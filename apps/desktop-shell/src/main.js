import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog } from "electron";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.TADBER_DESKTOP_PORT || 4310);
const URL = `http://127.0.0.1:${PORT}/`;
let serverProc = null;

function startServer() {
  const serverPath = path.resolve(__dirname, "../../desktop-local/src/server.js");
  const env = { ...process.env, TADBER_DESKTOP_PORT: String(PORT) };
  // load local .env.local if present (no secrets in repo)
  const envFile = path.resolve(__dirname, "../../desktop-local/.env.local");
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !env[m[1]]) env[m[1]] = m[2];
    }
  }
  serverProc = spawn(process.execPath, [serverPath], { env, stdio: "inherit" });
  serverProc.on("exit", (code) => { if (code && code !== 0) console.error("desktop-local exited", code); });
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url + "api/health"); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("Local POS server did not start");
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 860,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false },
    title: "تدبير POS (محلي)",
  });
  await win.loadURL(URL);
}

app.whenReady().then(async () => {
  startServer();
  try {
    await waitForServer(URL);
    await createWindow();
  } catch (e) {
    dialog.showErrorBox("Tadber Desktop", String(e.message || e));
    app.quit();
  }
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("before-quit", () => { if (serverProc && !serverProc.killed) serverProc.kill(); });
