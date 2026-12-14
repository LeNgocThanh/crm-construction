// Kho – Đợt B: phiếu kho gắn dự án + file đính kèm; cách quản lý vật tư tại công trình.
// An toàn, chạy lại nhiều lần được.  npx tsx scripts/migrate-inventory-phase-b.ts
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

async function main() {
  await db.$executeRawUnsafe(`ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS project_id TEXT`)
  await db.$executeRawUnsafe(`ALTER TABLE inventory_transactions ADD COLUMN IF NOT EXISTS attachments_json JSONB`)
  await db.$executeRawUnsafe(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_transactions_project_id_fkey') THEN
        ALTER TABLE inventory_transactions
          ADD CONSTRAINT inventory_transactions_project_id_fkey
          FOREIGN KEY (project_id) REFERENCES construction_projects(id) ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    END $$;`)
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS inventory_transactions_project_id_txn_date_idx ON inventory_transactions (project_id, txn_date)`,
  )
  await db.$executeRawUnsafe(`ALTER TABLE estimation_catalog_items ADD COLUMN IF NOT EXISTS site_tracking TEXT`)

  // Phiếu xuất cũ đi qua kế hoạch vật tư: điền project_id từ kế hoạch để lọc theo dự án được
  const filled = await db.$executeRawUnsafe(`
    UPDATE inventory_transactions t
       SET project_id = p.project_id
      FROM project_resource_plans p
     WHERE t.project_id IS NULL
       AND t.reference_type IN ('project_resource_plan', 'project_resource_plan_return')
       AND t.reference_id = p.id`)
  console.log('OK: project_id, attachments_json, site_tracking. Đã gắn dự án cho', filled, 'phiếu cũ.')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
