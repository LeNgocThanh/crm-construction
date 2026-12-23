/**
 * Bỏ 2 bảng định mức recipe của engine dự toán v1 (đã gỡ code từ đợt dọn trang Dự toán):
 *   estimation_recipes, estimation_recipe_items
 * Dự toán cũ trong estimation_quotes vẫn giữ cột recipe_id / recipe_key / recipe_name (chỉ bỏ khóa ngoại).
 * Trước khi xóa, ghi bản sao lưu JSON vào backups/ (thư mục này không đưa lên git).
 *
 * Chạy: npx tsx scripts/drop-estimation-recipes.ts          (xem trước, không xóa)
 *       npx tsx scripts/drop-estimation-recipes.ts --apply  (sao lưu rồi xóa)
 * Chạy lại nhiều lần không sao.
 */
import { PrismaClient } from '@prisma/client'
import fs from 'fs'
import path from 'path'

const db = new PrismaClient()
const apply = process.argv.includes('--apply')

async function tableExists(name: string) {
  const rows = await db.$queryRawUnsafe<any[]>(`select to_regclass('public.${name}')::text as t`)
  return !!rows[0]?.t
}

async function main() {
  const hasRecipes = await tableExists('estimation_recipes')
  const hasItems = await tableExists('estimation_recipe_items')
  if (!hasRecipes && !hasItems) {
    console.log('Đã xóa từ trước, không còn gì để làm.')
    return
  }
  const recipes = hasRecipes ? await db.$queryRawUnsafe<any[]>('select * from estimation_recipes order by created_at') : []
  const items = hasItems ? await db.$queryRawUnsafe<any[]>('select * from estimation_recipe_items order by recipe_id, sort_order') : []
  const linkedQuotes = hasRecipes
    ? await db.$queryRawUnsafe<any[]>('select count(*)::int as n from estimation_quotes where recipe_id is not null')
    : [{ n: 0 }]
  console.log(`Sẽ xóa: ${recipes.length} recipe, ${items.length} dòng recipe. Dự toán cũ còn ghi recipe_id: ${linkedQuotes[0]?.n || 0} (giữ nguyên).`)
  if (!apply) {
    console.log('Đang ở chế độ xem trước. Thêm --apply để sao lưu và xóa.')
    return
  }

  const dir = path.join(process.cwd(), 'backups')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `estimation-recipes-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  fs.writeFileSync(file, JSON.stringify({ recipes, items }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2), 'utf8')
  console.log('Đã sao lưu:', path.relative(process.cwd(), file))

  await db.$transaction([
    db.$executeRawUnsafe('alter table estimation_quotes drop constraint if exists estimation_quotes_recipe_id_fkey'),
    db.$executeRawUnsafe('drop table if exists estimation_recipe_items'),
    db.$executeRawUnsafe('drop table if exists estimation_recipes'),
  ])
  console.log('OK: đã xóa 2 bảng recipe.')
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1 })
  .finally(() => db.$disconnect())
