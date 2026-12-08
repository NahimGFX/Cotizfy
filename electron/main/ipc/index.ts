import { ipcMain, app, BrowserWindow } from "electron";
import { dialog } from "electron";
import fs from "fs";
import path from "path";
import { parseExcelMatrix, type ImportedBudgetRow } from "../excel";
import { importExcelRows } from "../importer";
import { analysisPdfReportSchema, buildAnalysisPdfHtml } from "../analysisPdf";
import { buildQuotationPdfHtml } from "../quotationPdf";
import {
  COMPARISON_ARCHIVE_EXTENSIONS,
  createComparisonArchive,
  isComparisonArchiveFilePath,
  parseComparisonArchive,
  restoreComparisonArchive,
} from "../comparisonArchive";
import { getPrismaClient, initDatabase } from "../db";
import type {
  IpcResponse,
  ProjectSummary,
  ThemeMode,
} from "../../preload/types";

const MAX_COMPANY_LOGO_BYTES = 2 * 1024 * 1024;
const COMPANY_LOGO_DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

function isValidCompanyLogo(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = COMPANY_LOGO_DATA_URL.exec(value);
  if (!match) return false;
  const base64 = match[2];
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding <= MAX_COMPANY_LOGO_BYTES;
}

async function getStoredCompanyLogo(): Promise<string | null> {
  try {
    const setting = await getPrismaClient().appSetting.findUnique({
      where: { key: "companyLogo" },
    });
    return isValidCompanyLogo(setting?.value) ? setting.value : null;
  } catch {
    return null;
  }
}

async function waitForPdfImages(window: BrowserWindow): Promise<void> {
  await window.webContents.executeJavaScript(`
    Promise.all(Array.from(document.images).map(async (image) => {
      if (typeof image.decode === "function") {
        try {
          await image.decode();
        } catch {
          // Keep PDF export available if an optional image cannot be decoded.
        }
      } else if (!image.complete) {
        await new Promise((resolve) => {
          image.addEventListener("load", resolve, { once: true });
          image.addEventListener("error", resolve, { once: true });
        });
      }
    }));
  `);
}

