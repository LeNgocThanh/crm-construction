/**
 * Chuyen toa do assembly sang quy uoc mat bang (coord_system = 'plan').
 * Xem quy uoc trong src/lib/estimate/assembly-layout.ts.
 *
 *   npx tsx scripts/migrate-assembly-coords.ts            # dry-run: chi in thay doi
 *   npx tsx scripts/migrate-assembly-coords.ts --apply    # ghi vao DB
 *
 * - Assembly theo quy uoc cu (y_m = cao do, z_m = chieu sau): doi truc va danh dau 'plan'.
 * - Assembly da theo mat bang nhung chua co dau: chi them coord_system = 'plan'.
 * - Block da co dau 'plan': bo qua.
 */
import { PrismaClient } from '@prisma/client'
import {
  COORD_SYSTEM_PLAN,
  computeLevels,
  convertLegacyAssembly,
  detectAssemblyCoordSystem,
  resolveBlockDims,
} from '../src/lib/estimate/assembly-layout'

const prisma = new PrismaClient()
const APPLY = process.argv.includes('--apply')

function fmt(v: unknown) {
  const x = Number(v)
  return Number.isFinite(x) ? x.toFixed(2).padStart(7) : '      -'
}

async function main() {
  const assemblies = await prisma.projectAssembly.findMany({
    include: { blocks: { where: { is_active: true }, orderBy: [{ level_index: 'asc' }, { sort_order: 'asc' }] } },
    orderBy: { created_at: 'asc' },
  })

  let changedBlocks = 0
  for (const asm of assemblies) {
    const blocks = asm.blocks.map((b) => ({ ...b, dimensions_json: (b.dimensions_json || {}) as Record<string, unknown> }))
    const system = detectAssemblyCoordSystem(blocks)
    const pending = blocks.filter((b) => b.dimensions_json.coord_system !== COORD_SYSTEM_PLAN)
    if (pending.length === 0) continue

    console.log(`\n=== ${asm.name}  [${system === 'legacy' ? 'QUY UOC CU -> doi truc' : 'mat bang -> them dau'}]  ${pending.length}/${blocks.length} block`)
    const converted = system === 'legacy' ? convertLegacyAssembly(blocks) : null
    if (converted) {
      const after = blocks.map((b) => ({ ...b, dimensions_json: converted.get(b.id) || b.dimensions_json }))
      const levels = computeLevels(after, (b) => resolveBlockDims(b))
      console.log('   Cao do tang sau khi doi: ' + Array.from(levels.values()).map((l) => `T${l.levelIndex}=${l.base.toFixed(2)}m (cao ${l.height.toFixed(2)})`).join(', '))
      console.log('   ' + 'block'.padEnd(28) + ' lv   y_m cu  z_m cu  ->  y_m moi z_m moi')
    }

    for (const b of pending) {
      const next = converted ? (converted.get(b.id) as Record<string, unknown>) : { ...b.dimensions_json, coord_system: COORD_SYSTEM_PLAN }
      if (converted) {
        const name = String(b.block_name || b.component_type).slice(0, 28).padEnd(28)
        console.log(`   ${name} ${String(b.level_index).padStart(2)} ${fmt(b.dimensions_json.y_m)} ${fmt(b.dimensions_json.z_m)}  -> ${fmt(next.y_m)} ${fmt(next.z_m)}`)
      }
      changedBlocks += 1
      if (APPLY) {
        await prisma.projectAssemblyBlock.update({ where: { id: b.id }, data: { dimensions_json: next as any } })
      }
    }
  }

  console.log(`\n${APPLY ? 'DA GHI' : 'DRY-RUN (chua ghi gi)'}: ${changedBlocks} block.${APPLY ? '' : ' Chay lai voi --apply de ghi.'}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
