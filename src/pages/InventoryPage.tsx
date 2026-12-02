import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import type { InventoryItemRecord } from "../../electron/preload/types";
import { PageHeader } from "../components/common/PageHeader";
import { EmptyState } from "../components/common/EmptyState";
import { ModalDialog } from "../components/common/ModalDialog";
import { api } from "../services/api";
import { formatCurrency } from "../utils/formatters";

const emptyForm = {
  itemNumber: "",
  name: "",
  description: "",
  unit: "u",
  unitPrice: "0",
  currency: "USD",
};

export const InventoryPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [items, setItems] = useState<InventoryItemRecord[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingItem, setEditingItem] = useState<InventoryItemRecord | null>(null);
  const [editForm, setEditForm] = useState(emptyForm);
  const [editError, setEditError] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const locale = i18n.language === "en" ? "en-US" : "es-EC";

  const load = async () => {
    setLoading(true);
    const result = await api.getInventoryItems();
    if (result.success && result.data) setItems(result.data);
    else setError(result.error || t("inventory.loadError"));
    setLoading(false);
  };

  useEffect(() => {
    void load();
  }, []);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(locale);
    if (!query) return items;
    return items.filter((item) =>
      [item.itemNumber, item.name, item.description, item.unit]
        .filter(Boolean)
        .some((value) => value!.toLocaleLowerCase(locale).includes(query)),
    );
  }, [items, search, locale]);

  const reset = () => {
    setForm(emptyForm);
    setError("");
  };

  const edit = (item: InventoryItemRecord) => {
    setEditingItem(item);
    setEditForm({
      itemNumber: item.itemNumber || "",
      name: item.name,
      description: item.description || "",
      unit: item.unit,
      unitPrice: String(item.unitPrice),
      currency: item.currency,
    });
    setEditError("");
    setNotice("");
  };

  const closeEdit = () => {
    if (editSaving) return;
    setEditingItem(null);
    setEditError("");
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const unitPrice = Number(form.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setError(t("inventory.invalidPrice"));
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await api.saveInventoryItem({
        itemNumber: form.itemNumber,
        name: form.name,
        description: form.description,
        unit: form.unit,
        unitPrice,
        currency: form.currency,
      });
      if (!result.success) {
        setError(result.error || t("inventory.saveError"));
        return;
      }
      reset();
      await load();
      setNotice(t("inventory.created"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("inventory.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingItem || editSaving) return;
    const unitPrice = Number(editForm.unitPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      setEditError(t("inventory.invalidPrice"));
      return;
    }
    setEditSaving(true);
    setEditError("");
    try {
      const result = await api.saveInventoryItem({
        id: editingItem.id,
        itemNumber: editForm.itemNumber,
        name: editForm.name,
        description: editForm.description,
        unit: editForm.unit,
        unitPrice,
        currency: editForm.currency,
      });
      if (!result.success) {
        setEditError(result.error || t("inventory.saveError"));
        return;
      }
      setEditingItem(null);
      setNotice(t("inventory.updated"));
      await load();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("inventory.saveError"));
    } finally {
      setEditSaving(false);
    }
  };

  const remove = async (item: InventoryItemRecord) => {
    if (!window.confirm(t("inventory.deleteConfirm", { name: item.name })))
      return;
    const result = await api.deleteInventoryItem(item.id);
    if (!result.success) setError(result.error || t("inventory.deleteError"));
    else {
      setError("");
      setNotice(t("inventory.deleted"));
    }
    await load();
  };

  const field = "control mt-1.5 w-full px-3 py-2.5 text-sm";

  return (
    <div className="page-content max-w-[1500px] space-y-6">
      <PageHeader
        title={t("inventory.title")}
        description={t("inventory.subtitle")}
        action={
          <span className="rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            {items.length} {t("inventory.itemsCount")}
          </span>
        }
      />

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}

      <form onSubmit={save} className="surface-card space-y-4 p-5">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              <Package className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-semibold">
                {t("inventory.addItem")}
              </h2>
              <p className="text-xs text-slate-500">
                {t("inventory.formHelp")}
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="text-xs font-medium text-slate-500">
            {t("inventory.itemNumber")}
            <input
              value={form.itemNumber}
              maxLength={120}
              onChange={(event) =>
                setForm({ ...form, itemNumber: event.target.value })
              }
              className={field}
            />
          </label>
          <label className="text-xs font-medium text-slate-500 sm:col-span-2">
            {t("inventory.name")}
            <input
              required
              minLength={2}
              maxLength={300}
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
              className={field}
            />
          </label>
          <label className="text-xs font-medium text-slate-500">
            {t("inventory.unit")}
            <input
              required
              maxLength={80}
              value={form.unit}
              onChange={(event) =>
                setForm({ ...form, unit: event.target.value })
              }
              className={field}
            />
          </label>
          <label className="text-xs font-medium text-slate-500">
            {t("inventory.price")}
            <input
              required
              type="number"
              min="0"
              step="0.000001"
              value={form.unitPrice}
              onChange={(event) =>
                setForm({ ...form, unitPrice: event.target.value })
              }
              className={field}
            />
          </label>
          <label className="text-xs font-medium text-slate-500">
            {t("projects.table.currency")}
            <select
              value={form.currency}
              onChange={(event) =>
                setForm({ ...form, currency: event.target.value })
              }
              className={field}
            >
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </label>
          <label className="text-xs font-medium text-slate-500 sm:col-span-2 xl:col-span-5">
            {t("inventory.description")}
            <input
              maxLength={2000}
              value={form.description}
              onChange={(event) =>
                setForm({ ...form, description: event.target.value })
              }
              className={field}
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              disabled={saving}
              className="action-primary min-h-10 flex-1 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {saving ? t("common.loading") : t("common.save")}
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </form>

      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
          <div className="flex items-center gap-2 font-semibold">
            <Archive className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            {t("inventory.catalog")}
          </div>
          <label className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("inventory.search")}
              className="control w-full py-2 pl-9 pr-3 text-sm"
            />
          </label>
        </div>
        {loading ? (
          <p role="status" className="p-10 text-center text-sm text-slate-500">
            {t("common.loading")}
          </p>
        ) : filteredItems.length ? (
          <div className="max-w-full overflow-x-auto">
            <table className="data-table w-full min-w-[900px] border-collapse text-left">
              <thead className="bg-slate-50 dark:bg-slate-800">
                <tr>
                  <th className="px-4 py-3.5 sm:px-5">
                    {t("inventory.itemNumber")}
                  </th>
                  <th className="px-4 py-3.5 sm:px-5">
                    {t("inventory.name")}
                  </th>
                  <th className="px-4 py-3.5 sm:px-5">
                    {t("inventory.unit")}
                  </th>
                  <th className="px-4 py-3.5 sm:px-5">
                    {t("inventory.price")}
                  </th>
                  <th className="px-4 py-3.5 sm:px-5">
                    {t("inventory.source")}
                  </th>
                  <th className="px-4 py-3.5 sm:px-5">
                    {t("projects.table.actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredItems.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3 sm:px-5 font-mono text-xs">
                      {item.itemNumber || "—"}
                    </td>
                    <td className="px-4 py-3 sm:px-5">
                      <p className="font-medium">{item.name}</p>
                      {item.description && item.description !== item.name && (
                        <p className="mt-1 max-w-lg truncate text-xs text-slate-500">
                          {item.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 sm:px-5">{item.unit}</td>
                    <td className="px-4 py-3 sm:px-5 font-semibold tabular-nums">
                      {formatCurrency(item.unitPrice, item.currency, locale)}
                    </td>
                    <td className="px-4 py-3 sm:px-5">
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {t(
                          item.sourceBudgetItemId
                            ? "inventory.fromMatrix"
                            : "inventory.manual",
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3 sm:px-5">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => edit(item)}
                          className="icon-button"
                          aria-label={`${t("common.edit")}: ${item.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void remove(item)}
                          className="icon-button text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
                          aria-label={`${t("common.delete")}: ${item.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Package}
            title={items.length ? t("inventory.noResults") : t("inventory.empty")}
          />
        )}
      </section>
      {editingItem && (
        <ModalDialog
          title={`${t("common.edit")}: ${editingItem.name}`}
          onClose={closeEdit}
          width="lg"
        >
          <form onSubmit={(event) => void saveEdit(event)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-500">
                {t("inventory.itemNumber")}
                <input
                  value={editForm.itemNumber}
                  maxLength={120}
                  onChange={(event) =>
                    setEditForm({ ...editForm, itemNumber: event.target.value })
                  }
                  className={field}
                />
              </label>
              <label className="text-xs font-medium text-slate-500 sm:col-span-2">
                {t("inventory.name")}
                <input
                  required
                  minLength={2}
                  maxLength={300}
                  value={editForm.name}
                  onChange={(event) =>
                    setEditForm({ ...editForm, name: event.target.value })
                  }
                  className={field}
                />
              </label>
              <label className="text-xs font-medium text-slate-500">
                {t("inventory.unit")}
                <input
                  required
                  maxLength={80}
                  value={editForm.unit}
                  onChange={(event) =>
                    setEditForm({ ...editForm, unit: event.target.value })
                  }
                  className={field}
                />
              </label>
              <label className="text-xs font-medium text-slate-500">
                {t("inventory.price")}
                <input
                  required
                  type="number"
                  min="0"
                  step="0.000001"
                  value={editForm.unitPrice}
                  onChange={(event) =>
                    setEditForm({ ...editForm, unitPrice: event.target.value })
                  }
                  className={field}
                />
              </label>
              <label className="text-xs font-medium text-slate-500">
                {t("projects.table.currency")}
                <select
                  value={editForm.currency}
                  onChange={(event) =>
                    setEditForm({ ...editForm, currency: event.target.value })
                  }
                  className={field}
                >
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-500 sm:col-span-2">
                {t("inventory.description")}
                <input
                  maxLength={2000}
                  value={editForm.description}
                  onChange={(event) =>
                    setEditForm({ ...editForm, description: event.target.value })
                  }
                  className={field}
                />
              </label>
            </div>
            {editError && (
              <p
                role="alert"
                className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
              >
                {editError}
              </p>
            )}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={closeEdit}
                className="action-secondary"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="action-primary disabled:opacity-50"
              >
                {editSaving ? t("common.loading") : t("common.save")}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
};
