import React, { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

interface ModalDialogProps {
  title: string;
  description?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  width?: "sm" | "md" | "lg" | "xl" | "wide";
  bodyClassName?: string;
}

const widthClasses: Record<NonNullable<ModalDialogProps["width"]>, string> = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  wide: "max-w-6xl",
};

export const ModalDialog: React.FC<ModalDialogProps> = ({
  title,
  description,
  onClose,
  children,
  width = "md",
  bodyClassName = "min-h-0 overflow-y-auto p-5 sm:p-6",
}) => {
  const { t } = useTranslation();
  const titleId = useId();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className="modal-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal-panel surface-card flex max-h-[92vh] w-full ${widthClasses[width]} flex-col overflow-hidden shadow-2xl`}
      >
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-base font-semibold">
              {title}
            </h2>
            {description && (
              <div className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                {description}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-button shrink-0"
            aria-label={t("common.close")}
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className={bodyClassName}>{children}</div>
      </section>
    </div>,
    document.body,
  );
};
