import type { QuotationRecord } from "../preload/types";

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

export function buildQuotationPdfHtml(
  quotation: QuotationRecord,
  language: "es" | "en",
  companyLogoDataUrl: string | null = null,
): string {
  const labels =
    language === "en"
      ? {
          title: "Quotation",
          date: "Date",
          client: "Client",
          item: "Item",
          unit: "Unit",
          quantity: "Quantity",
          unitPrice: "Unit price",
          lineTotal: "Line total",
          total: "Total",
          notes: "Notes",
          noClient: "Not specified",
        }
      : {
          title: "Cotización",
          date: "Fecha",
          client: "Cliente",
          item: "Item",
          unit: "Unidad",
          quantity: "Cantidad",
          unitPrice: "Precio unitario",
          lineTotal: "Total",
          total: "Total de la cotización",
          notes: "Notas",
          noClient: "No especificado",
        };
  const locale = language === "en" ? "en-US" : "es-EC";
  const currency = (amount: number) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: quotation.currency,
    }).format(amount);
  const createdDate = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(new Date(quotation.createdAt));
  const rows = quotation.lines
    .map(
      (line) => `<tr>
        <td>${escapeHtml(line.description)}</td>
        <td>${escapeHtml(line.unit)}</td>
        <td class="number">${line.quantity.toLocaleString(locale)}</td>
        <td class="number">${currency(line.unitPrice)}</td>
        <td class="number">${currency(line.totalPrice)}</td>
      </tr>`,
    )
    .join("");
  const total = quotation.lines.reduce((sum, line) => sum + line.totalPrice, 0);

  return `<!doctype html>
<html lang="${language}">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(quotation.name)} · Cotizfy</title>
  <style>
    @page { size: A4 portrait; margin: 16mm 14mm; }
    * { box-sizing: border-box; }
    body { color: #172033; font: 10pt Arial, sans-serif; margin: 0; }
    header { border-bottom: 2px solid #1032cf; margin-bottom: 22px; padding-bottom: 14px; position:relative; }
    .company-logo { position:absolute; top:0; right:0; max-width:130px; max-height:56px; object-fit:contain; }
    .header-content { padding-right:150px; }
    .brand { color: #1032cf; font-size: 11pt; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
    h1 { font-size: 22pt; margin: 10px 0 14px; }
    .meta { color: #475569; display: flex; gap: 28px; }
    .meta strong { color: #172033; display: block; font-size: 8pt; margin-bottom: 4px; text-transform: uppercase; }
    table { border-collapse: collapse; margin-top: 22px; width: 100%; }
    thead { display: table-header-group; }
    th { background: #f1f5f9; color: #334155; font-size: 8pt; text-align: left; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; vertical-align: top; }
    td { font-size: 8.5pt; }
    tr { break-inside: avoid; }
    .number { text-align: right; white-space: nowrap; }
    .totals { display: flex; justify-content: flex-end; margin-top: 18px; }
    .total { border-top: 2px solid #1032cf; min-width: 220px; padding: 12px 4px 0; text-align: right; }
    .total span { color: #475569; display: block; font-size: 9pt; margin-bottom: 5px; }
    .total strong { color: #1032cf; font-size: 17pt; }
    .notes { border-top: 1px solid #e2e8f0; margin-top: 25px; padding-top: 12px; white-space: pre-wrap; }
    .notes strong { display: block; margin-bottom: 6px; }
  </style>
</head>
<body>
  <header>
    ${companyLogoDataUrl ? `<img class="company-logo" src="${escapeHtml(companyLogoDataUrl)}" alt="Company logo" />` : ""}
    <div class="header-content"><div class="brand">Cotizfy</div>
    <h1>${escapeHtml(quotation.name)}</h1>
    <div class="meta">
      <div><strong>${labels.date}</strong>${escapeHtml(createdDate)}</div>
      <div><strong>${labels.client}</strong>${escapeHtml(quotation.client || labels.noClient)}</div>
    </div></div>
  </header>
  <table>
    <thead><tr>
      <th>${labels.item}</th><th>${labels.unit}</th>
      <th class="number">${labels.quantity}</th><th class="number">${labels.unitPrice}</th>
      <th class="number">${labels.lineTotal}</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="totals"><div class="total"><span>${labels.total}</span><strong>${currency(total)}</strong></div></div>
  ${quotation.notes ? `<section class="notes"><strong>${labels.notes}</strong>${escapeHtml(quotation.notes)}</section>` : ""}
</body>
</html>`;
}
