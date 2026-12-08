import { app, BrowserWindow, dialog } from "electron";
import path from "path";
import { registerIpcHandlers } from "./ipc";
import { initDatabase } from "./db";
import { isComparisonArchiveFilePath } from "./comparisonArchive";

let mainWindow: BrowserWindow | null = null;
let rendererReady = false;
const pendingProjectFiles: string[] = [];
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const startupProjectFile = process.argv.find(isComparisonArchiveFilePath);

function forwardProjectFile(filePath: string): void {
  if (!isComparisonArchiveFilePath(filePath)) return;
  const resolvedPath = path.resolve(filePath);
  if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
    pendingProjectFiles.push(resolvedPath);
    return;
  }
  mainWindow.webContents.send("comparison:openArchive", resolvedPath);
}

function flushPendingProjectFiles(): void {
  if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) return;
  while (pendingProjectFiles.length)
    mainWindow.webContents.send(
      "comparison:openArchive",
      pendingProjectFiles.shift(),
    );
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", (_event, commandLine) => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
    const projectFile = commandLine.find(isComparisonArchiveFilePath);
    if (projectFile) forwardProjectFile(projectFile);
  });

  app.on("open-file", (event, filePath) => {
    event.preventDefault();
    forwardProjectFile(filePath);
  });
}

// Determine environment explicitly
const isDevServer = Boolean(
  process.env.VITE_DEV_SERVER_URL ||
  (process.env.NODE_ENV === "development" && !app.isPackaged),
);

async function createWindow(): Promise<void> {
  rendererReady = false;
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    title: "Cotizfy",
    icon: path.join(
      app.getAppPath(),
      isDevServer ? "public" : "dist",
      "cotizfy.ico",
    ),
    frame: true,
    show: false,
    backgroundColor: "#0f172a",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  // Initialize and migrate SQLite before exposing query handlers or loading the renderer.
  const dbStatus = await initDatabase();
  console.log("[Cotizfy Main] Database initialization:", dbStatus.message);
  if (!dbStatus.success) {
    await dialog.showMessageBox(mainWindow, {
      type: "error",
      title: "Cotizfy",
      message: "Could not initialize the local database.",
      detail: dbStatus.message,
    });
    mainWindow.destroy();
    app.quit();
    return;
  }

  registerIpcHandlers(mainWindow);
  mainWindow.webContents.once("did-finish-load", () => {
    rendererReady = true;
    flushPendingProjectFiles();
  });

  if (isDevServer) {
    const devUrl = process.env.VITE_DEV_SERVER_URL || "http://localhost:5173";
    console.log(`[Cotizfy Main] Loading development server: ${devUrl}`);
    await mainWindow.loadURL(devUrl);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    // Robust path resolution using app.getAppPath() for both packaged and local production previews
    const indexPath = path.join(app.getAppPath(), "dist", "index.html");
    console.log(`[Cotizfy Main] Loading production bundle: ${indexPath}`);
    await mainWindow.loadFile(indexPath);
  }

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    rendererReady = false;
  });
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  await createWindow();
  if (startupProjectFile) forwardProjectFile(startupProjectFile);

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
