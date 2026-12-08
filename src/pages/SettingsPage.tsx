import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Globe,
  Database,
  Cpu,
  CheckCircle2,
  RefreshCw,
  XCircle,
  Sun,
  Moon,
  Laptop,
  Palette,
  ImagePlus,
  Trash2,
} from "lucide-react";
import { switchLanguage } from "../i18n";
import { api, checkDatabase } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import type { ColorPalette, ThemeMode } from "../../electron/preload/types";
import { PageHeader } from "../components/common/PageHeader";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
async function detectLogoMimeType(file: File): Promise<string | null> {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a &&
    bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) return "image/webp";
  return null;
}

function readLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Invalid logo file"));
    reader.onerror = () => reject(reader.error || new Error("Could not read logo file"));
    reader.onabort = () => reject(new Error("Logo file reading was cancelled"));
    reader.readAsDataURL(file);
  });
}

async function validateLogoImage(dataUrl: string): Promise<void> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("The selected file could not be loaded as an image"));
    image.src = dataUrl;
  });
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("The selected file is not a supported image");
  }
}

function normalizeLogoDataUrl(rawDataUrl: string, mimeType: string): string {
  const separator = rawDataUrl.indexOf(",");
  if (!rawDataUrl.startsWith("data:") || separator < 0) {
    throw new Error("Invalid logo data URL");
  }
  const base64 = rawDataUrl.slice(separator + 1);
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error("Invalid logo image data");
  }
  return `data:${mimeType};base64,${base64}`;
}

