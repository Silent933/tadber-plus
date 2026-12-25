const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("tadberDesktop", { version: "0.0.1" });
