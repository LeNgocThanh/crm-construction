// Thêm cột link chia sẻ báo cáo chủ đầu tư (an toàn, chạy lại nhiều lần được).
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

async function main() {
  await db.$executeRawUnsafe(`ALTER TABLE construction_projects ADD COLUMN IF NOT EXISTS investor_share_token TEXT`)
  await db.$executeRawUnsafe(`ALTER TABLE construction_projects ADD COLUMN IF NOT EXISTS investor_share_expires_at TIMESTAMP(3)`)
  await db.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS construction_projects_investor_share_token_key ON construction_projects (investor_share_token)`,
  )
  console.log('OK: investor_share_token / investor_share_expires_at')
}

main().finally(() => db.$disconnect())
