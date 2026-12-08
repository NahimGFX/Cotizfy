import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { PrismaClient } = require("@prisma/client");
const { buildSync } = require("esbuild");
const temporaryRoot = path.join(root, "work");
fs.mkdirSync(temporaryRoot, { recursive: true });
const isolatedDirectory = fs.mkdtempSync(
  path.join(temporaryRoot, "cotizfy-comparison-archive-"),
);
const databaseFile = path.join(isolatedDirectory, "integration.db");
const archiveBundle = path.join(isolatedDirectory, "comparison-archive.cjs");
let prisma;

try {
  buildSync({
    entryPoints: [path.join(root, "electron/main/comparisonArchive.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: archiveBundle,
  });
  const {
    createComparisonArchive,
    isComparisonArchiveFilePath,
    parseComparisonArchive,
    restoreComparisonArchive,
  } = require(archiveBundle);

  const sqlite = new DatabaseSync(databaseFile);
  for (const migration of [
    "20261102000000_init",
    "20261102010000_supplier_many_to_many",
    "20261201000000_inventory_quotations",
  ]) {
    sqlite.exec(
      fs.readFileSync(
        path.join(root, "prisma/migrations", migration, "migration.sql"),
        "utf8",
      ),
    );
  }
  assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
  sqlite.close();

  const relativeDatabase = path
    .relative(path.join(root, "prisma"), databaseFile)
    .replace(/\\/g, "/");
  const databaseUrl = `file:${relativeDatabase}`;
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const project = await prisma.project.create({
    data: {
      name: "Archive source",
      description: "Source description",
      client: "Example client",
      currency: "USD",
    },
  });
  const firstSupplier = await prisma.supplier.create({
    data: {
      name: "Supplier One",
      contact: "Alex",
      email: "alex@supplier-one.test",
      phone: "+1-555-0101",
      color: "#0d9488",
    },
  });
  const secondSupplier = await prisma.supplier.create({
    data: {
      name: "Supplier Two",
      contact: "Taylor",
      email: "supplier@example.test",
      phone: "+1-555-0102",
      color: "#2563eb",
    },
  });
  const catalogSupplier = await prisma.supplier.create({
    data: { name: "Unrelated catalog supplier" },
  });
  await prisma.projectSupplier.createMany({
    data: [
      { projectId: project.id, supplierId: firstSupplier.id, orderIndex: 0 },
      { projectId: project.id, supplierId: secondSupplier.id, orderIndex: 1 },
    ],
  });
  const [quotedItem, partialItem, emptyItem] = await Promise.all(
    ["A-1", "A-2", "A-3"].map((itemNumber, orderIndex) =>
      prisma.budgetItem.create({
        data: {
          projectId: project.id,
          itemNumber,
          description: `Description ${itemNumber}`,
          quantity: 2.5 + orderIndex,
          unit: "m",
          orderIndex,
        },
      }),
    ),
  );
  await prisma.itemQuote.createMany({
    data: [
      {
        itemId: quotedItem.id,
        supplierId: firstSupplier.id,
        unitPrice: 1.25,
        totalPrice: 3.125,
        notes: "Decimal quote",
      },
      {
        itemId: quotedItem.id,
        supplierId: secondSupplier.id,
        unitPrice: 1.4,
        totalPrice: 3.5,
        notes: null,
      },
      {
        itemId: partialItem.id,
        supplierId: secondSupplier.id,
        unitPrice: 4.75,
        totalPrice: 14.25,
        notes: "Only supplier two quoted",
      },
    ],
  });

  const exported = await createComparisonArchive(prisma, project.id);
  assert.equal(exported.format, "cotizfy-comparison");
  assert.equal(exported.version, 1);
  assert.equal(isComparisonArchiveFilePath("project.cotz"), true);
  assert.equal(isComparisonArchiveFilePath("PROJECT.COTZ"), true);
  assert.equal(isComparisonArchiveFilePath("legacy.cotizfy"), true);
  assert.equal(isComparisonArchiveFilePath("project.json"), false);
  assert.deepEqual(
    parseComparisonArchive(JSON.parse(JSON.stringify(exported))),
    exported,
  );
  assert.deepEqual(exported.project, {
    name: "Archive source",
    description: "Source description",
    client: "Example client",
    currency: "USD",
  });
  assert.equal(exported.items.length, 3);
  assert.equal(exported.items[0].quotes.length, 2);
  assert.equal(exported.items[1].quotes.length, 1);
  assert.equal(exported.items[2].quotes.length, 0);
  const exportedDecimalQuote = exported.items[0].quotes.find(
    (quote) => quote.supplierName === firstSupplier.name,
  );
  assert.ok(exportedDecimalQuote);
  assert.equal(exportedDecimalQuote.unitPrice, 1.25);
  assert.equal(exportedDecimalQuote.totalPrice, 3.125);
  assert.equal(exportedDecimalQuote.notes, "Decimal quote");
  assert.equal(exported.suppliers.length, 2);
  assert.deepEqual(
    exported.suppliers.map((supplier) => supplier.name),
    ["Supplier One", "Supplier Two"],
  );
  assert.equal(exported.suppliers[0].contact, "Alex");
  assert.equal(exported.suppliers[0].email, "alex@supplier-one.test");
  assert.equal(exported.suppliers[0].phone, "+1-555-0101");
  assert.equal(exported.suppliers[0].color, "#0d9488");
  assert.deepEqual(
    exported.items.map((item) => item.itemNumber),
    ["A-1", "A-2", "A-3"],
  );

  assert.throws(
    () => parseComparisonArchive({ ...exported, version: 99 }),
    /Unsupported archive version/,
  );
  assert.throws(
    () =>
      parseComparisonArchive({
        ...exported,
        items: [
          {
            ...exported.items[0],
            quotes: [
              ...exported.items[0].quotes,
              { ...exported.items[0].quotes[0], supplierName: "Missing" },
            ],
          },
        ],
      }),
    /Invalid or incompatible/,
  );
  assert.throws(
    () =>
      parseComparisonArchive({
        ...exported,
        items: [{ ...exported.items[0], quantity: -1 }],
      }),
    /Invalid or incompatible/,
  );

  const rewrittenSupplierArchive = structuredClone(exported);
  rewrittenSupplierArchive.suppliers[1].name = "New Imported Supplier";
  rewrittenSupplierArchive.items.forEach((item) =>
    item.quotes.forEach((quote) => {
      if (quote.supplierName === secondSupplier.name)
        quote.supplierName = "New Imported Supplier";
    }),
  );
  const restored = await restoreComparisonArchive(
    prisma,
    JSON.parse(JSON.stringify(rewrittenSupplierArchive)),
  );
  assert.equal(restored.itemCount, 3);
  assert.equal(restored.supplierCount, 2);
  assert.notEqual(restored.projectId, project.id);
  assert.equal(
    await prisma.projectSupplier.count({
      where: { projectId: restored.projectId },
    }),
    2,
  );
  assert.ok(
    await prisma.supplier.findFirst({
      where: { name: "New Imported Supplier" },
    }),
  );
  assert.ok(await prisma.supplier.findUnique({ where: { id: catalogSupplier.id } }));

  await prisma.$disconnect();
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const recovered = await prisma.project.findUnique({
    where: { id: restored.projectId },
    include: {
      suppliers: { include: { supplier: true }, orderBy: { orderIndex: "asc" } },
      items: {
        include: { quotes: { include: { supplier: true } } },
        orderBy: { orderIndex: "asc" },
      },
    },
  });
  assert.ok(recovered);
  assert.equal(recovered.name, "Archive source");
  assert.equal(recovered.description, "Source description");
  assert.equal(recovered.client, "Example client");
  assert.equal(recovered.currency, "USD");
  assert.equal(recovered.items.length, 3);
  assert.equal(recovered.items[0].itemNumber, "A-1");
  assert.equal(recovered.items[0].description, "Description A-1");
  assert.equal(recovered.items[0].quantity, 2.5);
  assert.equal(recovered.items[0].unit, "m");
  assert.equal(recovered.items[0].quotes.length, 2);
  assert.equal(recovered.items[1].quotes.length, 1);
  assert.equal(recovered.items[2].quotes.length, 0);
  const recoveredDecimalQuote = recovered.items[0].quotes.find(
    (quote) => quote.supplier.name === firstSupplier.name,
  );
  assert.ok(recoveredDecimalQuote);
  assert.equal(recoveredDecimalQuote.unitPrice, 1.25);
  assert.equal(recoveredDecimalQuote.totalPrice, 3.125);
  assert.equal(recoveredDecimalQuote.notes, "Decimal quote");
  assert.equal(recovered.suppliers.length, 2);
  assert.deepEqual(
    recovered.suppliers.map((link) => link.supplier.name),
    ["Supplier One", "New Imported Supplier"],
  );
  assert.equal(recovered.suppliers[0].supplier.contact, "Alex");
  assert.equal(recovered.suppliers[0].supplier.email, "alex@supplier-one.test");
  assert.equal(recovered.suppliers[0].supplier.phone, "+1-555-0101");
  assert.equal(recovered.suppliers[0].supplier.color, "#0d9488");
  assert.equal(recovered.suppliers[1].supplier.contact, "Taylor");
  assert.equal(recovered.suppliers[1].supplier.email, "supplier@example.test");
  assert.equal(recovered.suppliers[1].supplier.phone, "+1-555-0102");
  assert.equal(recovered.suppliers[1].supplier.color, "#2563eb");

  const conflictingSupplierArchive = structuredClone(exported);
  conflictingSupplierArchive.suppliers[0].contact = "Contact from project file";
  const conflictImport = await restoreComparisonArchive(
    prisma,
    conflictingSupplierArchive,
  );
  const conflictProject = await prisma.project.findUnique({
    where: { id: conflictImport.projectId },
    include: {
      suppliers: { include: { supplier: true }, orderBy: { orderIndex: "asc" } },
    },
  });
  assert.ok(conflictProject);
  assert.equal(
    conflictProject.suppliers[0].supplier.contact,
    "Contact from project file",
  );
  assert.equal(
    (await prisma.supplier.findUnique({ where: { id: firstSupplier.id } }))
      ?.contact,
    "Alex",
  );

  console.log(
    "Cotizfy project-file integration passed: .cotz and legacy extension detection, JSON round-trip, metadata preservation, supplier conflict handling, invalid archive validation, SQLite persistence, and reconnect recovery.",
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (prisma) await prisma.$disconnect();
  fs.rmSync(isolatedDirectory, { recursive: true, force: true });
}
