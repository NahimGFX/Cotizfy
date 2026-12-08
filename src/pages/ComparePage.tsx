import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Archive,
  Download,
  FileDown,
  FileSpreadsheet,
  GitCompareArrows,
} from "lucide-react";
import type {
  ProjectSummary,
  ProjectBudgetItem,
  SupplierRecord,
} from "../../electron/preload/types";
import { ExcelImportPanel } from "../components/projects/ExcelImportPanel";
import { MatrixEditor } from "../components/projects/MatrixEditor";
import { FinancialAnalyticsPanel } from "../components/compare/FinancialAnalyticsPanel";
import { PageHeader } from "../components/common/PageHeader";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import {
  calculatePriceComparison,
  type ComparisonSupplier,
} from "../utils/priceComparison";
import {
  formatCurrency,
  formatNumber,
  formatPercent,
} from "../utils/formatters";

interface ComparePageProps {
  projects: ProjectSummary[];
  onNavigateToProjects: () => void;
  activeProjectId: string | null;
  onManageSuppliers: (project: ProjectSummary) => void;
  archiveFilePath: string | null;
  onArchiveFileHandled: () => void;
  onImportComplete: (projectId?: string) => void | Promise<void>;
}
const card = "surface-card p-4";

export const ComparePage: React.FC<ComparePageProps> = ({
  projects,
  onNavigateToProjects,
  activeProjectId,
  onManageSuppliers,
  archiveFilePath,
  onArchiveFileHandled,
  onImportComplete,
}) => {
  const { t, i18n } = useTranslation();
  const { dataColors, palette } = useTheme();
  const [projectId, setProjectId] = useState(
    activeProjectId || projects[0]?.id || "",
  );
  const [items, setItems] = useState<ProjectBudgetItem[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState("");
  const [reloadItems, setReloadItems] = useState(0);
  const [savingInventory, setSavingInventory] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState("");
  const [exportNotice, setExportNotice] = useState("");
  const [exportingExcel, setExportingExcel] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState("");
  const [archiveError, setArchiveError] = useState("");
  useEffect(() => {
    if (
      activeProjectId &&
      projects.some((project) => project.id === activeProjectId)
    )
      setProjectId(activeProjectId);
    else if (!projects.some((project) => project.id === projectId))
      setProjectId(projects[0]?.id || "");
  }, [activeProjectId, projects]);
  useEffect(() => {
    if (!projectId) {
      setItems([]);
      setSuppliers([]);
      return;
    }
    let current = true;
    setItemsLoading(true);
    setItemsError("");
    void Promise.all([
      api.getProjectItems(projectId),
      api.getProjectSuppliers(projectId),
    ])
      .then(([itemResult, supplierResult]) => {
        if (!current) return;
        if (itemResult.success && itemResult.data) setItems(itemResult.data);
        else setItemsError(itemResult.error || t("excel.queryError"));
        if (supplierResult.success && supplierResult.data)
          setSuppliers(supplierResult.data);
        else if (!itemsError)
          setItemsError(supplierResult.error || t("compare.suppliersError"));
      })
      .catch((error) => {
        if (current)
          setItemsError(
            error instanceof Error ? error.message : t("excel.queryError"),
          );
      })
      .finally(() => {
        if (current) setItemsLoading(false);
      });
    return () => {
      current = false;
    };
  }, [projectId, reloadItems, t]);
  const selectedProject = projects.find((project) => project.id === projectId);
  const comparisonSuppliers = useMemo<ComparisonSupplier[]>(
    () =>
      suppliers.map((supplier, index) => ({
        id: supplier.id,
        name: supplier.name,
        color:
          palette === "bolton"
            ? dataColors[index % dataColors.length]
            : supplier.color || dataColors[index % dataColors.length],
      })),
    [suppliers, dataColors, palette],
  );
  const comparison = useMemo(
    () => calculatePriceComparison(items, comparisonSuppliers),
    [items, comparisonSuppliers],
  );
  const locale = i18n.language === "en" ? "en-US" : "es-EC";
  const money = (value: number | null) =>
    value === null
      ? "—"
      : formatCurrency(value, selectedProject?.currency || "USD", locale);
  const saveMatrixToInventory = async () => {
    if (!selectedProject || savingInventory) return;
    setSavingInventory(true);
    setInventoryNotice("");
    try {
      const result = await api.saveProjectItemsToInventory(selectedProject.id);
      if (result.success && result.data) {
        setInventoryNotice(
          t("inventory.savedFromMatrix", {
            count: result.data.savedCount,
            skipped: result.data.skippedCount,
          }),
        );
      } else {
        setItemsError(result.error || t("inventory.saveMatrixError"));
      }
    } catch (error) {
      setItemsError(
        error instanceof Error ? error.message : t("inventory.saveMatrixError"),
      );
    } finally {
      setSavingInventory(false);
    }
  };

  const exportComparisonExcel = async () => {
    if (!selectedProject || !comparison.items.length) return;
    setExportingExcel(true);
    setExportNotice("");
    try {
      const XLSX = await import("xlsx");
      const headers = [
        t("excel.itemNumber"),
        t("excel.description"),
        t("excel.quantity"),
        t("excel.unit"),
        ...comparisonSuppliers.flatMap((supplier) => [
          `${supplier.name} · ${t("excel.unitPrice")}`,
          `${supplier.name} · ${t("excel.totalPrice")}`,
        ]),
        t("compare.bestSupplier"),
        t("compare.lowestPrice"),
        t("compare.highestPrice"),
        t("compare.priceDifference"),
        t("compare.percentDifference"),
      ];
      const rows = comparison.items.map((entry) => [
        entry.item.itemNumber,
        entry.item.description,
        entry.item.quantity,
        entry.item.unit,
        ...comparisonSuppliers.flatMap((supplier) => {
          const quote = entry.quotes[supplier.id];
          return [quote.unitPrice, quote.totalPrice].map((price) =>
            price === null ? t("compare.noQuote") : price,
          );
        }),
        entry.lowestSupplierIds.length
          ? entry.lowestSupplierIds
              .map(
                (id) =>
                  comparisonSuppliers.find((supplier) => supplier.id === id)
                    ?.name,
              )
              .filter(Boolean)
              .join(", ")
          : t("compare.noQuote"),
        entry.lowest,
        entry.highest,
        entry.spread,
        entry.spreadPercent,
      ]);
      const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
      worksheet["!cols"] = headers.map((_, index) => ({
        wch: index < 2 ? 28 : index < 4 ? 14 : 20,
      }));
      worksheet["!autofilter"] = {
        ref: XLSX.utils.encode_range({
          s: { r: 0, c: 0 },
          e: { r: rows.length, c: headers.length - 1 },
        }),
      };
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Comparación");
      const safeName = selectedProject.name
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9-_]+/g, "-")
        .replace(/^-+|-+$/g, "");
      XLSX.writeFile(workbook, `${safeName || "Cotizfy"}-comparacion.xlsx`);
      setExportNotice(t("compare.excelExportSuccess"));
      window.setTimeout(() => setExportNotice(""), 5000);
    } catch (error) {
      setExportNotice(
        error instanceof Error
          ? `${t("compare.excelExportError")} ${error.message}`
          : t("compare.excelExportError"),
      );
    } finally {
      setExportingExcel(false);
    }
  };

  const exportComparisonArchive = async () => {
    if (!selectedProject || archiveBusy) return;
    setArchiveBusy(true);
    setArchiveNotice("");
    setArchiveError("");
    try {
      const result = await api.exportComparisonArchive(
        selectedProject.id,
        i18n.language === "en" ? "en" : "es",
      );
      if (result.success) {
        if (result.data?.saved) setArchiveNotice(t("compare.archiveExportSuccess"));
      } else setArchiveError(result.error || t("compare.archiveExportError"));
    } catch (error) {
      setArchiveError(
        error instanceof Error ? error.message : t("compare.archiveExportError"),
      );
    } finally {
      setArchiveBusy(false);
    }
  };

  const importComparisonArchiveFromPath = async (filePath: string) => {
    if (archiveBusy) return;
    setArchiveBusy(true);
    setArchiveNotice("");
    setArchiveError("");
    try {
      const language = i18n.language === "en" ? "en" : "es";
      const result = await api.importComparisonArchiveFromPath(
        filePath,
        language,
      );
      if (!result.success) {
        setArchiveError(result.error || t("compare.archiveImportError"));
      } else if (result.data?.imported && result.data.projectId) {
        await onImportComplete(result.data.projectId);
        setProjectId(result.data.projectId);
        setReloadItems((value) => value + 1);
        setArchiveNotice(
          t("compare.archiveImportSuccess", {
            project: result.data.projectName,
            items: result.data.itemCount,
            suppliers: result.data.supplierCount,
          }),
        );
      }
    } catch (error) {
      setArchiveError(
        error instanceof Error ? error.message : t("compare.archiveImportError"),
      );
    } finally {
      setArchiveBusy(false);
    }
  };

  const processingArchivePath = useRef<string | null>(null);
  useEffect(() => {
    if (!archiveFilePath || processingArchivePath.current === archiveFilePath)
      return;
    processingArchivePath.current = archiveFilePath;
    void importComparisonArchiveFromPath(archiveFilePath).finally(() => {
      processingArchivePath.current = null;
      onArchiveFileHandled();
    });
  }, [archiveFilePath]);

  return (
    <div className="page-content max-w-[1680px] space-y-6">
      <PageHeader
        title={t("compare.title")}
        description={t("compare.subtitle")}
      />
      {projects.length === 0 ? (
        <div className={`${card} mx-auto max-w-xl p-12 text-center`}>
          <GitCompareArrows className="mx-auto mb-4 h-8 w-8 text-teal-600" />
          <h3 className="font-semibold">{t("compare.selectProject")}</h3>
          <p className="mb-6 mt-2 text-sm text-slate-500">
            {t("compare.emptyState")}
          </p>
          <button
            onClick={onNavigateToProjects}
            className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white"
          >
            {t("projects.createButton")}
          </button>
          {archiveError && (
            <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
              {archiveError}
            </p>
          )}
        </div>
      ) : (
        <>
          <section
            className={`${card} flex flex-wrap items-end justify-between gap-4`}
          >
            <div>
              <label
                htmlFor="compare-project"
                className="mb-1 block text-xs font-semibold text-slate-500"
              >
                {t("excel.project")}
              </label>
              <select
                id="compare-project"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                className="min-w-64 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
              {selectedProject && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void saveMatrixToInventory()}
                    disabled={
                      savingInventory || itemsLoading || items.length === 0
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-900 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
                  >
                    <Archive className="h-4 w-4" />
                    {savingInventory
                      ? t("inventory.savingMatrix")
                      : t("inventory.saveMatrix")}
                  </button>
                  <button
                    type="button"
                    onClick={exportComparisonExcel}
                    disabled={
                      exportingExcel ||
                      itemsLoading ||
                      comparison.items.length === 0
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
                  >
                    <Download className="h-4 w-4" />
                    {exportingExcel
                      ? t("common.loading")
                      : t("compare.exportExcel")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void exportComparisonArchive()}
                    disabled={archiveBusy || itemsLoading || items.length === 0}
                    className="inline-flex items-center gap-2 rounded-lg border border-blue-200 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-900 dark:text-blue-300 dark:hover:bg-blue-950/40"
                  >
                    <FileDown className="h-4 w-4" />
                    {t("compare.exportArchive")}
                  </button>
                </div>
              )}
            </div>
          </section>
          {selectedProject && (
            <ExcelImportPanel
              project={selectedProject}
              onManageSuppliers={() => onManageSuppliers(selectedProject)}
              onImported={() => {
                setReloadItems((value) => value + 1);
                void onImportComplete();
              }}
            />
          )}
          {inventoryNotice && (
            <p
              role="status"
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
            >
              {inventoryNotice}
            </p>
          )}
          {exportNotice && (
            <p
              role="status"
              className="text-sm text-emerald-700 dark:text-emerald-300"
            >
              {exportNotice}
            </p>
          )}
          {archiveNotice && (
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              {archiveNotice}
            </p>
          )}
          {archiveError && (
            <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />{archiveError}
            </div>
          )}
          {itemsError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              {itemsError}
            </div>
          )}
          {itemsLoading ? (
            <div className={`${card} text-sm text-slate-500`}>
              {t("common.loading")}
            </div>
          ) : (
            <>
              {selectedProject && (
                <section className={`${card} overflow-hidden p-0`}>
                  <MatrixEditor
                    projectId={selectedProject.id}
                    items={items}
                    suppliers={suppliers}
                    onChanged={() => setReloadItems((value) => value + 1)}
                  />
                </section>
              )}
              {items.length > 0 && (
                <>
                  <section className={`${card} overflow-hidden p-0`}>
                    <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                      <h3 className="font-semibold">
                        {t("compare.itemComparison")}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {t("compare.unitPriceAndTotals")}
                      </p>
                    </div>
                    <div
                      role="region"
                      aria-label={t("compare.itemComparison")}
                      tabIndex={0}
                      className="max-w-full overflow-auto focus-visible:rounded-xl"
                    >
                      <table className="data-table w-full min-w-max border-separate border-spacing-0 text-left text-xs text-slate-700 dark:text-slate-200">
                        <thead className="sticky top-0 z-10 bg-slate-50 shadow-sm dark:bg-slate-800">
                          <tr>
                            <th rowSpan={2} className="sticky left-0 z-20 border-r border-slate-200 bg-slate-50 p-3 shadow-[3px_0_5px_-3px_rgba(15,23,42,0.35)] dark:border-slate-700 dark:bg-slate-800">
                              ITEM
                            </th>
                            <th rowSpan={2} className="w-72 max-w-72 p-3">
                              {t("excel.description")}
                            </th>
                            <th rowSpan={2} className="p-3">
                              {t("excel.quantity")}
                            </th>
                            <th rowSpan={2} className="p-3">
                              {t("excel.unit")}
                            </th>
                            {comparisonSuppliers.map((s) => (
                              <th
                                key={s.id}
                                colSpan={2}
                                className="border-l border-slate-200 p-3 text-center dark:border-slate-700"
                              >
                                {s.name}
                              </th>
                            ))}
                            <th rowSpan={2} className="border-l p-3">
                              {t("compare.bestSupplier")}
                            </th>
                            <th rowSpan={2} className="p-3">
                              {t("compare.priceDifference")}
                            </th>
                            <th rowSpan={2} className="p-3">
                              {t("compare.percentDifference")}
                            </th>
                          </tr>
                          <tr>
                            {comparisonSuppliers.flatMap((s) => [
                              <th key={`${s.id}-unit`} className="border-l p-2">
                                {t("excel.unitPrice")}
                              </th>,
                              <th key={`${s.id}-total`} className="p-2">
                                {t("excel.totalPrice")}
                              </th>,
                            ])}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {comparison.items.map((entry) => (
                            <tr
                              key={entry.item.id}
                              className="group hover:bg-slate-50 dark:hover:bg-slate-800/50"
                            >
                              <td className="sticky left-0 z-[1] border-r border-slate-200 bg-white p-3 font-medium shadow-[3px_0_5px_-3px_rgba(15,23,42,0.25)] group-hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:group-hover:bg-slate-800/50">
                                {entry.item.itemNumber}
                              </td>
                              <td className="max-w-72 p-3">
                                <span
                                  className="block max-w-72 truncate"
                                  title={entry.item.description}
                                >
                                  {entry.item.description}
                                </span>
                              </td>
                              <td className="p-3">
                                {formatNumber(entry.item.quantity, 3, locale)}
                              </td>
                              <td className="p-3">{entry.item.unit}</td>
                              {comparisonSuppliers.flatMap((supplier) => {
                                const row = entry.quotes[supplier.id];
                                const absent = row?.quote === null;
                                return [
                                  <td
                                    key={`${supplier.id}-u`}
                                    className={`border-l p-3 tabular-nums ${row?.isLowest ? "bg-emerald-50 font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200" : ""}`}
                                  >
                                    {row?.unitPrice === null ||
                                    row?.unitPrice === undefined ? (
                                      <span className="text-slate-400">
                                        {t("compare.noQuote")}
                                      </span>
                                    ) : (
                                      money(row.unitPrice)
                                    )}
                                    {row?.tied && (
                                      <span className="ml-1 text-[10px] font-semibold">
                                        {t("compare.tie")}
                                      </span>
                                    )}
                                  </td>,
                                  <td
                                    key={`${supplier.id}-t`}
                                    className="p-3 tabular-nums"
                                  >
                                    {absent ||
                                    row?.totalPrice === null ||
                                    row?.totalPrice === undefined ? (
                                      <span className="text-slate-400">
                                        {t("compare.noQuote")}
                                      </span>
                                    ) : (
                                      money(row.totalPrice)
                                    )}
                                  </td>,
                                ];
                              })}
                              <td className="border-l p-3 font-medium">
                                {entry.lowestSupplierIds.length
                                  ? entry.lowestSupplierIds
                                      .map(
                                        (id) =>
                                          comparisonSuppliers.find(
                                            (s) => s.id === id,
                                          )?.name,
                                      )
                                      .filter(Boolean)
                                      .join(", ") +
                                    (entry.lowestSupplierIds.length > 1
                                      ? ` (${t("compare.tie")})`
                                      : "")
                                  : t("compare.noQuote")}
                              </td>
                              <td className="p-3 tabular-nums">
                                {money(entry.spread)}
                              </td>
                              <td className="p-3 tabular-nums">
                                {entry.spreadPercent === null
                                  ? "—"
                                  : formatPercent(entry.spreadPercent, locale)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                  <FinancialAnalyticsPanel
                    key={selectedProject?.id || projectId}
                    projectName={selectedProject?.name || ""}
                    currency={selectedProject?.currency || "USD"}
                    items={items}
                    suppliers={comparisonSuppliers.map((supplier) => ({
                      id: supplier.id,
                      name: supplier.name,
                      color: supplier.color,
                    }))}
                  />
                </>
              )}
              {items.length === 0 && (
                <div
                  className={`${card} flex items-center gap-2 text-sm text-slate-500`}
                >
                  <FileSpreadsheet className="h-5 w-5 shrink-0 text-teal-600" />
                  {t("excel.noItems")}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};
