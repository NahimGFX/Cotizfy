export interface IpcResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export type ThemeMode = "light" | "dark" | "system";
export type ColorPalette = "classic" | "bolton";

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  client: string | null;
  currency: string;
  createdAt: string;
  updatedAt: string;
  suppliersCount: number;
  supplierNames: string[];
  itemsCount: number;
}

export interface SupplierRecord {
  id: string;
  name: string;
  contact: string | null;
  email: string | null;
  phone: string | null;
  color: string | null;
  projects: { id: string; name: string }[];
}
export interface ExcelQuotePreview {
  unitPrice: number | null;
  totalPrice: number | null;
}
export interface ExcelRowPreview {
  itemNumber: string;
  description: string;
  quantity: number;
  unit: string;
  quotes: ExcelQuotePreview[];
  rowNumber: number;
}
export interface ExcelMatrixPreview {
  rows: ExcelRowPreview[];
  errors: string[];
  warnings: string[];
  groups: string[];
}
export interface ExcelSelection {
  fileName: string;
  preview: ExcelMatrixPreview;
  suppliers: { id: string; name: string }[];
}
export interface ProjectBudgetItem {
  id: string;
  itemNumber: string;
  description: string;
  quantity: number;
  unit: string;
  quotes: {
    id: string;
    supplierId: string;
    supplierName: string;
    unitPrice: number;
    totalPrice: number;
    notes: string | null;
  }[];
}

export interface InventoryItemRecord {
  id: string;
  itemNumber: string | null;
  name: string;
  description: string | null;
  unit: string;
  unitPrice: number;
  currency: string;
  sourceBudgetItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationLineRecord {
  id: string;
  inventoryItemId: string | null;
  itemNumber: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  orderIndex: number;
}

export interface QuotationRecord {
  id: string;
  name: string;
  client: string | null;
  currency: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  lines: QuotationLineRecord[];
}

export interface AnalysisPdfReportData {
  projectName: string;
  currency: string;
  accentColor: string;
  locale: "es-EC" | "en-US";
  generatedAt: string;
  selectedSuppliers: string[];
  selectedItemCount: number;
  coveredItemCount: number;
  optimizedTotal: number;
  lowestSupplierTotal: number | null;
  lowestSupplierNames: string[];
  highestSupplierTotal: number | null;
  highestSupplierNames: string[];
  supplierRows: {
    name: string;
    total: number | null;
    lowestWins: number;
    ties: number;
    differenceAmount: number | null;
    differencePercent: number | null;
    participationPercent: number | null;
    totalQuotes: number;
  }[];
  itemComparisons: {
    itemNumber: string;
    description: string;
    quantity: number;
    unit: string;
    lowestSupplierNames: string[];
    spreadAmount: number | null;
    spreadPercent: number | null;
    quotes: {
      supplierName: string;
      hasQuote: boolean;
      unitPrice: number | null;
      totalPrice: number | null;
    }[];
  }[];
  pieDistribution: {
    itemNumber: string;
    description: string;
    supplierName: string;
    total: number;
    sharePercent: number;
    color: string;
  }[];
  labels: {
    title: string;
    generatedAt: string;
    project: string;
    currency: string;
    selectedSuppliers: string;
    selectedItems: string;
    coverage: string;
    coveredItems: string;
    uncoveredItems: string;
    optimizedTotal: string;
    lowestTotal: string;
    highestTotal: string;
    supplierAnalysis: string;
    supplier: string;
    quotedTotal: string;
    lowestWins: string;
    ties: string;
    difference: string;
    differencePercent: string;
    participation: string;
    itemsQuoted: string;
    itemComparison: string;
    costDistribution: string;
    pieRepresentedTotal: string;
    item: string;
    description: string;
    quantity: string;
    unit: string;
    unitPrice: string;
    totalPrice: string;
    lowestSupplier: string;
    spread: string;
    spreadPercent: string;
    tie: string;
    noQuote: string;
  };
}

export interface ElectronAPI {
  // App & System info
  getAppVersion: () => Promise<string>;
  getAppLanguage: () => Promise<string>;
  setAppLanguage: (lang: string) => Promise<boolean>;

  // Theme settings
  getAppTheme: () => Promise<ThemeMode>;
  setAppTheme: (theme: ThemeMode) => Promise<boolean>;
  getAppPalette: () => Promise<ColorPalette>;
  setAppPalette: (palette: ColorPalette) => Promise<boolean>;
  getCompanyLogo: () => Promise<string | null>;
  setCompanyLogo: (dataUrl: string | null) => Promise<boolean>;

  // Database status
  checkDbConnection: () => Promise<{ connected: boolean; message?: string }>;

