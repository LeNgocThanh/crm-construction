import { redirect } from 'next/navigation'

// Đã gộp vào trang Cấu hình dự án (tab transitions).
export default function LegacyRedirect() {
  redirect('/settings/project-config?tab=transitions')
}
