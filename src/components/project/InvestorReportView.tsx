// Giao diện báo cáo chủ đầu tư — dùng chung cho tab trong app và trang chia sẻ công khai.
// Không dùng hook để render được cả ở server component.
import type { CSSProperties, ReactNode } from 'react'
import type { InvestorReportData } from '@/lib/projects/investor-report'
import { cldImageUrl, cldVideoPoster } from '@/lib/media-url'
import { projectDocumentTypeLabel } from '@/lib/projects/document-taxonomy'
import {
  formatDateVi,
  houseTypeLabel,
  projectStageLabel,
  projectStatusColor,
  projectStatusLabel,
} from '@/lib/project-labels'

const PAYMENT_STATUS: Record<string, { label: string; color: string }> = {
  planned: { label: 'Chưa đến hạn', color: '#94a3b8' },
  invoiced: { label: 'Đã báo thanh toán', color: '#60a5fa' },
  partially_paid: { label: 'Thanh toán một phần', color: '#f59e0b' },
  paid: { label: 'Đã thanh toán', color: '#22c55e' },
  overdue: { label: 'Quá hạn', color: '#ef4444' },
}

const MILESTONE_COLOR: Record<string, string> = {
  completed: '#22c55e',
  in_progress: '#f59e0b',
  blocked: '#ef4444',
  cancelled: '#94a3b8',
  pending: '#64748b',
}

function money(v: number | null | undefined) {
  if (v == null) return '-'
  return `${Number(v).toLocaleString('vi-VN')} đ`
}

function pct(v: number | null | undefined) {
  if (v == null || !Number.isFinite(Number(v))) return null
  return Math.max(0, Math.min(100, Number(v)))
}

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card investor-section" style={{ padding: 16, marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  )
}

function Stat({ label, value, sub, color }: { label: string; value: ReactNode; sub?: ReactNode; color?: string }) {
  return (
    <div className="card" style={{ padding: '12px 14px', margin: 0 }}>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: color || 'var(--text)', lineHeight: 1.2 }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>{sub}</div>}
    </div>
  )
}

const th: CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 11.5, color: 'var(--text3)', fontWeight: 700, borderBottom: '1px solid var(--border)' }
const td: CSSProperties = { padding: '9px 10px', fontSize: 13, borderBottom: '1px solid var(--border)', verticalAlign: 'top' }

