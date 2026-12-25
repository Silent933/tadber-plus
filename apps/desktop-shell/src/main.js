import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog } from "electron";
import fs from "node:fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.TADBER_DESKTOP_PORT || 4310);
const URL = `http://127.0.0.1:${PORT}/`;
let serverProc = null;

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

function resolveDesktopLocal() {
  const candidates = [
    path.resolve(__dirname, "../../desktop-local/src/server.js"),
    path.resolve(process.resourcesPath || "", "desktop-local/src/server.js"),
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

function startServer() {
  loadEnvFile(path.resolve(__dirname, "../../desktop-local/.env.local"));
  loadEnvFile(path.resolve(process.resourcesPath || "", "desktop-local/.env.local"));
  loadEnvFile(path.join(app.getPath("userData"), ".env.local"));

  const serverPath = resolveDesktopLocal();
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    TADBER_DESKTOP_PORT: String(PORT),
    TADBER_DB_PATH: process.env.TADBER_DB_PATH || path.join(app.getPath("userData"), "pos-local.sqlite"),
  };
  // In packaged app, run the bundled server with Electron's node mode.
  serverProc = spawn(process.execPath, [serverPath], { env, stdio: "inherit", windowsHide: true });
  serverProc.on("exit", (code) => { if (code && code !== 0) console.error("desktop-local exited", code); });
}

async function waitForServer(url, timeoutMs = 20000) {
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
