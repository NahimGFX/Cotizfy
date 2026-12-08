import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import path from "path";

export const COMPARISON_ARCHIVE_EXTENSIONS = [".cotz", ".cotizfy"] as const;

export function isComparisonArchiveFilePath(filePath: string): boolean {
  return COMPARISON_ARCHIVE_EXTENSIONS.includes(
    path.extname(filePath).toLocaleLowerCase() as (typeof COMPARISON_ARCHIVE_EXTENSIONS)[number],
  );
}

const text = z.string().trim().min(1).max(100000);
const nullableText = z.string().max(100000).nullable();
const nonNegative = z.number().finite().nonnegative();

export const comparisonArchiveSchema = z
  .object({
    format: z.literal("cotizfy-comparison"),
    version: z.literal(1),
    exportedAt: z.string().datetime(),
    project: z.object({
      name: text,
      description: nullableText,
      client: nullableText,
      currency: z.string().regex(/^[A-Z]{3}$/),
    }),
    suppliers: z
      .array(
        z.object({
          name: text,
          contact: nullableText,
          email: nullableText,
          phone: nullableText,
          color: nullableText,
        }),
      )
      .max(500),
    items: z
      .array(
        z.object({
          itemNumber: text,
          description: z.string().max(100000),
          quantity: nonNegative,
          unit: z.string().max(100000),
          quotes: z
            .array(
              z.object({
                supplierName: text,
                unitPrice: nonNegative,
                totalPrice: nonNegative,
                notes: nullableText,
              }),
            )
            .max(500),
        }),
      )
      .min(1)
      .max(10000),
  })
  .superRefine((archive, context) => {
    const supplierNames = new Set<string>();
    archive.suppliers.forEach((supplier, index) => {
      const key = supplier.name.toLocaleLowerCase();
      if (supplierNames.has(key))
        context.addIssue({
          code: "custom",
          path: ["suppliers", index, "name"],
          message: "Supplier names must be unique.",
        });
      supplierNames.add(key);
    });

    const itemNumbers = new Set<string>();
    archive.items.forEach((item, itemIndex) => {
      const itemKey = item.itemNumber.toLocaleLowerCase();
      if (itemNumbers.has(itemKey))
        context.addIssue({
          code: "custom",
          path: ["items", itemIndex, "itemNumber"],
          message: "Item identifiers must be unique.",
        });
      itemNumbers.add(itemKey);

      const itemSupplierNames = new Set<string>();
      item.quotes.forEach((quote, quoteIndex) => {
        const supplierKey = quote.supplierName.toLocaleLowerCase();
        if (!supplierNames.has(supplierKey))
          context.addIssue({
            code: "custom",
            path: ["items", itemIndex, "quotes", quoteIndex, "supplierName"],
            message: "Every quote must reference a supplier in this project.",
          });
        if (itemSupplierNames.has(supplierKey))
          context.addIssue({
            code: "custom",
            path: ["items", itemIndex, "quotes", quoteIndex, "supplierName"],
            message: "An item cannot contain duplicate supplier quotes.",
          });
        itemSupplierNames.add(supplierKey);
      });
    });
  });

export type ComparisonArchive = z.infer<typeof comparisonArchiveSchema>;

export function parseComparisonArchive(value: unknown): ComparisonArchive {
  if (
    !value ||
    typeof value !== "object" ||
    (value as { format?: unknown }).format !== "cotizfy-comparison"
  )
    throw new Error("This is not a Cotizfy comparison archive.");
  if ((value as { version?: unknown }).version !== 1)
    throw new Error("Unsupported archive version. This version supports format version 1.");
  const result = comparisonArchiveSchema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues
      .slice(0, 5)
      .map((issue) => issue.message)
      .join(" ");
    throw new Error(`Invalid or incompatible Cotizfy comparison file. ${details}`);
  }
  return result.data;
}