async function importComparisonArchiveFile(
  mainWindow: BrowserWindow,
  filePath: unknown,
  language: "es" | "en",
) {
  if (typeof filePath !== "string" || !isComparisonArchiveFilePath(filePath)) {
    return {
      success: false,
      error:
        language === "es"
          ? "Selecciona un archivo de proyecto .cotz válido."
          : "Select a valid .cotz project file.",
    };
  }

  try {
    const file = await fs.promises.stat(filePath);
    if (file.size > 50 * 1024 * 1024)
      throw new Error(
        language === "es"
          ? "El archivo .cotz supera el límite de 50 MB."
          : "The .cotz file exceeds the 50 MB limit.",
      );

    const contents = await fs.promises.readFile(filePath, "utf8");
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(contents);
    } catch {
      throw new Error(
        language === "es"
          ? "El archivo .cotz está dañado o no contiene datos válidos."
          : "The .cotz file is damaged or does not contain valid data.",
      );
    }

    let archive;
    try {
      archive = parseComparisonArchive(parsedJson);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason.startsWith("Unsupported archive version"))
        throw new Error(
          language === "es"
            ? "La versión de este archivo .cotz no es compatible con esta versión de Cotizfy."
            : "This .cotz file version is not compatible with this version of Cotizfy.",
        );
      if (reason.startsWith("This is not a Cotizfy"))
        throw new Error(
          language === "es"
            ? "El archivo no es un proyecto Cotizfy compatible."
            : "The file is not a compatible Cotizfy project.",
        );
      throw new Error(
        language === "es"
          ? "El archivo .cotz es inválido o incompatible. Comprueba que sea un proyecto Cotizfy válido."
          : "The .cotz file is invalid or incompatible. Check that it is a valid Cotizfy project.",
      );
    }

    const confirmation = await dialog.showMessageBox(mainWindow, {
      type: "question",
      buttons:
        language === "es"
          ? ["Importar proyecto", "Cancelar"]
          : ["Import project", "Cancel"],
      defaultId: 1,
      cancelId: 1,
      title: language === "es" ? "Confirmar importación" : "Confirm import",
      message:
        language === "es"
          ? `¿Importar el proyecto «${archive.project.name}»?`
          : `Import the “${archive.project.name}” project?`,
      detail:
        language === "es"
          ? `Se creará un proyecto nuevo con ${archive.items.length} partidas y ${archive.suppliers.length} proveedores. Los datos actuales no se modificarán.`
          : `A new project will be created with ${archive.items.length} items and ${archive.suppliers.length} suppliers. Existing data will not be changed.`,
    });
    if (confirmation.response !== 0)
      return { success: true, data: { imported: false } };

    const result = await restoreComparisonArchive(getPrismaClient(), archive);
    return { success: true, data: { imported: true, ...result } };
  } catch (error) {
    console.error("Failed to import Cotizfy project file:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : language === "es"
            ? "No se pudo importar el archivo .cotz."
            : "Could not import the .cotz file.",
    };
  }
}

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  // App info
  ipcMain.handle("app:getVersion", () => app.getVersion());

  ipcMain.handle(
    "comparison:exportArchive",
    async (_event, projectId: unknown, language: unknown) => {
      if (
        typeof projectId !== "string" ||
        !projectId.trim() ||
        (language !== "es" && language !== "en")
      )
        return { success: false, error: "Invalid comparison export request." };
      try {
        const archive = await createComparisonArchive(
          getPrismaClient(),
          projectId,
        );
        const safeName = archive.project.name
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-zA-Z0-9-_]+/g, "-")
          .replace(/^-+|-+$/g, "") || "Cotizfy";
        const saveResult = await dialog.showSaveDialog(mainWindow, {
          title:
            language === "es"
              ? "Exportar proyecto Cotizfy"
              : "Export Cotizfy project",
          defaultPath: path.join(
            app.getPath("documents"),
            `${safeName}.cotz`,
          ),
          buttonLabel: language === "es" ? "Exportar" : "Export",
          filters: [{ name: "Cotizfy project", extensions: ["cotz"] }],
        });
        if (saveResult.canceled || !saveResult.filePath)
          return { success: true, data: { saved: false } };
        await fs.promises.writeFile(
          saveResult.filePath,
          JSON.stringify(archive, null, 2),
          "utf8",
        );
        return { success: true, data: { saved: true } };
      } catch (error) {
        console.error("Failed to export Cotizfy project:", error);
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Could not export comparison.",
        };
      }
    },
  );

  ipcMain.handle("comparison:importArchive", async (_event, language: unknown) => {
    if (language !== "es" && language !== "en")
      return { success: false, error: "Invalid project import language." };
    const selection = await dialog.showOpenDialog(mainWindow, {
      title:
        language === "es"
          ? "Importar proyecto Cotizfy"
          : "Import Cotizfy project",
      properties: ["openFile"],
      filters: [
        {
          name: "Cotizfy project",
          extensions: COMPARISON_ARCHIVE_EXTENSIONS.map((extension) =>
            extension.slice(1),
          ),
        },
      ],
    });
    const filePath = selection.filePaths[0];
    if (selection.canceled || !filePath)
      return { success: true, data: { imported: false } };
    return importComparisonArchiveFile(mainWindow, filePath, language);
  });

  ipcMain.handle(
    "comparison:importArchiveFromPath",
    async (_event, filePath: unknown, language: unknown) => {
      if (language !== "es" && language !== "en")
        return { success: false, error: "Invalid project import language." };
      return importComparisonArchiveFile(mainWindow, filePath, language);
    },
  );

  ipcMain.handle("analysis:exportPdf", async (_event, rawReport: unknown) => {
    const validation = analysisPdfReportSchema.safeParse(rawReport);
    if (!validation.success) {
      return {
        success: false,
        error: "The analysis report data is invalid.",
      };
    }

    const report = validation.data;
    const comparisonQuoteCount = report.itemComparisons.reduce(
      (count, item) => count + item.quotes.length,
      0,
    );
    if (comparisonQuoteCount > 100000) {
      return {
        success: false,
        error: "The filtered comparison is too large to export in one PDF.",
      };
    }
    const safeProjectName =
      report.projectName
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "") || "Cotizfy";
    let pdfWindow: BrowserWindow | null = null;

    try {
      const saveResult = await dialog.showSaveDialog(mainWindow, {
        title:
          report.locale === "es-EC"
            ? "Guardar análisis en PDF"
            : "Save analysis as PDF",
        defaultPath: path.join(
          app.getPath("documents"),
          `${safeProjectName}-analysis.pdf`,
        ),
        buttonLabel: report.locale === "es-EC" ? "Guardar PDF" : "Save PDF",
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (saveResult.canceled || !saveResult.filePath) {
        return { success: true, data: { saved: false } };
      }

      pdfWindow = new BrowserWindow({
        show: false,
        width: 1280,
        height: 900,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      const html = buildAnalysisPdfHtml(report, await getStoredCompanyLogo());
      await pdfWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
      );
      await waitForPdfImages(pdfWindow);
      const pdf = await pdfWindow.webContents.printToPDF({
        pageSize: "A4",
        landscape: true,
        printBackground: true,
        margins: { top: 0.45, bottom: 0.45, left: 0.45, right: 0.45 },
      });
      await fs.promises.writeFile(saveResult.filePath, pdf);
      return { success: true, data: { saved: true } };
    } catch (error) {
      console.error("Failed to export analysis PDF:", error);
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not export the analysis PDF.",
      };
    } finally {
      if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.close();
    }
  });

  // Window management
  ipcMain.on("window:minimize", () => mainWindow.minimize());
  ipcMain.on("window:maximize", () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });
  ipcMain.on("window:close", () => mainWindow.close());

  // Language setting persistence in SQLite
  ipcMain.handle("app:getLanguage", async (): Promise<string> => {
    try {
      const prisma = getPrismaClient();
      const setting = await prisma.appSetting.findUnique({
        where: { key: "language" },
      });
      return setting?.value || "es";
    } catch {
      return "es";
    }
  });

  ipcMain.handle(
    "app:setLanguage",
    async (_event, lang: string): Promise<boolean> => {
      try {
        const prisma = getPrismaClient();
        await prisma.appSetting.upsert({
          where: { key: "language" },
          update: { value: lang },
          create: { key: "language", value: lang },
        });
        return true;
      } catch (error) {
        console.error("Failed to save language setting:", error);
        return false;
      }
    },
  );

  // Theme setting persistence in SQLite
  ipcMain.handle("app:getTheme", async (): Promise<ThemeMode> => {
    try {
      const prisma = getPrismaClient();
      const setting = await prisma.appSetting.findUnique({
        where: { key: "theme" },
      });
      if (
        setting?.value === "light" ||
        setting?.value === "dark" ||
        setting?.value === "system"
      ) {
        return setting.value as ThemeMode;
      }
      return "system";
    } catch {
      return "system";
    }
  });

  ipcMain.handle(
    "app:setTheme",
    async (_event, theme: ThemeMode): Promise<boolean> => {
      try {
        const prisma = getPrismaClient();
        await prisma.appSetting.upsert({
          where: { key: "theme" },
          update: { value: theme },
          create: { key: "theme", value: theme },
        });
        return true;
      } catch (error) {
        console.error("Failed to save theme setting:", error);
        return false;
      }
    },
  );

  ipcMain.handle("app:getPalette", async () => {
    try {
      const setting = await getPrismaClient().appSetting.findUnique({
        where: { key: "appPalette" },
      });
      return setting?.value === "bolton" ? "bolton" : "classic";
    } catch {
      return "classic";
    }
  });

  ipcMain.handle("app:setPalette", async (_event, palette: unknown) => {
    if (palette !== "classic" && palette !== "bolton") return false;
    try {
      await getPrismaClient().appSetting.upsert({
        where: { key: "appPalette" },
        update: { value: palette },
        create: { key: "appPalette", value: palette },
      });
      return true;
    } catch (error) {
      console.error("Failed to save color palette:", error);
      return false;
    }
  });

  ipcMain.handle("app:getCompanyLogo", getStoredCompanyLogo);

  ipcMain.handle("app:setCompanyLogo", async (_event, dataUrl: unknown) => {
    if (dataUrl !== null && !isValidCompanyLogo(dataUrl)) return false;
    try {
      const prisma = getPrismaClient();
      if (dataUrl === null) {
        await prisma.appSetting.deleteMany({ where: { key: "companyLogo" } });
      } else {
        await prisma.appSetting.upsert({
          where: { key: "companyLogo" },
          update: { value: dataUrl },
          create: { key: "companyLogo", value: dataUrl },
        });
      }
      return true;
    } catch (error) {
      console.error("Failed to save company logo:", error);
      return false;
    }
  });

  // DB Connection check
  ipcMain.handle("db:checkConnection", async () => {
    const res = await initDatabase();
    return {
      connected: res.success,
      message: res.message,
    };
  });

  // Projects list
  ipcMain.handle(
    "projects:getAll",
    async (): Promise<IpcResponse<ProjectSummary[]>> => {
      try {
        const prisma = getPrismaClient();
        const projects = await prisma.project.findMany({
          orderBy: { updatedAt: "desc" },
          include: {
            _count: {
              select: {
                suppliers: true,
                items: true,
              },
            },
            suppliers: {
              include: { supplier: { select: { name: true } } },
              orderBy: { orderIndex: "asc" },
            },
          },
        });

        const formatted: ProjectSummary[] = projects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          client: p.client,
          currency: p.currency,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
          suppliersCount: p._count.suppliers,
          supplierNames: p.suppliers.map((link) => link.supplier.name),
          itemsCount: p._count.items,
        }));

        return { success: true, data: formatted };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown database error";
        return { success: false, error: message };
      }
    },
  );

  // Create project
  ipcMain.handle(
    "projects:create",
    async (
      _event,
      data: {
        name: string;
        description?: string;
        client?: string;
        currency?: string;
        supplierIds?: string[];
      },
    ) => {
      try {
        const prisma = getPrismaClient();
        const created = await prisma.project.create({
          data: {
            name: data.name,
            description: data.description || null,
            client: data.client || null,
            currency: data.currency || "USD",
            suppliers: {
              create: [...new Set(data.supplierIds || [])].map(
                (supplierId, orderIndex) => ({ supplierId, orderIndex }),
              ),
            },
          },
        });

        return {
          success: true,
          data: { id: created.id, name: created.name },
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown error creating project";
        return { success: false, error: message };
      }
    },
  );

  ipcMain.handle(
    "projects:update",
    async (
      _event,
      id: string,
      data: {
        name: string;
        description?: string;
        client?: string;
        currency?: string;
        supplierIds?: string[];
      },
    ) => {
      try {
        const prisma = getPrismaClient();
        const updated = await prisma.$transaction(async (tx) => {
          const project = await tx.project.update({
            where: { id },
            data: {
              name: data.name.trim(),
              description: data.description || null,
              client: data.client || null,
              currency: data.currency || "USD",
            },
          });
          await tx.projectSupplier.deleteMany({ where: { projectId: id } });
          for (const [orderIndex, supplierId] of [
            ...new Set(data.supplierIds || []),
          ].entries())
            await tx.projectSupplier.create({
              data: { projectId: id, supplierId, orderIndex },
            });
          return project;
        });
        return { success: true, data: { id: updated.id, name: updated.name } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to update project",
        };
      }
    },
  );

  ipcMain.handle("projects:delete", async (_event, id: string) => {
    try {
      if (typeof id !== "string" || !id.trim())
        throw new Error("Invalid project id.");
      const prisma = getPrismaClient();
      await prisma.$transaction(async (tx) => {
        await tx.project.delete({ where: { id } });
      });
      return { success: true, data: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to delete project.",
      };
    }
  });

  ipcMain.handle("suppliers:getAll", async () => {
    try {
      const suppliers = await getPrismaClient().supplier.findMany({
        include: {
          projects: {
            include: { project: { select: { id: true, name: true } } },
          },
          _count: { select: { quotes: true } },
        },
        orderBy: { name: "asc" },
      });
      return {
        success: true,
        data: suppliers.map(({ projects, ...supplier }) => ({
          ...supplier,
          projects: projects.map(({ project }) => project),
        })),
      };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to fetch suppliers",
      };
    }
  });

  ipcMain.handle(
    "suppliers:save",
    async (
      _event,
      data: {
        id?: string;
        name: string;
        contact?: string;
        email?: string;
        phone?: string;
        color?: string;
      },
    ) => {
      try {
        const name = data.name.trim();
        if (name.length < 2)
          return {
            success: false,
            error: "Supplier name must have at least 2 characters",
          };
        const prisma = getPrismaClient();
        const duplicates = await prisma.supplier.findMany({
          select: { id: true, name: true },
        });
        const duplicate = duplicates.find(
          (supplier) =>
            supplier.name.trim().toLocaleLowerCase() ===
            name.toLocaleLowerCase(),
        );
        if (duplicate && duplicate.id !== data.id)
          return {
            success: false,
            error: "A supplier with this name already exists",
          };
        const fields = {
          name,
          contact: data.contact?.trim() || null,
          email: data.email?.trim() || null,
          phone: data.phone?.trim() || null,
          color: data.color || null,
        };
        const supplier = data.id
          ? await prisma.supplier.update({
              where: { id: data.id },
              data: fields,
            })
          : await prisma.supplier.create({ data: fields });
        return { success: true, data: { ...supplier, projects: [] } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to save supplier",
        };
      }
    },
  );

  ipcMain.handle("suppliers:delete", async (_event, id: string) => {
    try {
      await getPrismaClient().supplier.delete({ where: { id } });
      return { success: true, data: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to delete supplier",
      };
    }
  });

  ipcMain.handle("projects:getSuppliers", async (_event, projectId: string) => {
    try {
      const links = await getPrismaClient().projectSupplier.findMany({
        where: { projectId },
        include: { supplier: true },
        orderBy: { orderIndex: "asc" },
      });
      return {
        success: true,
        data: links.map(({ supplier }) => ({ ...supplier, projects: [] })),
      };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch project suppliers",
      };
    }
  });

  ipcMain.handle(
    "projects:setSuppliers",
    async (_event, projectId: string, supplierIds: string[]) => {
      try {
        const prisma = getPrismaClient();
        await prisma.$transaction(async (tx) => {
          await tx.projectSupplier.deleteMany({ where: { projectId } });
          for (const [orderIndex, supplierId] of [
            ...new Set(supplierIds),
          ].entries())
            await tx.projectSupplier.create({
              data: { projectId, supplierId, orderIndex },
            });
        });
        return { success: true, data: true };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to update project suppliers",
        };
      }
    },
  );

  ipcMain.handle(
    "projects:addSupplier",
    async (_event, projectId: string, supplierId: string) => {
      try {
        await getPrismaClient().projectSupplier.upsert({
          where: { projectId_supplierId: { projectId, supplierId } },
          update: {},
          create: {
            projectId,
            supplierId,
            orderIndex: await getPrismaClient().projectSupplier.count({
              where: { projectId },
            }),
          },
        });
        return { success: true, data: true };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to associate supplier.",
        };
      }
    },
  );

  ipcMain.handle(
    "projects:createSupplier",
    async (_event, projectId: string, rawName: string) => {
      try {
        const name = typeof rawName === "string" ? rawName.trim() : "";
        if (name.length < 2)
          throw new Error("Supplier name must have at least 2 characters.");
        const prisma = getPrismaClient();
        const created = await prisma.$transaction(async (tx) => {
          const duplicate = await tx.supplier.findMany({
            select: { id: true, name: true },
          });
          if (
            duplicate.some(
              (supplier) =>
                supplier.name.trim().toLocaleLowerCase() ===
                name.toLocaleLowerCase(),
            )
          )
            throw new Error("A supplier with this name already exists.");
          const supplier = await tx.supplier.create({ data: { name } });
          await tx.projectSupplier.create({
            data: {
              projectId,
              supplierId: supplier.id,
              orderIndex: await tx.projectSupplier.count({
                where: { projectId },
              }),
            },
          });
          return supplier;
        });
        return { success: true, data: { id: created.id, name: created.name } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Failed to create supplier.",
        };
      }
    },
  );

  ipcMain.handle(
    "excel:selectMatrix",
    async (_event, projectId: string, language: "es" | "en") => {
      try {
        const project = await getPrismaClient().project.findUnique({
          where: { id: projectId },
          include: {
            suppliers: {
              include: { supplier: { select: { id: true, name: true } } },
              orderBy: { orderIndex: "asc" },
            },
          },
        });
        if (!project) return { success: false, error: "Project not found." };
        const selection = await dialog.showOpenDialog(mainWindow, {
          title: "Import Excel matrix",
          properties: ["openFile"],
          filters: [{ name: "Excel", extensions: ["xlsx", "xls"] }],
        });
        if (selection.canceled || !selection.filePaths[0])
          return { success: true, data: null };
        const filePath = selection.filePaths[0];
        const stat = fs.statSync(filePath);
        if (stat.size > 30 * 1024 * 1024)
          return {
            success: false,
            error: "The Excel file exceeds the 30 MB limit.",
          };
        const preview = parseExcelMatrix(
          fs.readFileSync(filePath),
          language === "en" ? "en" : "es",
        );
        return {
          success: true,
          data: {
            fileName: filePath.split(/[\\/]/).pop() || "matrix.xlsx",
            preview,
            suppliers: project.suppliers.map(({ supplier }) => supplier),
          },
        };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Could not read the Excel file.",
        };
      }
    },
  );

  ipcMain.handle(
    "excel:importMatrix",
    async (
      _event,
      projectId: string,
      rows: ImportedBudgetRow[],
      supplierIds: string[],
    ) => {
      try {
        const importedCount = await importExcelRows(
          getPrismaClient(),
          projectId,
          rows,
          supplierIds,
        );
        return { success: true, data: { importedCount } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "The Excel import failed.",
        };
      }
    },
  );

  const validateItemData = (data: {
    itemNumber: string;
    description: string;
    quantity: number;
    unit: string;
  }) => {
    if (!data || typeof data.itemNumber !== "string" || !data.itemNumber.trim())
      throw new Error("ITEM is required.");
    if (typeof data.description !== "string" || !data.description.trim())
      throw new Error("Description is required.");
    if (!Number.isFinite(data.quantity) || data.quantity < 0)
      throw new Error("Quantity must be a non-negative number.");
    if (typeof data.unit !== "string" || !data.unit.trim())
      throw new Error("Unit is required.");
  };
  const itemFields = (data: {
    itemNumber: string;
    description: string;
    quantity: number;
    unit: string;
  }) => ({
    itemNumber: data.itemNumber.trim(),
    description: data.description.trim(),
    quantity: data.quantity,
    unit: data.unit.trim(),
  });

  ipcMain.handle(
    "items:create",
    async (
      _event,
      projectId: string,
      data: {
        itemNumber: string;
        description: string;
        quantity: number;
        unit: string;
      },
    ) => {
      try {
        validateItemData(data);
        const prisma = getPrismaClient();
        const existingItems = await prisma.budgetItem.findMany({
          where: { projectId },
          select: { itemNumber: true },
        });
        const duplicate = existingItems.some(
          (item) =>
            item.itemNumber.trim().toLocaleLowerCase() ===
            data.itemNumber.trim().toLocaleLowerCase(),
        );
        if (duplicate)
          throw new Error(
            "An item with this ITEM already exists in the project.",
          );
        const created = await prisma.budgetItem.create({
          data: {
            projectId,
            ...itemFields(data),
            orderIndex: await prisma.budgetItem.count({ where: { projectId } }),
          },
          include: { quotes: { include: { supplier: true } } },
        });
        return { success: true, data: { ...created, quotes: [] } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to create item.",
        };
      }
    },
  );

  ipcMain.handle(
    "items:update",
    async (
      _event,
      projectId: string,
      itemId: string,
      data: {
        itemNumber: string;
        description: string;
        quantity: number;
        unit: string;
      },
    ) => {
      try {
        validateItemData(data);
        const prisma = getPrismaClient();
        const existingItems = await prisma.budgetItem.findMany({
          where: { projectId, id: { not: itemId } },
          select: { itemNumber: true },
        });
        const duplicate = existingItems.some(
          (item) =>
            item.itemNumber.trim().toLocaleLowerCase() ===
            data.itemNumber.trim().toLocaleLowerCase(),
        );
        if (duplicate)
          throw new Error(
            "An item with this ITEM already exists in the project.",
          );
        const updated = await prisma.budgetItem.update({
          where: { id: itemId, projectId },
          data: itemFields(data),
        });
        return { success: true, data: { ...updated, quotes: [] } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to update item.",
        };
      }
    },
  );

  ipcMain.handle(
    "items:delete",
    async (_event, projectId: string, itemId: string) => {
      try {
        const prisma = getPrismaClient();
        const deleted = await prisma.budgetItem.deleteMany({
          where: { id: itemId, projectId },
        });
        if (!deleted.count)
          throw new Error("Budget item not found in this project.");
        return { success: true, data: true };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to delete item.",
        };
      }
    },
  );

  ipcMain.handle(
    "quotes:save",
    async (
      _event,
      projectId: string,
      itemId: string,
      supplierId: string,
      data: { unitPrice: number | null; totalPrice: number | null },
    ) => {
      try {
        if (!data || (data.unitPrice === null && data.totalPrice === null))
          throw new Error("Enter at least one quote price.");
        for (const price of [data.unitPrice, data.totalPrice])
          if (price !== null && (!Number.isFinite(price) || price < 0))
            throw new Error("Prices must be non-negative numbers.");
        const prisma = getPrismaClient();
        const [item, association] = await Promise.all([
          prisma.budgetItem.findFirst({ where: { id: itemId, projectId } }),
          prisma.projectSupplier.findUnique({
            where: { projectId_supplierId: { projectId, supplierId } },
          }),
        ]);
        if (!item) throw new Error("Budget item not found in this project.");
        if (!association)
          throw new Error("Supplier must be associated with this project.");
        const missing = [
          data.unitPrice === null ? "unit price" : "",
          data.totalPrice === null ? "total price" : "",
        ].filter(Boolean);
        const notes = missing.length
          ? `Empty ${missing.join(" and ")} in manually entered quote.`
          : null;
        const quote = await prisma.itemQuote.upsert({
          where: { itemId_supplierId: { itemId, supplierId } },
          update: {
            unitPrice: data.unitPrice ?? 0,
            totalPrice: data.totalPrice ?? 0,
            notes,
          },
          create: {
            itemId,
            supplierId,
            unitPrice: data.unitPrice ?? 0,
            totalPrice: data.totalPrice ?? 0,
            notes,
          },
        });
        const warning =
          data.unitPrice !== null &&
          data.totalPrice !== null &&
          Math.abs(data.totalPrice - item.quantity * data.unitPrice) >
            Math.max(0.01, Math.abs(data.totalPrice) * 0.001);
        return { success: true, data: { id: quote.id, warning } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to save quote.",
        };
      }
    },
  );

  ipcMain.handle(
    "quotes:delete",
    async (_event, projectId: string, itemId: string, supplierId: string) => {
      try {
        const result = await getPrismaClient().itemQuote.deleteMany({
          where: { itemId, supplierId, budgetItem: { projectId } },
        });
        if (!result.count) throw new Error("Quote not found.");
        return { success: true, data: true };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : "Failed to delete quote.",
        };
      }
    },
  );

  ipcMain.handle("projects:getItems", async (_event, projectId: string) => {
    try {
      const items = await getPrismaClient().budgetItem.findMany({
        where: { projectId },
        orderBy: { orderIndex: "asc" },
        include: {
          quotes: {
            include: { supplier: { select: { id: true, name: true } } },
          },
        },
      });
      return {
        success: true,
        data: items.map(({ quotes, ...item }) => ({
          ...item,
          quotes: quotes.map(({ supplier, ...quote }) => ({
            ...quote,
            supplierId: supplier.id,
            supplierName: supplier.name,
          })),
        })),
      };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to read project items.",
      };
    }
  });

  const formatInventoryItem = (item: {
    id: string;
    itemNumber: string | null;
    name: string;
    description: string | null;
    unit: string;
    unitPrice: number;
    currency: string;
    sourceBudgetItemId: string | null;
    createdAt: Date;
    updatedAt: Date;
  }) => ({
    ...item,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  });

  ipcMain.handle("inventory:getAll", async () => {
    try {
      const items = await getPrismaClient().inventoryItem.findMany({
        orderBy: [{ name: "asc" }, { createdAt: "desc" }],
      });
      return { success: true, data: items.map(formatInventoryItem) };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to load inventory.",
      };
    }
  });

  ipcMain.handle("inventory:save", async (_event, data: unknown) => {
    try {
      if (!data || typeof data !== "object")
        throw new Error("Invalid inventory item.");
      const input = data as {
        id?: unknown;
        itemNumber?: unknown;
        name?: unknown;
        description?: unknown;
        unit?: unknown;
        unitPrice?: unknown;
        currency?: unknown;
      };
      if (
        typeof input.name !== "string" ||
        input.name.trim().length < 2 ||
        input.name.length > 300 ||
        typeof input.unit !== "string" ||
        !input.unit.trim() ||
        input.unit.length > 80 ||
        typeof input.unitPrice !== "number" ||
        !Number.isFinite(input.unitPrice) ||
        input.unitPrice < 0 ||
        typeof input.currency !== "string" ||
        !/^[A-Z]{3}$/.test(input.currency) ||
        (input.itemNumber !== undefined &&
          typeof input.itemNumber !== "string") ||
        (input.description !== undefined &&
          typeof input.description !== "string") ||
        (input.id !== undefined && typeof input.id !== "string")
      ) {
        throw new Error("Enter a name, unit, and non-negative unit price.");
      }
      const values = {
        itemNumber:
          typeof input.itemNumber === "string" && input.itemNumber.trim()
            ? input.itemNumber.trim().slice(0, 120)
            : null,
        name: input.name.trim(),
        description:
          typeof input.description === "string" && input.description.trim()
            ? input.description.trim().slice(0, 2000)
            : null,
        unit: input.unit.trim(),
        unitPrice: input.unitPrice,
        currency: input.currency,
      };
      const saved = input.id
        ? await getPrismaClient().inventoryItem.update({
            where: { id: input.id },
            data: values,
          })
        : await getPrismaClient().inventoryItem.create({ data: values });
      return { success: true, data: formatInventoryItem(saved) };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to save inventory item.",
      };
    }
  });

  ipcMain.handle("inventory:delete", async (_event, id: string) => {
    try {
      const result = await getPrismaClient().inventoryItem.deleteMany({
        where: { id },
      });
      if (!result.count) throw new Error("Inventory item not found.");
      return { success: true, data: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to delete inventory item.",
      };
    }
  });

  ipcMain.handle(
    "inventory:saveFromProject",
    async (_event, projectId: string) => {
      try {
        if (typeof projectId !== "string" || !projectId)
          throw new Error("Select a project first.");
        const prisma = getPrismaClient();
        const project = await prisma.project.findUnique({
          where: { id: projectId },
          select: { currency: true },
        });
        if (!project) throw new Error("Project not found.");
        const sourceItems = await prisma.budgetItem.findMany({
          where: { projectId },
          include: { quotes: true },
        });
        let savedCount = 0;
        let skippedCount = 0;
        await prisma.$transaction(async (tx) => {
          for (const item of sourceItems) {
            const validPrices = item.quotes
              .filter(
                (quote) =>
                  Number.isFinite(quote.unitPrice) &&
                  quote.unitPrice >= 0 &&
                  !quote.notes?.includes("Empty unit price"),
              )
              .map((quote) => quote.unitPrice);
            if (!validPrices.length) {
              skippedCount += 1;
              continue;
            }
            const unitPrice = Math.min(...validPrices);
            await tx.inventoryItem.upsert({
              where: { sourceBudgetItemId: item.id },
              update: {
                itemNumber: item.itemNumber,
                name: item.description,
                description: item.description,
                unit: item.unit,
                unitPrice,
                currency: project.currency,
              },
              create: {
                sourceBudgetItemId: item.id,
                itemNumber: item.itemNumber,
                name: item.description,
                description: item.description,
                unit: item.unit,
                unitPrice,
                currency: project.currency,
              },
            });
            savedCount += 1;
          }
        });
        return { success: true, data: { savedCount, skippedCount } };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Could not save project items to inventory.",
        };
      }
    },
  );

  ipcMain.handle("quotations:getAll", async () => {
    try {
      const quotations = await getPrismaClient().quotation.findMany({
        orderBy: { updatedAt: "desc" },
        include: { lines: { orderBy: { orderIndex: "asc" } } },
      });
      return {
        success: true,
        data: quotations.map((quotation) => ({
          ...quotation,
          createdAt: quotation.createdAt.toISOString(),
          updatedAt: quotation.updatedAt.toISOString(),
        })),
      };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to load quotations.",
      };
    }
  });

  ipcMain.handle(
    "quotations:exportPdf",
    async (_event, quotationId: unknown, language: unknown) => {
      let pdfWindow: BrowserWindow | null = null;
      try {
        if (
          typeof quotationId !== "string" ||
          !quotationId.trim() ||
          (language !== "es" && language !== "en")
        ) {
          throw new Error("Invalid quotation PDF request.");
        }
        const quotation = await getPrismaClient().quotation.findUnique({
          where: { id: quotationId },
          include: { lines: { orderBy: { orderIndex: "asc" } } },
        });
        if (!quotation) throw new Error("Quotation not found.");
        if (!quotation.lines.length)
          throw new Error("Add at least one item before exporting this quotation.");

        const safeName =
          quotation.name
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/[^a-zA-Z0-9-_]+/g, "-")
            .replace(/^-+|-+$/g, "") || "Cotizfy";
        const saveResult = await dialog.showSaveDialog(mainWindow, {
          title: language === "es" ? "Guardar cotización en PDF" : "Save quotation as PDF",
          defaultPath: path.join(
            app.getPath("documents"),
            `${safeName}-${language === "es" ? "cotizacion" : "quotation"}.pdf`,
          ),
          buttonLabel: language === "es" ? "Guardar PDF" : "Save PDF",
          filters: [{ name: "PDF", extensions: ["pdf"] }],
        });
        if (saveResult.canceled || !saveResult.filePath)
          return { success: true, data: { saved: false } };

        pdfWindow = new BrowserWindow({
          show: false,
          width: 900,
          height: 1200,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        });
        const html = buildQuotationPdfHtml(
          {
            ...quotation,
            createdAt: quotation.createdAt.toISOString(),
            updatedAt: quotation.updatedAt.toISOString(),
          },
          language,
          await getStoredCompanyLogo(),
        );
        await pdfWindow.loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
        );
        await waitForPdfImages(pdfWindow);
        const pdf = await pdfWindow.webContents.printToPDF({
          pageSize: "A4",
          landscape: false,
          printBackground: true,
          margins: { top: 0.55, bottom: 0.55, left: 0.5, right: 0.5 },
        });
        await fs.promises.writeFile(saveResult.filePath, pdf);
        return { success: true, data: { saved: true } };
      } catch (error) {
        console.error("Failed to export quotation PDF:", error);
        return {
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "Could not export the quotation PDF.",
        };
      } finally {
        if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.close();
      }
    },
  );

  ipcMain.handle("quotations:save", async (_event, rawData: unknown) => {
    try {
      if (!rawData || typeof rawData !== "object")
        throw new Error("Invalid quotation.");
      const data = rawData as {
        id?: unknown;
        name?: unknown;
        client?: unknown;
        currency?: unknown;
        notes?: unknown;
        lines?: unknown;
      };
      if (
        typeof data.name !== "string" ||
        data.name.trim().length < 2 ||
        data.name.length > 200 ||
        typeof data.currency !== "string" ||
        !/^[A-Z]{3}$/.test(data.currency) ||
        !Array.isArray(data.lines) ||
        data.lines.length < 1 ||
        data.lines.length > 1000 ||
        (data.id !== undefined && typeof data.id !== "string") ||
        (data.client !== undefined && typeof data.client !== "string") ||
        (data.notes !== undefined && typeof data.notes !== "string")
      ) {
        throw new Error(
          "Enter a quotation name, currency, and at least one item.",
        );
      }
      const lines = data.lines.map((rawLine) => {
        if (!rawLine || typeof rawLine !== "object")
          throw new Error("Invalid quotation line.");
        const line = rawLine as Record<string, unknown>;
        if (
          (line.inventoryItemId !== null &&
            line.inventoryItemId !== undefined &&
            typeof line.inventoryItemId !== "string") ||
          (line.itemNumber !== null &&
            line.itemNumber !== undefined &&
            typeof line.itemNumber !== "string") ||
          typeof line.description !== "string" ||
          !line.description.trim() ||
          typeof line.unit !== "string" ||
          !line.unit.trim() ||
          typeof line.quantity !== "number" ||
          !Number.isFinite(line.quantity) ||
          line.quantity <= 0 ||
          typeof line.unitPrice !== "number" ||
          !Number.isFinite(line.unitPrice) ||
          line.unitPrice < 0
        ) {
          throw new Error(
            "Quotation quantities and prices must be valid numbers.",
          );
        }
        return {
          inventoryItemId:
            typeof line.inventoryItemId === "string"
              ? line.inventoryItemId
              : null,
          itemNumber:
            typeof line.itemNumber === "string" ? line.itemNumber : null,
          description: line.description.trim().slice(0, 2000),
          unit: line.unit.trim().slice(0, 80),
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          totalPrice: line.quantity * line.unitPrice,
        };
      });
      const inventoryIds = lines
        .map((line) => line.inventoryItemId)
        .filter((id): id is string => id !== null);
      const saved = await getPrismaClient().$transaction(async (tx) => {
        if (inventoryIds.length) {
          const found = await tx.inventoryItem.count({
            where: { id: { in: inventoryIds } },
          });
          if (found !== new Set(inventoryIds).size)
            throw new Error(
              "One or more selected inventory items no longer exist.",
            );
        }
        const values = {
          name: data.name.trim(),
          client:
            typeof data.client === "string" && data.client.trim()
              ? data.client.trim().slice(0, 200)
              : null,
          currency: data.currency,
          notes:
            typeof data.notes === "string" && data.notes.trim()
              ? data.notes.trim().slice(0, 4000)
              : null,
        };
        const quotation = data.id
          ? await tx.quotation.update({ where: { id: data.id }, data: values })
          : await tx.quotation.create({ data: values });
        await tx.quotationLine.deleteMany({
          where: { quotationId: quotation.id },
        });
        await tx.quotationLine.createMany({
          data: lines.map((line, orderIndex) => ({
            ...line,
            quotationId: quotation.id,
            orderIndex,
          })),
        });
        return tx.quotation.findUniqueOrThrow({
          where: { id: quotation.id },
          include: { lines: { orderBy: { orderIndex: "asc" } } },
        });
      });
      return {
        success: true,
        data: {
          ...saved,
          createdAt: saved.createdAt.toISOString(),
          updatedAt: saved.updatedAt.toISOString(),
        },
      };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error ? error.message : "Failed to save quotation.",
      };
    }
  });

  ipcMain.handle("quotations:delete", async (_event, id: string) => {
    try {
      const result = await getPrismaClient().quotation.deleteMany({
        where: { id },
      });
      if (!result.count) throw new Error("Quotation not found.");
      return { success: true, data: true };
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to delete quotation.",
      };
    }
  });
}
