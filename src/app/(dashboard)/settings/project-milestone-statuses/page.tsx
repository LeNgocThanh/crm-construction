import { redirect } from 'next/navigation'

// Đã gộp vào trang Cấu hình dự án (tab milestone-statuses).
export default function LegacyRedirect() {
  redirect('/settings/project-config?tab=milestone-statuses')
}
