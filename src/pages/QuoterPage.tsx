import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Calculator,
  Check,
  CirclePlus,
  FileDown,
  FileText,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  InventoryItemRecord,
  QuotationRecord,
} from "../../electron/preload/types";
import { PageHeader } from "../components/common/PageHeader";
import { EmptyState } from "../components/common/EmptyState";
import { ModalDialog } from "../components/common/ModalDialog";
import { api } from "../services/api";
import { formatCurrency } from "../utils/formatters";

interface DraftLine {
  key: string;
  inventoryItemId: string | null;
  itemNumber: string;
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
}

const newDraftLine = (): DraftLine => ({
  key: crypto.randomUUID(),
  inventoryItemId: null,
  itemNumber: "",
  description: "",
  unit: "u",
  quantity: "1",
  unitPrice: "0",
});

export const QuoterPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [inventory, setInventory] = useState<InventoryItemRecord[]>([]);
  const [quotations, setQuotations] = useState<QuotationRecord[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [removingLineKeys, setRemovingLineKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const locale = i18n.language === "en" ? "en-US" : "es-EC";

  const load = async () => {
    setLoading(true);
    const [inventoryResult, quotationResult] = await Promise.all([
      api.getInventoryItems(),
      api.getQuotations(),
    ]);
    if (inventoryResult.success && inventoryResult.data)
      setInventory(inventoryResult.data);
    else setError(inventoryResult.error || t("quoter.loadError"));
    if (quotationResult.success && quotationResult.data)
      setQuotations(quotationResult.data);
    else setError(quotationResult.error || t("quoter.loadError"));
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredInventory = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(locale);
    return inventory.filter((item) => {
      const matchesCurrency = item.currency === currency;
      const matchesSearch =
        !query ||
        [item.itemNumber, item.name, item.description]
          .filter(Boolean)
          .some((value) => value!.toLocaleLowerCase(locale).includes(query));
      return matchesCurrency && matchesSearch;
    });
  }, [inventory, currency, search, locale]);

  const addInventoryItem = (item: InventoryItemRecord) => {
    setLines((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        inventoryItemId: item.id,
        itemNumber: item.itemNumber || "",
        description: item.name,
        unit: item.unit,
        quantity: "1",
        unitPrice: String(item.unitPrice),
      },
    ]);
    setError("");
  };

  const updateLine = (key: string, field: keyof DraftLine, value: string) =>
    setLines((current) =>
      current.map((line) =>
        line.key === key ? { ...line, [field]: value } : line,
      ),
    );

  const removeLine = (key: string) => {
    setRemovingLineKeys((current) => new Set(current).add(key));
  };

  const finishRemovingLine = (key: string) => {
    if (!removingLineKeys.has(key)) return;
    setLines((current) => current.filter((line) => line.key !== key));
    setRemovingLineKeys((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  };

  const editQuotation = (quotation: QuotationRecord) => {
    setRemovingLineKeys(new Set());
    setEditingId(quotation.id);
    setName(quotation.name);
    setClient(quotation.client || "");
    setCurrency(quotation.currency);
    setNotes(quotation.notes || "");
    setLines(
      quotation.lines.map((line) => ({
        key: line.id,
        inventoryItemId: line.inventoryItemId,
        itemNumber: line.itemNumber || "",
        description: line.description,
        unit: line.unit,
        quantity: String(line.quantity),
        unitPrice: String(line.unitPrice),
      })),
    );
    setError("");
    setNotice("");
  };

  const reset = () => {
    setEditingId(null);
    setName("");
    setClient("");
    setCurrency("USD");
    setNotes("");
    setLines([]);
    setRemovingLineKeys(new Set());
    setError("");
  };

  const cancelQuotationEdit = () => {
    if (!saving) reset();
  };

  const exportQuotationPdf = async (
    quotationId: string,
    preserveNotice = false,
  ) => {
    if (exportingId) return;
    setExportingId(quotationId);
    setError("");
    if (!preserveNotice) setNotice("");
    try {
      const language = i18n.resolvedLanguage?.startsWith("en") ? "en" : "es";
      const result = await api.exportQuotationPdf(quotationId, language);
      if (!result.success) {
        setError(result.error || t("quoter.pdfExportError"));
      } else if (result.data?.saved) {
        setNotice(t("quoter.pdfExportSuccess"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("quoter.pdfExportError"));
    } finally {
      setExportingId(null);
    }
  };

  const save = async (exportPdfAfterSave = false) => {
    if (saving || removingLineKeys.size) return;
    if (name.trim().length < 2 || !lines.length) {
      setError(t("quoter.requiredFields"));
      return;
    }
    const normalizedLines = lines.map((line) => ({
      inventoryItemId: line.inventoryItemId,
      itemNumber: line.itemNumber || null,
      description: line.description.trim(),
      unit: line.unit.trim(),
      quantity: Number(line.quantity),
      unitPrice: Number(line.unitPrice),
    }));
    if (
      normalizedLines.some(
        (line) =>
          !line.description ||
          !line.unit ||
          !Number.isFinite(line.quantity) ||
          line.quantity <= 0 ||
          !Number.isFinite(line.unitPrice) ||
          line.unitPrice < 0,
      )
    ) {
      setError(t("quoter.invalidLine"));
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    const wasEditing = Boolean(editingId);
    try {
      const result = await api.saveQuotation({
        id: editingId || undefined,
        name,
        client,
        currency,
        notes,
        lines: normalizedLines,
      });
      if (!result.success || !result.data) {
        setError(result.error || t("quoter.saveError"));
        return;
      }
      const savedQuotationId = result.data.id;
      reset();
      await load();
      setNotice(t(wasEditing ? "quoter.updated" : "quoter.saved"));
      if (exportPdfAfterSave)
        await exportQuotationPdf(savedQuotationId, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("quoter.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const deleteQuotation = async (quotation: QuotationRecord) => {
    if (!window.confirm(t("quoter.deleteConfirm", { name: quotation.name })))
      return;
    const result = await api.deleteQuotation(quotation.id);
    if (!result.success) setError(result.error || t("quoter.deleteError"));
    else {
      if (editingId === quotation.id) reset();
      setError("");
      setNotice(t("quoter.deleted"));
    }
    await load();
  };

  const total = lines.reduce((sum, line) => {
    const quantity = Number(line.quantity);
    const unitPrice = Number(line.unitPrice);
    return (
      sum + (Number.isFinite(quantity * unitPrice) ? quantity * unitPrice : 0)
    );
  }, 0);
  const field = "control w-full px-2.5 py-2 text-sm";

  return (
    <div className="page-content max-w-[1600px] space-y-6">
      <PageHeader
        title={t("quoter.title")}
        description={t("quoter.subtitle")}
      />
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </p>
      )}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(300px,0.75fr)_minmax(0,1.6fr)]">
        <section className="surface-card min-w-0 overflow-hidden">
          <div className="border-b border-slate-100 p-4 dark:border-slate-800">
            <h2 className="font-semibold">{t("quoter.inventoryTitle")}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {t("quoter.currencyItems", { currency })}
            </p>
            <label className="relative mt-3 block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("inventory.search")}
                className="control w-full py-2 pl-9 pr-3 text-sm"
              />
            </label>
          </div>
          <div className="max-h-[520px] overflow-y-auto p-2">
            {loading ? (
              <p className="p-6 text-center text-sm text-slate-500">
                {t("common.loading")}
              </p>
            ) : filteredInventory.length ? (
              <div className="space-y-1">
                {filteredInventory.map((item) => (
                  <article
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-lg p-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {item.name}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {item.itemNumber ? `${item.itemNumber} · ` : ""}
                        {item.unit} ·{" "}
                        {formatCurrency(item.unitPrice, item.currency, locale)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => addInventoryItem(item)}
                      className="icon-button shrink-0 text-teal-700 dark:text-teal-300"
                      aria-label={`${t("quoter.addLine")}: ${item.name}`}
                    >
                      <CirclePlus className="h-4 w-4" />
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                compact
                icon={Package}
                title={
                  inventory.length
                    ? t("quoter.noCurrencyItems")
                    : t("quoter.emptyInventory")
                }
              />
            )}
          </div>
        </section>

        <section
          className={`${editingId ? "hidden" : "surface-card"} min-w-0 space-y-4 p-4 sm:p-5`}
        >
          <div className="flex items-center gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300">
              <Calculator className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-semibold">
                {t(editingId ? "quoter.edit" : "quoter.new")}
              </h2>
              <p className="text-xs text-slate-500">{t("quoter.draftHelp")}</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="text-xs font-medium text-slate-500 sm:col-span-2">
              {t("quoter.name")}
              <input
                value={name}
                maxLength={200}
                onChange={(event) => setName(event.target.value)}
                className={`${field} mt-1`}
              />
            </label>
            <label className="text-xs font-medium text-slate-500">
              {t("quoter.client")}
              <input
                value={client}
                maxLength={200}
                onChange={(event) => setClient(event.target.value)}
                className={`${field} mt-1`}
              />
            </label>
            <label className="text-xs font-medium text-slate-500">
              {t("projects.table.currency")}
              <select
                value={currency}
                disabled={lines.length > 0}
                onChange={(event) => setCurrency(event.target.value)}
                className={`${field} mt-1 disabled:opacity-60`}
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              {t("quoter.lines", { count: lines.length })}
            </h3>
            <button
              type="button"
              onClick={() =>
                setLines((current) => [...current, newDraftLine()])
              }
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Plus className="mr-1 inline h-3.5 w-3.5" />
              {t("quoter.manualLine")}
            </button>
          </div>

            <div className="mx-1 max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 sm:mx-2">
            <table className="data-table w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800">
                <tr>
                  <th className="px-2.5 py-3">{t("inventory.itemNumber")}</th>
                  <th className="px-2.5 py-3">{t("matrix.description")}</th>
                  <th className="px-2.5 py-3">{t("inventory.unit")}</th>
                  <th className="px-2.5 py-3">{t("quoter.quantity")}</th>
                  <th className="px-2.5 py-3">{t("inventory.price")}</th>
                  <th className="px-2.5 py-3">{t("quoter.lineTotal")}</th>
                  <th className="px-2.5 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line) => (
                  <tr
                    key={line.key}
                    className={removingLineKeys.has(line.key) ? "quotation-line-removing" : "quotation-line-enter"}
                    onAnimationEnd={() => finishRemovingLine(line.key)}
                  >
                    <td className="px-2 py-1.5">
                      <input
                        value={line.itemNumber}
                        onChange={(event) =>
                          updateLine(line.key, "itemNumber", event.target.value)
                        }
                        className={`${field} min-w-24`}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        required
                        value={line.description}
                        onChange={(event) =>
                          updateLine(
                            line.key,
                            "description",
                            event.target.value,
                          )
                        }
                        className={`${field} min-w-40`}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        required
                        value={line.unit}
                        onChange={(event) =>
                          updateLine(line.key, "unit", event.target.value)
                        }
                        className={`${field} min-w-16`}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        required
                        type="number"
                        min="0.000001"
                        step="0.000001"
                        value={line.quantity}
                        onChange={(event) =>
                          updateLine(line.key, "quantity", event.target.value)
                        }
                        className={`${field} min-w-24`}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        required
                        type="number"
                        min="0"
                        step="0.000001"
                        value={line.unitPrice}
                        onChange={(event) =>
                          updateLine(line.key, "unitPrice", event.target.value)
                        }
                        className={`${field} min-w-28`}
                      />
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 font-semibold tabular-nums">
                      {formatCurrency(
                        (Number(line.quantity) || 0) *
                          (Number(line.unitPrice) || 0),
                        currency,
                        locale,
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        disabled={removingLineKeys.has(line.key)}
                        className="icon-button text-red-600 dark:text-red-400"
                        aria-label={t("quoter.removeLine")}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
                {!lines.length && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      {t("quoter.noLines")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <label className="block text-xs font-medium text-slate-500">
            {t("quoter.notes")}
            <textarea
              value={notes}
              maxLength={4000}
              rows={2}
              onChange={(event) => setNotes(event.target.value)}
              className={`${field} mt-1 resize-y`}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div>
              <p className="text-xs text-slate-500">{t("quoter.total")}</p>
              <p className="text-xl font-bold tabular-nums">
                {formatCurrency(total, currency, locale)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={reset}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700"
                >
                  {t("common.cancel")}
                </button>
              )}
              <button
                type="button"
                disabled={saving || removingLineKeys.size > 0 || !lines.length}
                onClick={() => void save()}
                className="action-primary disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {saving ? t("common.loading") : t("common.save")}
              </button>
              <button
                type="button"
                disabled={saving || Boolean(exportingId) || removingLineKeys.size > 0 || !lines.length}
                onClick={() => void save(true)}
                className="action-secondary disabled:opacity-50"
              >
                <FileDown className="h-4 w-4" />
                {saving || exportingId ? t("common.loading") : t("quoter.saveAndExportPdf")}
              </button>
            </div>
          </div>
        </section>
      </div>

      {editingId && (
        <ModalDialog
          title={`${t("quoter.edit")}: ${name}`}
          onClose={cancelQuotationEdit}
          width="wide"
        >
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-medium text-slate-500 sm:col-span-2">
                {t("quoter.name")}
                <input
                  required
                  value={name}
                  maxLength={200}
                  onChange={(event) => setName(event.target.value)}
                  className={`${field} mt-1`}
                />
              </label>
              <label className="text-xs font-medium text-slate-500">
                {t("quoter.client")}
                <input
                  value={client}
                  maxLength={200}
                  onChange={(event) => setClient(event.target.value)}
                  className={`${field} mt-1`}
                />
              </label>
              <label className="text-xs font-medium text-slate-500">
                {t("projects.table.currency")}
                <select
                  value={currency}
                  disabled={lines.length > 0}
                  onChange={(event) => setCurrency(event.target.value)}
                  className={`${field} mt-1 disabled:opacity-60`}
                >
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold">
                {t("quoter.lines", { count: lines.length })}
              </h3>
              <button
                type="button"
                onClick={() => setLines((current) => [...current, newDraftLine()])}
                className="action-secondary"
              >
                <Plus className="h-4 w-4" />
                {t("quoter.manualLine")}
              </button>
            </div>
            <div className="mx-1 max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 sm:mx-2">
              <table className="data-table w-full min-w-[820px] border-collapse text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className="p-2">{t("inventory.itemNumber")}</th>
                    <th className="p-2">{t("matrix.description")}</th>
                    <th className="p-2">{t("inventory.unit")}</th>
                    <th className="p-2">{t("quoter.quantity")}</th>
                    <th className="p-2">{t("inventory.price")}</th>
                    <th className="p-2">{t("quoter.lineTotal")}</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lines.map((line) => (
                    <tr
                      key={line.key}
                      className={removingLineKeys.has(line.key) ? "quotation-line-removing" : "quotation-line-enter"}
                      onAnimationEnd={() => finishRemovingLine(line.key)}
                    >
                      <td className="p-2">
                        <input
                          value={line.itemNumber}
                          onChange={(event) => updateLine(line.key, "itemNumber", event.target.value)}
                          className={`${field} min-w-24`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          required
                          value={line.description}
                          onChange={(event) => updateLine(line.key, "description", event.target.value)}
                          className={`${field} min-w-40`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          required
                          value={line.unit}
                          onChange={(event) => updateLine(line.key, "unit", event.target.value)}
                          className={`${field} min-w-16`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          required
                          type="number"
                          min="0.000001"
                          step="0.000001"
                          value={line.quantity}
                          onChange={(event) => updateLine(line.key, "quantity", event.target.value)}
                          className={`${field} min-w-24`}
                        />
                      </td>
                      <td className="p-2">
                        <input
                          required
                          type="number"
                          min="0"
                          step="0.000001"
                          value={line.unitPrice}
                          onChange={(event) => updateLine(line.key, "unitPrice", event.target.value)}
                          className={`${field} min-w-28`}
                        />
                      </td>
                      <td className="whitespace-nowrap p-2 font-semibold tabular-nums">
                        {formatCurrency(
                          (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0),
                          currency,
                          locale,
                        )}
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          onClick={() => removeLine(line.key)}
                          disabled={removingLineKeys.has(line.key)}
                          className="icon-button text-red-600 dark:text-red-400"
                          aria-label={t("quoter.removeLine")}
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label className="block text-xs font-medium text-slate-500">
              {t("quoter.notes")}
              <textarea
                value={notes}
                maxLength={4000}
                rows={3}
                onChange={(event) => setNotes(event.target.value)}
                className={`${field} mt-1 resize-y`}
              />
            </label>
            {error && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500">{t("quoter.total")}</p>
                <p className="text-xl font-bold tabular-nums">
                  {formatCurrency(total, currency, locale)}
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={cancelQuotationEdit} disabled={saving} className="action-secondary">
                  {t("common.cancel")}
                </button>
                <button type="button" onClick={() => void save()} disabled={saving || removingLineKeys.size > 0 || !lines.length} className="action-primary disabled:opacity-50">
                  <Check className="h-4 w-4" />
                  {saving ? t("common.loading") : t("common.save")}
                </button>
                <button type="button" onClick={() => void save(true)} disabled={saving || Boolean(exportingId) || removingLineKeys.size > 0 || !lines.length} className="action-secondary disabled:opacity-50">
                  <FileDown className="h-4 w-4" />
                  {saving || exportingId ? t("common.loading") : t("quoter.saveAndExportPdf")}
                </button>
              </div>
            </div>
          </div>
        </ModalDialog>
      )}

      <section className="surface-card overflow-hidden">
        <div className="border-b border-slate-100 p-4 dark:border-slate-800">
          <h2 className="font-semibold">{t("quoter.savedTitle")}</h2>
        </div>
        {quotations.length ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {quotations.map((quotation) => (
              <article
                key={quotation.id}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{quotation.name}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {quotation.client || t("quoter.noClient")} ·{" "}
                      {quotation.lines.length} {t("inventory.itemsCount")} ·{" "}
                      {formatCurrency(
                        quotation.lines.reduce(
                          (sum, line) => sum + line.totalPrice,
                          0,
                        ),
                        quotation.currency,
                        locale,
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={Boolean(exportingId)}
                    onClick={() => void exportQuotationPdf(quotation.id)}
                    className="icon-button disabled:opacity-50"
                    aria-label={`${t("quoter.exportPdf")}: ${quotation.name}`}
                    title={t("quoter.exportPdf")}
                  >
                    <FileDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => editQuotation(quotation)}
                    className="icon-button"
                    aria-label={`${t("common.edit")}: ${quotation.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteQuotation(quotation)}
                    className="icon-button text-red-600 dark:text-red-400"
                    aria-label={`${t("common.delete")}: ${quotation.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState compact icon={FileText} title={t("quoter.noSaved")} />
        )}
      </section>
    </div>
  );
};