  // Projects IPC
  getProjects: () => Promise<IpcResponse<ProjectSummary[]>>;
  createProject: (data: {
    name: string;
    description?: string;
    client?: string;
    currency?: string;
    supplierIds?: string[];
  }) => Promise<IpcResponse<{ id: string; name: string }>>;
  updateProject: (
    id: string,
    data: {
      name: string;
      description?: string;
      client?: string;
      currency?: string;
      supplierIds?: string[];
    },
  ) => Promise<IpcResponse<{ id: string; name: string }>>;
  deleteProject: (id: string) => Promise<IpcResponse<boolean>>;
  getSuppliers: () => Promise<IpcResponse<SupplierRecord[]>>;
  saveSupplier: (data: {
    id?: string;
    name: string;
    contact?: string;
    email?: string;
    phone?: string;
    color?: string;
  }) => Promise<IpcResponse<SupplierRecord>>;
  deleteSupplier: (id: string) => Promise<IpcResponse<boolean>>;
  setProjectSuppliers: (
    projectId: string,
    supplierIds: string[],
  ) => Promise<IpcResponse<boolean>>;
  addSupplierToProject: (
    projectId: string,
    supplierId: string,
  ) => Promise<IpcResponse<boolean>>;
  createSupplierForProject: (
    projectId: string,
    name: string,
  ) => Promise<IpcResponse<{ id: string; name: string }>>;
  getProjectSuppliers: (
    projectId: string,
  ) => Promise<IpcResponse<SupplierRecord[]>>;
  selectExcelMatrix: (
    projectId: string,
    language: "es" | "en",
  ) => Promise<IpcResponse<ExcelSelection | null>>;
  importExcelMatrix: (
    projectId: string,
    rows: ExcelRowPreview[],
    supplierIds: string[],
  ) => Promise<IpcResponse<{ importedCount: number }>>;
  getProjectItems: (
    projectId: string,
  ) => Promise<IpcResponse<ProjectBudgetItem[]>>;
  exportAnalysisPdf: (
    report: AnalysisPdfReportData,
  ) => Promise<IpcResponse<{ saved: boolean }>>;
  exportQuotationPdf: (
    quotationId: string,
    language: "es" | "en",
  ) => Promise<IpcResponse<{ saved: boolean }>>;
  exportComparisonArchive: (
    projectId: string,
    language: "es" | "en",
  ) => Promise<IpcResponse<{ saved: boolean }>>;
  importComparisonArchive: (
    language: "es" | "en",
  ) => Promise<
    IpcResponse<{
      imported: boolean;
      projectId?: string;
      projectName?: string;
      itemCount?: number;
      supplierCount?: number;
    }>
  >;
  importComparisonArchiveFromPath: (
    filePath: string,
    language: "es" | "en",
  ) => Promise<
    IpcResponse<{
      imported: boolean;
      projectId?: string;
      projectName?: string;
      itemCount?: number;
      supplierCount?: number;
    }>
  >;
  onOpenComparisonArchive: (listener: (filePath: string) => void) => () => void;
  getInventoryItems: () => Promise<IpcResponse<InventoryItemRecord[]>>;
  saveInventoryItem: (data: {
    id?: string;
    itemNumber?: string;
    name: string;
    description?: string;
    unit: string;
    unitPrice: number;
    currency: string;
  }) => Promise<IpcResponse<InventoryItemRecord>>;
  deleteInventoryItem: (id: string) => Promise<IpcResponse<boolean>>;
  saveProjectItemsToInventory: (
    projectId: string,
  ) => Promise<IpcResponse<{ savedCount: number; skippedCount: number }>>;
  getQuotations: () => Promise<IpcResponse<QuotationRecord[]>>;
  saveQuotation: (data: {
    id?: string;
    name: string;
    client?: string;
    currency: string;
    notes?: string;
    lines: Omit<QuotationLineRecord, "id" | "orderIndex" | "totalPrice">[];
  }) => Promise<IpcResponse<QuotationRecord>>;
  deleteQuotation: (id: string) => Promise<IpcResponse<boolean>>;
  createBudgetItem: (
    projectId: string,
    data: {
      itemNumber: string;
      description: string;
      quantity: number;
      unit: string;
    },
  ) => Promise<IpcResponse<ProjectBudgetItem>>;
  updateBudgetItem: (
    projectId: string,
    itemId: string,
    data: {
      itemNumber: string;
      description: string;
      quantity: number;
      unit: string;
    },
  ) => Promise<IpcResponse<ProjectBudgetItem>>;
  deleteBudgetItem: (
    projectId: string,
    itemId: string,
  ) => Promise<IpcResponse<boolean>>;
  saveItemQuote: (
    projectId: string,
    itemId: string,
    supplierId: string,
    data: { unitPrice: number | null; totalPrice: number | null },
  ) => Promise<IpcResponse<{ id: string; warning: boolean }>>;
  deleteItemQuote: (
    projectId: string,
    itemId: string,
    supplierId: string,
  ) => Promise<IpcResponse<boolean>>;

  // Window controls
  minimizeWindow: () => void;
  maximizeWindow: () => void;
  closeWindow: () => void;
}
