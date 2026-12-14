// Trang công khai: chủ đầu tư mở báo cáo bằng link có mã bí mật, không cần đăng nhập.
import type { Metadata } from 'next'
import InvestorReportView from '@/components/project/InvestorReportView'
import PrintButton from './PrintButton'
import { buildInvestorReport, findProjectIdByShareToken } from '@/lib/projects/investor-report'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Báo cáo tiến độ công trình',
  robots: { index: false, follow: false },
}

export default async function InvestorSharePage({ params }: { params: { token: string } }) {
  const projectId = await findProjectIdByShareToken(params.token)
  const data = projectId ? await buildInvestorReport(projectId) : null

  return (
    <main style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)', padding: '28px 16px 40px' }}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        {data ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
              <PrintButton />
            </div>
            <InvestorReportView data={data} publicMode />
            <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text4)', marginTop: 18 }}>
              Báo cáo được cập nhật tự động từ hệ thống quản lý dự án.
            </div>
          </>
        ) : (
          <div className="card" style={{ padding: '40px 24px', textAlign: 'center', marginTop: 60 }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>🔒</div>
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Link không còn hiệu lực</div>
            <div style={{ fontSize: 13, color: 'var(--text3)' }}>
              Link báo cáo đã hết hạn hoặc đã bị thu hồi. Vui lòng liên hệ đơn vị thi công để nhận link mới.
            </div>
          </div>
        )}
      </div>
    </main>
  )
}
