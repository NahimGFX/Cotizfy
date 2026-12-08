import type {
  ElectronAPI,
  IpcResponse,
  ProjectSummary,
  ThemeMode,
} from "../../electron/preload/types";

// Fallback in case of pure browser dev without Electron
const dummyApi: ElectronAPI = {
  getAppVersion: async () => "1.0.0-web",
  getAppLanguage: async () => "es",
  setAppLanguage: async () => true,
  getAppTheme: async () => "system",
  setAppTheme: async () => true,
  getAppPalette: async () => "classic",
  setAppPalette: async () => true,
  getCompanyLogo: async () => null,
  setCompanyLogo: async () => true,
  checkDbConnection: async () => ({
    connected: true,
    message: "Browser memory mode",
  }),
  getProjects: async () => ({ success: true, data: [] }),
  getSuppliers: async () => ({ success: true, data: [] }),
  saveSupplier: async (data) => ({
    success: true,
    data: {
      id: data.id || "mock-supplier",
      name: data.name,
      contact: data.contact || null,
      email: data.email || null,
      phone: data.phone || null,
      color: data.color || null,
      projects: [],
    },
  }),
  deleteSupplier: async () => ({ success: true, data: true }),
  setProjectSuppliers: async () => ({ success: true, data: true }),
  addSupplierToProject: async () => ({ success: true, data: true }),
  createSupplierForProject: async (_projectId, name) => ({
    success: true,
    data: { id: "mock-supplier", name },
  }),
  getProjectSuppliers: async () => ({ success: true, data: [] }),
  selectExcelMatrix: async () => ({ success: true, data: null }),
  importExcelMatrix: async (_projectId, rows) => ({
    success: true,
    data: { importedCount: rows.length },
  }),
  getProjectItems: async () => ({ success: true, data: [] }),
  exportAnalysisPdf: async () => ({
    success: false,
    error: "PDF export is only available in the desktop app.",
  }),
  exportQuotationPdf: async () => ({
    success: false,
    error: "PDF export is only available in the desktop app.",
  }),
  exportComparisonArchive: async () => ({
    success: false,
    error: "Comparison archives are only available in the desktop app.",
  }),
  importComparisonArchive: async () => ({
    success: false,
    error: "Comparison archives are only available in the desktop app.",
  }),
  importComparisonArchiveFromPath: async () => ({
    success: false,
    error: "Project files are only available in the desktop app.",
  }),
  onOpenComparisonArchive: () => () => {},
  getInventoryItems: async () => ({ success: true, data: [] }),
  saveInventoryItem: async (data) => ({
    success: true,
    data: {
      id: data.id || "mock-inventory-item",
      itemNumber: data.itemNumber || null,
      name: data.name,
      description: data.description || null,
      unit: data.unit,
      unitPrice: data.unitPrice,
      currency: data.currency,
      sourceBudgetItemId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  }),
  deleteInventoryItem: async () => ({ success: true, data: true }),
  saveProjectItemsToInventory: async () => ({
    success: true,
    data: { savedCount: 0, skippedCount: 0 },
  }),
  getQuotations: async () => ({ success: true, data: [] }),
  saveQuotation: async (data) => ({
    success: true,
    data: {
      id: data.id || "mock-quotation",
      name: data.name,
      client: data.client || null,
      currency: data.currency,
      notes: data.notes || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lines: data.lines.map((line, index) => ({
        ...line,
        totalPrice: line.quantity * line.unitPrice,
        id: `mock-line-${index}`,
        orderIndex: index,
      })),
    },
  }),
  deleteQuotation: async () => ({ success: true, data: true }),
  createProject: async (data) => ({
    success: true,
    data: { id: "mock-1", name: data.name },
  }),
  updateProject: async (id, data) => ({
    success: true,
    data: { id, name: data.name },
  }),
  deleteProject: async () => ({ success: true, data: true }),
  createBudgetItem: async (_projectId, data) => ({
    success: true,
    data: { id: "mock-item", ...data, quotes: [] },
  }),
  updateBudgetItem: async (_projectId, itemId, data) => ({
    success: true,
    data: { id: itemId, ...data, quotes: [] },
  }),
  deleteBudgetItem: async () => ({ success: true, data: true }),
  saveItemQuote: async () => ({
    success: true,
    data: { id: "mock-quote", warning: false },
  }),
  deleteItemQuote: async () => ({ success: true, data: true }),
  minimizeWindow: () => {},
  maximizeWindow: () => {},
  closeWindow: () => {},
};

export const api: ElectronAPI =
  typeof window !== "undefined" && window.api ? window.api : dummyApi;

export async function checkDatabase(): Promise<{
  connected: boolean;
  message?: string;
}> {
  try {
    return await api.checkDbConnection();
  } catch (error) {
    return {
      connected: false,
      message: error instanceof Error ? error.message : "Database check failed",
    };
  }
}

export async function fetchProjects(): Promise<IpcResponse<ProjectSummary[]>> {
  try {
    return await api.getProjects();
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Failed to fetch projects",
    };
  }
}

export async function createNewProject(data: {
  name: string;
  description?: string;
  client?: string;
  currency?: string;
  supplierIds?: string[];
}): Promise<IpcResponse<{ id: string; name: string }>> {
  try {
    return await api.createProject(data);
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "Failed to create project",
    };
  }
}

export async function getStoredTheme(): Promise<ThemeMode> {
  try {
    return await api.getAppTheme();
  } catch {
    return "system";
  }
}

export async function persistTheme(theme: ThemeMode): Promise<boolean> {
  try {
    return await api.setAppTheme(theme);
  } catch {
    return false;
  }
}
