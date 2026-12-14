'use client'

import { Suspense, type ComponentType } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import ProjectStatusesPanel from '@/components/project/settings/ProjectStatusesPanel'
import StatusTransitionRulesPanel from '@/components/project/settings/StatusTransitionRulesPanel'
import MilestoneDefinitionsPanel from '@/components/project/settings/MilestoneDefinitionsPanel'
import MilestoneStatusesPanel from '@/components/project/settings/MilestoneStatusesPanel'
import MilestoneRulesPanel from '@/components/project/settings/MilestoneRulesPanel'
import MilestoneTemplatesPanel from '@/components/project/settings/MilestoneTemplatesPanel'

/**
 * Trang cấu hình dự án gộp (Đợt D): thay cho 6 trang riêng trước đây.
 * Đường dẫn cũ (/settings/project-statuses, ...) tự chuyển về đây kèm ?tab=...
 */
const PROJECT_CONFIG_TABS: Array<{ key: string; label: string; hint: string; Panel: ComponentType }> = [
  { key: 'statuses', label: 'Trạng thái dự án', hint: 'Danh sách trạng thái, màu hiển thị và thứ tự (Nháp, Đang thi công, Hoàn thành…)', Panel: ProjectStatusesPanel },
  { key: 'transitions', label: 'Quy tắc chuyển trạng thái', hint: 'Điều kiện bắt buộc / cảnh báo khi đổi trạng thái dự án', Panel: StatusTransitionRulesPanel },
  { key: 'milestones', label: 'Mốc gốc', hint: 'Danh mục mốc tiến độ chuẩn dùng để lập mẫu và gắn vào dự án', Panel: MilestoneDefinitionsPanel },
  { key: 'milestone-statuses', label: 'Trạng thái mốc', hint: 'Trạng thái của từng mốc tiến độ (Chờ, Đang làm, Hoàn thành…)', Panel: MilestoneStatusesPanel },
  { key: 'milestone-rules', label: 'Cảnh báo mốc', hint: 'Kiểm tra tự động khi mốc đổi trạng thái (thiếu hợp đồng, thiếu ngày khởi công…)', Panel: MilestoneRulesPanel },
  { key: 'templates', label: 'Mẫu tiến độ', hint: 'Bộ mốc mẫu theo loại công trình, áp dụng nhanh cho dự án mới', Panel: MilestoneTemplatesPanel },
]

function ProjectConfigInner() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const current = PROJECT_CONFIG_TABS.find((t) => t.key === sp.get('tab')) || PROJECT_CONFIG_TABS[0]
  const Panel = current.Panel

  return (
    <div className="fade-up">
      <h1 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 800 }}>Cấu hình dự án</h1>
      <div style={{ fontSize: 12.5, color: 'var(--text3)', marginBottom: 14 }}>Trạng thái, mốc tiến độ, quy tắc cảnh báo và mẫu tiến độ dùng chung cho mọi dự án</div>

      <div
        role="tablist"
        style={{ display: 'flex', gap: 4, flexWrap: 'wrap', padding: 4, marginBottom: 6, borderRadius: 12, background: 'var(--surface2)', border: '1px solid var(--border)', width: 'fit-content', maxWidth: '100%' }}
      >
        {PROJECT_CONFIG_TABS.map((t) => {
          const active = t.key === current.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => router.replace(`${pathname}?tab=${t.key}`, { scroll: false })}
              style={{
                border: 'none',
                cursor: 'pointer',
                borderRadius: 9,
                padding: '8px 14px',
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                background: active ? 'var(--blue)' : 'transparent',
                color: active ? '#fff' : 'var(--text2)',
              }}
            >
              {t.label}
            </button>
          )
        })}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 16 }}>{current.hint}</div>

      {/* key: đổi tab -> mount lại panel (mỗi panel tự tải dữ liệu của nó) */}
      <Panel key={current.key} />
    </div>
  )
}

export default function ProjectConfigPage() {
  return (
    <Suspense fallback={null}>
      <ProjectConfigInner />
    </Suspense>
  )
}
