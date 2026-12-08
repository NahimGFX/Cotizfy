import { contextBridge, ipcRenderer } from "electron";
import type { ColorPalette, ElectronAPI, ThemeMode } from "./types";

const pendingArchivePaths: string[] = [];
const archivePathListeners = new Set<(filePath: string) => void>();

ipcRenderer.on("comparison:openArchive", (_event, filePath: unknown) => {
  if (typeof filePath !== "string") return;
  if (archivePathListeners.size === 0) {
    pendingArchivePaths.push(filePath);
    return;
  }
  archivePathListeners.forEach((listener) => listener(filePath));
});

const api: ElectronAPI = {
  getAppVersion: () => ipcRenderer.invoke("app:getVersion"),
  getAppLanguage: () => ipcRenderer.invoke("app:getLanguage"),
  setAppLanguage: (lang: string) => ipcRenderer.invoke("app:setLanguage", lang),

  getAppTheme: () => ipcRenderer.invoke("app:getTheme"),
  setAppTheme: (theme: ThemeMode) => ipcRenderer.invoke("app:setTheme", theme),
  getAppPalette: () => ipcRenderer.invoke("app:getPalette"),
  setAppPalette: (palette: ColorPalette) =>
    ipcRenderer.invoke("app:setPalette", palette),
  getCompanyLogo: () => ipcRenderer.invoke("app:getCompanyLogo"),
  setCompanyLogo: (dataUrl: string | null) =>
    ipcRenderer.invoke("app:setCompanyLogo", dataUrl),

  checkDbConnection: () => ipcRenderer.invoke("db:checkConnection"),

  getProjects: () => ipcRenderer.invoke("projects:getAll"),
  createProject: (data) => ipcRenderer.invoke("projects:create", data),
  updateProject: (id, data) => ipcRenderer.invoke("projects:update", id, data),
  deleteProject: (id) => ipcRenderer.invoke("projects:delete", id),
  getSuppliers: () => ipcRenderer.invoke("suppliers:getAll"),
  saveSupplier: (data) => ipcRenderer.invoke("suppliers:save", data),
  deleteSupplier: (id) => ipcRenderer.invoke("suppliers:delete", id),
  setProjectSuppliers: (projectId, supplierIds) =>
    ipcRenderer.invoke("projects:setSuppliers", projectId, supplierIds),
  addSupplierToProject: (projectId, supplierId) =>
    ipcRenderer.invoke("projects:addSupplier", projectId, supplierId),
  createSupplierForProject: (projectId, name) =>
    ipcRenderer.invoke("projects:createSupplier", projectId, name),
  getProjectSuppliers: (projectId) =>
    ipcRenderer.invoke("projects:getSuppliers", projectId),
  selectExcelMatrix: (projectId, language) =>
    ipcRenderer.invoke("excel:selectMatrix", projectId, language),
  importExcelMatrix: (projectId, rows, supplierIds) =>
    ipcRenderer.invoke("excel:importMatrix", projectId, rows, supplierIds),
  getProjectItems: (projectId) =>
    ipcRenderer.invoke("projects:getItems", projectId),
  exportAnalysisPdf: (report) =>
    ipcRenderer.invoke("analysis:exportPdf", report),
  exportQuotationPdf: (quotationId, language) =>
    ipcRenderer.invoke("quotations:exportPdf", quotationId, language),
  exportComparisonArchive: (projectId, language) =>
    ipcRenderer.invoke("comparison:exportArchive", projectId, language),
  importComparisonArchive: (language) =>
    ipcRenderer.invoke("comparison:importArchive", language),
  importComparisonArchiveFromPath: (filePath, language) =>
    ipcRenderer.invoke("comparison:importArchiveFromPath", filePath, language),
  onOpenComparisonArchive: (listener) => {
    archivePathListeners.add(listener);
    while (pendingArchivePaths.length) listener(pendingArchivePaths.shift()!);
    return () => archivePathListeners.delete(listener);
  },
  getInventoryItems: () => ipcRenderer.invoke("inventory:getAll"),
  saveInventoryItem: (data) => ipcRenderer.invoke("inventory:save", data),
  deleteInventoryItem: (id) => ipcRenderer.invoke("inventory:delete", id),
  saveProjectItemsToInventory: (projectId) =>
    ipcRenderer.invoke("inventory:saveFromProject", projectId),
  getQuotations: () => ipcRenderer.invoke("quotations:getAll"),
  saveQuotation: (data) => ipcRenderer.invoke("quotations:save", data),
  deleteQuotation: (id) => ipcRenderer.invoke("quotations:delete", id),
  createBudgetItem: (projectId, data) =>
    ipcRenderer.invoke("items:create", projectId, data),
  updateBudgetItem: (projectId, itemId, data) =>
    ipcRenderer.invoke("items:update", projectId, itemId, data),
  deleteBudgetItem: (projectId, itemId) =>
    ipcRenderer.invoke("items:delete", projectId, itemId),
  saveItemQuote: (projectId, itemId, supplierId, data) =>
    ipcRenderer.invoke("quotes:save", projectId, itemId, supplierId, data),
  deleteItemQuote: (projectId, itemId, supplierId) =>
    ipcRenderer.invoke("quotes:delete", projectId, itemId, supplierId),

  minimizeWindow: () => ipcRenderer.send("window:minimize"),
  maximizeWindow: () => ipcRenderer.send("window:maximize"),
  closeWindow: () => ipcRenderer.send("window:close"),
};

contextBridge.exposeInMainWorld("api", api);
