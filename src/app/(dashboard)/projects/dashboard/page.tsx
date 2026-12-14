import { redirect } from 'next/navigation'

// Đã gộp vào "Tổng quan & báo cáo dự án".
export default function LegacyProjectDashboardRedirect() {
  redirect('/projects/reports')
}