export default function InvestorReportView({ data, publicMode = false }: { data: InvestorReportData; publicMode?: boolean }) {
  const p = data.project
  const actual = pct(p.progress_actual_percent)
  const planned = pct(p.progress_planned_percent)
  const doneMilestones = data.milestones.filter((m) => m.status_key === 'completed').length
  const paidPct = data.payments.total_planned > 0 ? Math.round((data.payments.total_paid / data.payments.total_planned) * 100) : null
  const statusColor = projectStatusColor(p.status, p.status_color)

  return (
    <div className="investor-report">
      <style>{`
        @media print {
          .investor-report .card { box-shadow: none !important; break-inside: avoid; }
          .investor-report a { color: inherit; text-decoration: none; }
        }
      `}</style>

      {/* Tiêu đề báo cáo */}
      <div className="card" style={{ padding: '18px 20px', marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent)' }}>
              Báo cáo tiến độ công trình
            </div>
            <h2 style={{ margin: '6px 0 4px', fontSize: publicMode ? 24 : 20, fontWeight: 800 }}>{p.project_name || 'Dự án'}</h2>
            <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.7 }}>
              {data.customer?.full_name && <div>Chủ đầu tư: <b>{data.customer.full_name}</b></div>}
              {p.address && <div>Địa chỉ: {p.address}</div>}
              <div>
                {[
                  p.house_type ? houseTypeLabel(p.house_type) : null,
                  p.floors ? `${p.floors} tầng` : null,
                  p.floor_area ? `${p.floor_area.toLocaleString('vi-VN')} m² sàn` : null,
                ].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>
          <div style={{ textAlign: 'right', fontSize: 12.5, color: 'var(--text3)', lineHeight: 1.8 }}>
            <span style={{
              display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700,
              color: statusColor, background: `${statusColor}1f`, border: `1px solid ${statusColor}55`,
            }}>
              {projectStatusLabel(p.status, p.status_name)}{p.stage ? ` · ${projectStageLabel(p.stage)}` : ''}
            </span>
            <div>Khởi công: <b style={{ color: 'var(--text)' }}>{formatDateVi(p.start_date)}</b></div>
            <div>Dự kiến hoàn thành: <b style={{ color: 'var(--text)' }}>{formatDateVi(p.expected_end_date)}</b></div>
            <div>Ngày lập báo cáo: {formatDateVi(data.generated_at)}</div>
          </div>
        </div>
      </div>

      {/* Chỉ số chính */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 14 }}>
        <div className="card" style={{ padding: '12px 14px', margin: 0 }}>
          <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 4 }}>Tiến độ thi công</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{actual != null ? `${actual}%` : 'Chưa cập nhật'}</div>
          <div style={{ position: 'relative', height: 8, borderRadius: 99, background: 'var(--surface3)', overflow: 'hidden', margin: '8px 0 4px' }}>
            {planned != null && <div style={{ position: 'absolute', inset: 0, width: `${planned}%`, background: 'rgba(148,163,184,0.35)' }} />}
            {actual != null && <div style={{ position: 'absolute', inset: 0, width: `${actual}%`, background: 'var(--green)', borderRadius: 99 }} />}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)' }}>Kế hoạch: {planned != null ? `${planned}%` : '-'}</div>
        </div>
        <Stat
          label="Mốc đã hoàn thành"
          value={`${doneMilestones} / ${data.milestones.length}`}
          sub={data.milestones.length ? 'mốc tiến độ' : 'Chưa lập mốc tiến độ'}
        />
        <Stat
          label="Đã thanh toán"
          value={money(data.payments.total_paid)}
          sub={paidPct != null ? `${paidPct}% kế hoạch thanh toán` : 'Chưa có lịch thanh toán'}
          color="var(--green)"
        />
        <Stat
          label="Còn phải thanh toán"
          value={money(data.payments.outstanding)}
          sub={p.contract_value != null ? `Giá trị hợp đồng ${money(p.contract_value)}` : undefined}
        />
      </div>

      {/* Mốc tiến độ */}
      <Section title="Các mốc tiến độ">
        {data.milestones.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>Chưa có mốc tiến độ.</div>
        ) : (
          <div style={{ position: 'relative', paddingLeft: 22 }}>
            <div style={{ position: 'absolute', left: 7, top: 6, bottom: 6, width: 2, background: 'var(--border2)' }} />
            {data.milestones.map((m) => {
              const color = MILESTONE_COLOR[m.status_key] || '#64748b'
              return (
                <div key={m.id} style={{ position: 'relative', paddingBottom: 12 }}>
                  <span style={{
                    position: 'absolute', left: -20, top: 4, width: 12, height: 12, borderRadius: '50%',
                    background: m.status_key === 'completed' ? color : 'var(--surface)', border: `2px solid ${color}`,
                  }} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{m.name}</div>
                    <div style={{ fontSize: 12, color, fontWeight: 600 }}>{m.status_name}</div>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text3)' }}>
                    Hạn: {formatDateVi(m.due_date)}
                    {m.completed_at ? ` · Hoàn thành: ${formatDateVi(m.completed_at)}` : ''}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Section>

      {/* Lịch thanh toán */}
      <Section title="Lịch thanh toán">
        {data.payments.plans.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>Chưa có lịch thanh toán.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
              <thead>
                <tr>
                  <th style={th}>Đợt thanh toán</th>
                  <th style={th}>Hạn</th>
                  <th style={{ ...th, textAlign: 'right' }}>Số tiền</th>
                  <th style={{ ...th, textAlign: 'right' }}>Đã thanh toán</th>
                  <th style={th}>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.plans.map((r) => {
                  const st = PAYMENT_STATUS[r.status] || { label: r.status, color: '#94a3b8' }
                  return (
                    <tr key={r.id}>
                      <td style={{ ...td, fontWeight: 600 }}>{r.name}</td>
                      <td style={td}>{formatDateVi(r.due_date)}</td>
                      <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{money(r.amount)}</td>
                      <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{money(r.paid)}</td>
                      <td style={td}><span style={{ color: st.color, fontWeight: 600, fontSize: 12.5 }}>{st.label}</span></td>
                    </tr>
                  )
                })}
                <tr>
                  <td style={{ ...td, fontWeight: 700 }} colSpan={2}>Tổng</td>
                  <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{money(data.payments.total_planned)}</td>
                  <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{money(data.payments.total_paid)}</td>
                  <td style={td} />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {/* Nhật ký công trình */}
      <Section title="Nhật ký công trình gần đây">
        {data.diary.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text3)' }}>Chưa có nhật ký được chia sẻ.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {data.diary.map((e) => {
              const images = e.media.filter((m) => m.type === 'image' || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(m.url))
              return (
                <div key={e.id} style={{ borderLeft: '3px solid var(--accent)', paddingLeft: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5 }}>{formatDateVi(e.entry_date)} — {e.title}</div>
                    {e.progress_percent_total != null && (
                      <div style={{ fontSize: 12, color: 'var(--text3)' }}>Lũy kế: <b style={{ color: 'var(--text)' }}>{e.progress_percent_total}%</b></div>
                    )}
                  </div>
                  {e.summary && <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4, whiteSpace: 'pre-line' }}>{e.summary}</div>}
                  {e.next_plan && <div style={{ fontSize: 12.5, color: 'var(--text3)', marginTop: 4 }}>Kế hoạch tiếp theo: {e.next_plan}</div>}
                  {images.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8, marginTop: 8 }}>
                      {images.slice(0, 6).map((m, i) => (
                        <a key={`${e.id}_${i}`} href={m.url} target="_blank" rel="noreferrer" title={m.caption || ''}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={cldImageUrl(m.url, { width: 400, height: 300, crop: 'fill' })} alt={m.caption || e.title} loading="lazy"
                            style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }} />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Section>

      {/* Tài liệu */}
      {data.documents.length > 0 && (
        <Section title="Tài liệu gửi chủ đầu tư">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {data.documents.map((d) => (
              <a key={d.id} href={d.file_url} target="_blank" rel="noreferrer"
                style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid var(--border)', color: 'inherit', textDecoration: 'none' }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>📄 {d.title}</span>
                <span style={{ fontSize: 12, color: 'var(--text3)' }}>{projectDocumentTypeLabel(d.document_type)} · {formatDateVi(d.uploaded_at)}</span>
              </a>
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