export async function createComparisonArchive(
  prisma: PrismaClient,
  projectId: string,
): Promise<ComparisonArchive> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      suppliers: {
        include: { supplier: true },
        orderBy: { orderIndex: "asc" },
      },
      items: {
        include: { quotes: { include: { supplier: true } } },
        orderBy: { orderIndex: "asc" },
      },
    },
  });
  if (!project) throw new Error("Project not found.");

  const supplierIds = new Set(project.suppliers.map((link) => link.supplierId));
  const archive = {
    format: "cotizfy-comparison" as const,
    version: 1 as const,
    exportedAt: new Date().toISOString(),
    project: {
      name: project.name,
      description: project.description,
      client: project.client,
      currency: project.currency,
    },
    suppliers: project.suppliers.map(({ supplier }) => ({
      name: supplier.name,
      contact: supplier.contact,
      email: supplier.email,
      phone: supplier.phone,
      color: supplier.color,
    })),
    items: project.items.map((item) => ({
      itemNumber: item.itemNumber,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      quotes: item.quotes
        .filter((quote) => supplierIds.has(quote.supplierId))
        .map((quote) => ({
          supplierName: quote.supplier.name,
          unitPrice: quote.unitPrice,
          totalPrice: quote.totalPrice,
          notes: quote.notes,
        })),
    })),
  };
  return parseComparisonArchive(archive);
}

export async function restoreComparisonArchive(
  prisma: PrismaClient,
  rawArchive: unknown,
): Promise<{ projectId: string; projectName: string; itemCount: number; supplierCount: number }> {
  const archive = parseComparisonArchive(rawArchive);
  return prisma.$transaction(async (tx) => {
    const existingSuppliers = await tx.supplier.findMany();
    const supplierCandidatesByName = new Map<
      string,
      (typeof existingSuppliers)[number][]
    >();
    for (const supplier of existingSuppliers) {
      const key = supplier.name.trim().toLocaleLowerCase();
      const candidates = supplierCandidatesByName.get(key) || [];
      candidates.push(supplier);
      supplierCandidatesByName.set(key, candidates);
    }
    const supplierByArchiveName = new Map<
      string,
      (typeof existingSuppliers)[number]
    >();
    const suppliers = [];
    for (const sourceSupplier of archive.suppliers) {
      const key = sourceSupplier.name.trim().toLocaleLowerCase();
      let supplier = supplierCandidatesByName.get(key)?.find(
        (candidate) =>
          candidate.name === sourceSupplier.name &&
          candidate.contact === sourceSupplier.contact &&
          candidate.email === sourceSupplier.email &&
          candidate.phone === sourceSupplier.phone &&
          candidate.color === sourceSupplier.color,
      );
      if (!supplier) {
        supplier = await tx.supplier.create({ data: sourceSupplier });
        const candidates = supplierCandidatesByName.get(key) || [];
        candidates.push(supplier);
        supplierCandidatesByName.set(key, candidates);
      }
      supplierByArchiveName.set(key, supplier);
      suppliers.push(supplier);
    }

    const project = await tx.project.create({
      data: {
        name: archive.project.name,
        description: archive.project.description,
        client: archive.project.client,
        currency: archive.project.currency,
      },
    });
    await tx.projectSupplier.createMany({
      data: suppliers.map((supplier, orderIndex) => ({
        projectId: project.id,
        supplierId: supplier.id,
        orderIndex,
      })),
    });

    for (const [orderIndex, sourceItem] of archive.items.entries()) {
      const item = await tx.budgetItem.create({
        data: {
          projectId: project.id,
          itemNumber: sourceItem.itemNumber,
          description: sourceItem.description,
          quantity: sourceItem.quantity,
          unit: sourceItem.unit,
          orderIndex,
        },
      });
      const quotes = sourceItem.quotes.map((quote) => {
        const supplier = supplierByArchiveName.get(
          quote.supplierName.trim().toLocaleLowerCase(),
        );
        if (!supplier) throw new Error("An item quote refers to a missing supplier.");
        return {
          itemId: item.id,
          supplierId: supplier.id,
          unitPrice: quote.unitPrice,
          totalPrice: quote.totalPrice,
          notes: quote.notes,
        };
      });
      if (quotes.length) await tx.itemQuote.createMany({ data: quotes });
    }

    return {
      projectId: project.id,
      projectName: project.name,
      itemCount: archive.items.length,
      supplierCount: suppliers.length,
    };
  });
}
