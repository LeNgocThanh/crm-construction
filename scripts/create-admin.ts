/**
 * Tao hoac cap nhat tai khoan quan tri (admin) day du theo he thong phan quyen moi.
 *
 * Cach dung:
 *   npx tsx scripts/create-admin.ts <username> <password> [phone]
 *
 * - Neu user da ton tai: dat lai mat khau, bat active, dong bo group / account type / role.
 * - Gan role `admin` qua user_role_memberships (yeu cau da chay `pnpm seed:access-control`).
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()
const prismaAny = prisma as any

const GROUP_KEY = 'ban_giam_doc'
const GROUP_NAME = 'Ban Giám đốc'
const ACCOUNT_TYPE_KEY = 'internal_user'
const ROLE_KEY = 'admin'

async function main() {
  const [username, password, phone = '0900000000'] = process.argv.slice(2)
  if (!username || !password) {
    console.error('Usage: npx tsx scripts/create-admin.ts <username> <password> [phone]')
    process.exit(1)
  }

  const role = await prismaAny.accessRole.findUnique({ where: { role_key: ROLE_KEY } })
  if (!role) {
    console.error(`Chua co access role "${ROLE_KEY}". Hay chay "pnpm seed:access-control" truoc.`)
    process.exit(1)
  }

  const group = await prisma.group.upsert({
    where: { group_key: GROUP_KEY },
    update: { is_active: true },
    create: { group_key: GROUP_KEY, group_name: GROUP_NAME, is_active: true },
  })

  const accountType = await prismaAny.accountType.upsert({
    where: { account_type_key: ACCOUNT_TYPE_KEY },
    update: { is_active: true },
    create: {
      account_type_key: ACCOUNT_TYPE_KEY,
      account_type_name: 'Nội bộ',
      description: 'Tài khoản nội bộ của công ty',
      is_active: true,
    },
  })

  const password_hash = await bcrypt.hash(password, 10)
  const existing = await prisma.user.findUnique({ where: { username } })
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { password_hash, role: ROLE_KEY, is_active: true },
      })
    : await prisma.user.create({
        data: { username, password_hash, phone, role: ROLE_KEY, is_active: true },
      })

  const hasGroup = await prisma.userGroupMembership.findFirst({
    where: { user_id: user.id, group_id: group.id },
    select: { id: true },
  })
  if (!hasGroup) {
    await prisma.userGroupMembership.create({
      data: { user_id: user.id, group_id: group.id, is_primary: true },
    })
  }

  const hasAccountType = await prismaAny.userAccountTypeMembership.findFirst({
    where: { user_id: user.id, account_type_id: accountType.id },
    select: { id: true },
  })
  if (!hasAccountType) {
    await prismaAny.userAccountTypeMembership.create({
      data: { user_id: user.id, account_type_id: accountType.id, is_primary: true },
    })
  }

  await prismaAny.userRoleMembership.upsert({
    where: { user_id_role_id: { user_id: user.id, role_id: role.id } },
    update: { is_primary: true },
    create: { user_id: user.id, role_id: role.id, is_primary: true },
  })

  const permissionCount = await prismaAny.accessRolePermission.count({ where: { role_id: role.id } })

  console.log(existing ? 'Da cap nhat tai khoan admin.' : 'Da tao tai khoan admin.')
  console.log(`   id:          ${user.id}`)
  console.log(`   username:    ${username}`)
  console.log(`   role:        ${ROLE_KEY} (${permissionCount} permissions)`)
  console.log(`   group:       ${GROUP_KEY}`)
  console.log(`   accountType: ${ACCOUNT_TYPE_KEY}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
