// Kho – Đợt D: đề nghị mua gắn công trình / nguồn tạo; đóng đơn mua khi không nhận nốt.
// An toàn, chạy lại nhiều lần được.  npx tsx scripts/migrate-inventory-phase-d.ts
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

async function main() {
  for (const col of ['project_id', 'source_type', 'source_id']) {
    await db.$executeRawUnsafe(`ALTER TABLE inventory_purchase_requests ADD COLUMN IF NOT EXISTS ${col} TEXT`)
  }
  await db.$executeRawUnsafe(`
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_purchase_requests_project_id_fkey') THEN
        ALTER TABLE inventory_purchase_requests
          ADD CONSTRAINT inventory_purchase_requests_project_id_fkey
          FOREIGN KEY (project_id) REFERENCES construction_projects(id) ON DELETE SET NULL ON UPDATE CASCADE;
      END IF;
    END $$;`)
  await db.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS inventory_purchase_requests_project_id_request_date_idx ON inventory_purchase_requests (project_id, request_date)`,
  )
  await db.$executeRawUnsafe(`ALTER TABLE inventory_purchase_orders ADD COLUMN IF NOT EXISTS closed_by TEXT`)
  await db.$executeRawUnsafe(`ALTER TABLE inventory_purchase_orders ADD COLUMN IF NOT EXISTS closed_at TIMESTAMP(3)`)
  console.log('OK: project_id, source_type, source_id (đề nghị mua); closed_by, closed_at (đơn mua).')
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