export const SettingsPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { theme, effectiveTheme, setTheme, palette, setPalette } = useTheme();
  const [dbStatus, setDbStatus] = useState<{
    connected: boolean;
    message?: string;
  } | null>(null);
  const [checking, setChecking] = useState<boolean>(false);
  const [savedLangNotice, setSavedLangNotice] = useState<boolean>(false);
  const [savedThemeNotice, setSavedThemeNotice] = useState<boolean>(false);
  const [savedPaletteNotice, setSavedPaletteNotice] = useState<boolean>(false);
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoNotice, setLogoNotice] = useState<
    "saved" | "invalidType" | "tooLarge" | "readError" | "decodeError" | "saveError" | null
  >(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const logoOperationRef = useRef(0);

  useEffect(() => {
    const operation = logoOperationRef.current;
    api.getCompanyLogo()
      .then((logo) => {
        if (operation === logoOperationRef.current) setCompanyLogo(logo);
      })
      .catch(() => {
        if (operation === logoOperationRef.current) setCompanyLogo(null);
      });
  }, []);

  const handleLogoFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      setLogoNotice("tooLarge");
      if (logoInputRef.current) logoInputRef.current.value = "";
      return;
    }
    const operation = ++logoOperationRef.current;
    const previousLogo = companyLogo;
    setLogoBusy(true);
    setLogoNotice(null);
    let failureNotice: "invalidType" | "readError" | "decodeError" | "saveError" = "readError";
    try {
      const mimeType = await detectLogoMimeType(file);
      if (!mimeType) {
        failureNotice = "invalidType";
        throw new Error("Unsupported logo image format");
      }
      const rawDataUrl = await readLogoFile(file);
      const dataUrl = normalizeLogoDataUrl(rawDataUrl, mimeType);
      failureNotice = "decodeError";
      await validateLogoImage(dataUrl);
      // Show the decoded image immediately; revert to the previous logo if SQLite save fails.
      setCompanyLogo(dataUrl);
      failureNotice = "saveError";
      if (!(await api.setCompanyLogo(dataUrl))) throw new Error("Could not save logo");
      if (operation === logoOperationRef.current) setLogoNotice("saved");
    } catch (error) {
      console.error("Failed to update company logo:", error);
      if (operation === logoOperationRef.current) {
        setCompanyLogo(previousLogo);
        setLogoNotice(failureNotice);
      }
    } finally {
      if (operation === logoOperationRef.current) setLogoBusy(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  const removeCompanyLogo = async () => {
    const operation = ++logoOperationRef.current;
    const previousLogo = companyLogo;
    setLogoBusy(true);
    setLogoNotice(null);
    setCompanyLogo(null);
    try {
      if (!(await api.setCompanyLogo(null))) throw new Error("Could not remove logo");
      if (operation === logoOperationRef.current) setLogoNotice("saved");
    } catch {
      if (operation === logoOperationRef.current) {
        setCompanyLogo(previousLogo);
        setLogoNotice("saveError");
      }
    } finally {
      if (operation === logoOperationRef.current) setLogoBusy(false);
    }
  };

  const testDb = async () => {
    setChecking(true);
    const res = await checkDatabase();
    setDbStatus(res);
    setChecking(false);
  };

  useEffect(() => {
    testDb();
  }, []);

  const handleLangChange = async (lng: "es" | "en") => {
    await switchLanguage(lng);
    setSavedLangNotice(true);
    setTimeout(() => setSavedLangNotice(false), 2500);
  };

  const handleThemeChange = (newTheme: ThemeMode) => {
    setTheme(newTheme);
    setSavedThemeNotice(true);
    setTimeout(() => setSavedThemeNotice(false), 2500);
  };

  return (
    <div className="page-content max-w-5xl space-y-7 transition-colors">
      <PageHeader
        title={t("settings.title")}
        description={t("settings.subtitle")}
      />

      {savedThemeNotice && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-lg text-sm flex items-center space-x-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>{t("settings.appearance.changedNotification")}</span>
        </div>
      )}

      {savedPaletteNotice && (
        <div className="flex items-center space-x-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>{t("settings.appearance.paletteChanged")}</span>
        </div>
      )}

      {savedLangNotice && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-lg text-sm flex items-center space-x-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>{t("settings.language.changedNotification")}</span>
        </div>
      )}

      {/* Theme & Appearance Section */}
      <div className="surface-card space-y-4 p-6 transition-colors">
        <div className="flex items-center space-x-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950 text-teal-600 dark:text-teal-400 flex items-center justify-center">
            <Palette className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {t("settings.appearance.title")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("settings.appearance.description")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
          {/* Light Mode */}
          <button
            type="button"
            onClick={() => handleThemeChange("light")}
            aria-pressed={theme === "light"}
            className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-all ${
              theme === "light"
                ? "border-teal-500 bg-teal-50/40 dark:bg-teal-950/20 ring-2 ring-teal-500/20"
                : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/60"
            }`}
          >
            <div className="flex items-center justify-between w-full mb-3">
              <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Sun className="w-4 h-4" />
              </div>
              {theme === "light" && (
                <CheckCircle2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
              )}
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white text-sm">
                {t("settings.appearance.light")}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t("settings.appearance.lightDesc")}
              </p>
            </div>
          </button>

          {/* Dark Mode */}
          <button
            type="button"
            onClick={() => handleThemeChange("dark")}
            aria-pressed={theme === "dark"}
            className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-all ${
              theme === "dark"
                ? "border-teal-500 bg-teal-50/40 dark:bg-teal-950/20 ring-2 ring-teal-500/20"
                : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/60"
            }`}
          >
            <div className="flex items-center justify-between w-full mb-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                <Moon className="w-4 h-4" />
              </div>
              {theme === "dark" && (
                <CheckCircle2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
              )}
            </div>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white text-sm">
                {t("settings.appearance.dark")}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t("settings.appearance.darkDesc")}
              </p>
            </div>
          </button>

          {/* System Mode */}
          <button
            type="button"
            onClick={() => handleThemeChange("system")}
            aria-pressed={theme === "system"}
            className={`p-4 rounded-xl border text-left flex flex-col justify-between transition-all ${
              theme === "system"
                ? "border-teal-500 bg-teal-50/40 dark:bg-teal-950/20 ring-2 ring-teal-500/20"
                : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/60"
            }`}
          >
            <div className="flex items-center justify-between w-full mb-3">
              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
                <Laptop className="w-4 h-4" />
              </div>
              {theme === "system" && (
                <CheckCircle2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
              )}
            </div>
            <div>
              <div className="flex items-center space-x-1.5">
                <p className="font-semibold text-slate-900 dark:text-white text-sm">
                  {t("settings.appearance.system")}
                </p>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 uppercase font-mono">
                  {effectiveTheme}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t("settings.appearance.systemDesc")}
              </p>
            </div>
          </button>
        </div>
      </div>

      <div className="surface-card space-y-4 p-6 transition-colors">
        <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            {t("settings.appearance.paletteTitle")}
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t("settings.appearance.paletteDescription")}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              [
                "classic",
                t("settings.appearance.paletteClassic"),
                [
                  "#0d9488",
                  "#2563eb",
                  "#f59e0b",
                  "#8b5cf6",
                  "#ec4899",
                  "#14b8a6",
                ],
              ],
              [
                "bolton",
                "Bolton",
                [
                  "#1032CF",
                  "#E06D22",
                  "#141414",
                  "#5771E8",
                  "#F29C63",
                  "#6B6B6B",
                ],
              ],
            ] as [ColorPalette, string, string[]][]
          ).map(([id, label, colors]) => (
            <button
              key={id}
              type="button"
              aria-pressed={palette === id}
              onClick={() => {
                setPalette(id);
                setSavedPaletteNotice(true);
                setTimeout(() => setSavedPaletteNotice(false), 2500);
              }}
              className="palette-choice rounded-xl border p-4 text-left transition"
            >
              <span className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {label}
                </span>
                <span className="text-xs text-slate-500">
                  {palette === id
                    ? t("settings.appearance.paletteSelected")
                    : ""}
                </span>
              </span>
              <span className="mt-3 flex gap-2">
                {colors.map((color) => (
                  <span
                    key={color}
                    className="h-7 flex-1 rounded-md"
                    style={{ backgroundColor: color }}
                  />
                ))}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Language Section */}
      <div className="surface-card space-y-4 p-6 transition-colors">
        <div className="flex items-center space-x-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-teal-50 dark:bg-teal-950 text-teal-600 dark:text-teal-400 flex items-center justify-center">
            <Globe className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {t("settings.language.title")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("settings.language.description")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <button
            type="button"
            onClick={() => handleLangChange("es")}
            className={`p-4 rounded-xl border text-left flex items-center justify-between transition-all ${
              i18n.language === "es"
                ? "border-teal-500 bg-teal-50/40 dark:bg-teal-950/20 ring-2 ring-teal-500/20"
                : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/60"
            }`}
          >
            <div>
              <p className="font-semibold text-slate-900 dark:text-white text-sm">
                {t("settings.language.es")}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Español (Predeterminado)
              </p>
            </div>
            {i18n.language === "es" && (
              <CheckCircle2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => handleLangChange("en")}
            className={`p-4 rounded-xl border text-left flex items-center justify-between transition-all ${
              i18n.language === "en"
                ? "border-teal-500 bg-teal-50/40 dark:bg-teal-950/20 ring-2 ring-teal-500/20"
                : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/60"
            }`}
          >
            <div>
              <p className="font-semibold text-slate-900 dark:text-white text-sm">
                {t("settings.language.en")}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                English (US)
              </p>
            </div>
            {i18n.language === "en" && (
              <CheckCircle2 className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            )}
          </button>
        </div>
      </div>

      <section className="surface-card space-y-4 p-6 transition-colors">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400"><ImagePlus className="h-4 w-4" /></div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">{t("settings.companyLogo.title")}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t("settings.companyLogo.description")}</p>
          </div>
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-h-24 min-w-48 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
            {companyLogo ? <img src={companyLogo} alt={t("settings.companyLogo.previewAlt")} className="max-h-20 max-w-56 object-contain" /> : <span className="text-sm text-slate-500 dark:text-slate-400">{t("settings.companyLogo.noLogo")}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(event) => void handleLogoFile(event.target.files?.[0])} />
            <button type="button" disabled={logoBusy} onClick={() => logoInputRef.current?.click()} className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500">
              <ImagePlus className="h-4 w-4" />{t(companyLogo ? "settings.companyLogo.change" : "settings.companyLogo.choose")}
            </button>
            {companyLogo && <button type="button" disabled={logoBusy} onClick={() => void removeCompanyLogo()} className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"><Trash2 className="h-4 w-4" />{t("settings.companyLogo.remove")}</button>}
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{t("settings.companyLogo.fileHelp")}</p>
        {logoNotice && <p role={logoNotice === "saved" ? "status" : "alert"} className={`text-sm ${logoNotice === "saved" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>{t(`settings.companyLogo.${logoNotice}`)}</p>}
      </section>

      {/* SQLite & Prisma Database Section */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-4 transition-colors">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {t("settings.database.title")}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t("settings.database.description")}
              </p>
            </div>
          </div>
          <button
            onClick={testDb}
            disabled={checking}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`}
            />
            <span>{t("settings.database.checkButton")}</span>
          </button>
        </div>

        <div className="flex items-center space-x-3 p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
          {dbStatus?.connected ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-slate-700 dark:text-slate-200 font-medium">
                {t("settings.database.connected")}
              </span>
              <span className="text-slate-400 dark:text-slate-500">
                ({dbStatus.message})
              </span>
            </>
          ) : (
            <>
              <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
              <span className="text-red-700 dark:text-red-400 font-medium">
                {t("settings.database.error")}
              </span>
              <span className="text-red-500">
                ({dbStatus?.message || t("settings.database.unavailable")})
              </span>
            </>
          )}
        </div>
      </div>

      {/* System info */}
      <div className="surface-card space-y-4 p-6 transition-colors">
        <div className="flex items-center space-x-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {t("settings.systemInfo.title")}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t("settings.systemInfo.description")}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 block">
              {t("settings.systemInfo.desktopEngine")}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Electron
            </span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 block">
              {t("settings.systemInfo.frontend")}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              React 18 + Vite
            </span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 block">
              {t("settings.systemInfo.orm")}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Prisma 5.22 + SQLite
            </span>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 dark:text-slate-500 block">
              {t("settings.systemInfo.internationalization")}
            </span>
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              i18next (ES/EN)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
