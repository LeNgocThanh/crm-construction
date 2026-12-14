import { NextRequest, NextResponse } from 'next/server'
import { requirePermission } from '@/lib/authz'
import { PERMISSIONS } from '@/lib/permissions'
import { getInventoryDashboardData } from '@/lib/inventory/dashboard'
import { escapePrintHtml, renderPrintHeaderHtml, renderPrintShellHtml } from '@/lib/print/layout'
import { getPrintBrandSettings } from '@/lib/print/service'

function formatMoney(value?: number | null) {
  return `${Number(value || 0).toLocaleString('vi-VN')} vnd`
}

function formatDateTime(value?: string | Date | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('vi-VN')
}

function riskKindLabel(value?: string | null) {
  switch (value) {
    case 'price_spike': return 'Tăng giá mạnh'
    case 'delivery_delay': return 'Giao hàng chậm'
    default: return value || '-'
  }
}

function sectionTable(title: string, headers: string[], rows: string[][]) {
  const head = headers.map((x) => `<th>${escapePrintHtml(x)}</th>`).join('')
  const body = rows.length
    ? rows.map((row) => `<tr>${row.map((cell) => `<td>${escapePrintHtml(cell)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}">Không có dữ liệu</td></tr>`
  return `
    <section class="print-section">
      <div class="print-section-title">${escapePrintHtml(title)}</div>
      <table class="print-table">
        <thead><tr>${head}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </section>
  `
}

export async function GET(req: NextRequest) {
  const auth = await requirePermission(PERMISSIONS.inventoryRead)
  if (auth.error) return auth.error
  const session: any = auth.ctx?.session
  const brand = await getPrintBrandSettings()

  const sp = new URL(req.url).searchParams
  const data = await getInventoryDashboardData({
    warehouse_id: String(sp.get('warehouse_id') || '').trim(),
    date_from: String(sp.get('date_from') || '').trim(),
    date_to: String(sp.get('date_to') || '').trim(),
  })

  const summaryHtml = `
    <div class="print-summary-grid">
      <div class="print-summary-card"><div class="print-summary-key">Dưới mức tối thiểu</div><div class="print-summary-value">${escapePrintHtml(data.summary.low_stock_count)}</div></div>
      <div class="print-summary-card"><div class="print-summary-key">Nháp để lâu</div><div class="print-summary-value">${escapePrintHtml(data.summary.aging_draft_count)}</div></div>
      <div class="print-summary-card"><div class="print-summary-key">Đứng yên</div><div class="print-summary-value">${escapePrintHtml(data.summary.stale_stock_count)}</div></div>
      <div class="print-summary-card"><div class="print-summary-key">Cảnh báo NCC</div><div class="print-summary-value">${escapePrintHtml((data.summary as any).supplier_risk_count || 0)}</div></div>
    </div>
  `

  const lowStockRows = data.low_stock_rows.map((row: any) => [
    row.warehouse_name || '-',
    row.material_name || row.material_key || '',
    row.material_key || '',
    `${Number(row.on_hand_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    `${Number(row.min_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
  ])
  const staleRows = data.stale_stock_rows.map((row: any) => [
    row.warehouse_name || '-',
    row.material_name || row.material_key || '',
    String(row.days_idle || 0),
    formatDateTime(row.last_movement_at),
  ])
  const supplierRows = ((data as any).supplier_risk_rows || []).map((row: any) => [
    row.supplier_name || 'Không gắn NCC',
    riskKindLabel(row.risk_kind),
    row.material_name || '-',
    row.reference_code || '-',
    row.detail_text || '-',
    row.severity === 'critical' ? 'Cần gấp' : 'Cần xử lý',
  ])
  const projectRows = data.project_demand_risk_rows.map((row: any) => [
    row.project_name || '-',
    row.plan_name || '-',
    row.material_name || row.material_key || '',
    `${Number(row.shortage_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
    `${Number(row.available_stock_qty || 0).toLocaleString('vi-VN')} ${row.item_unit || ''}`.trim(),
  ])

  const bodyHtml = `
    ${summaryHtml}
    ${sectionTable('Vật tư dưới mức tối thiểu', ['Kho', 'Vật tư', 'Mã vật tư', 'Ton', 'Min'], lowStockRows)}
    ${sectionTable('Vật tư lâu không biến động', ['Kho', 'Vật tư', 'Ngày đứng yên', 'Lần cuối'], staleRows)}
    ${sectionTable('Cảnh báo theo nhà cung cấp', ['NCC', 'Loai', 'Vật tư', 'Tham chiếu', 'Chi tiết', 'Mức độ'], supplierRows)}
    ${sectionTable('Vật tư sắp thiếu theo dự án', ['Dự án', 'Kế hoạch', 'Vật tư', 'Thieu', 'Tồn khả dụng'], projectRows)}
    <div class="print-note">Giá trị tồn kho hiện tại: <b>${escapePrintHtml(formatMoney(data.summary.total_stock_value))}</b> | Phiếu xuất nhập dự án chưa ghi sổ: <b>${escapePrintHtml(data.summary.project_issue_draft_count)}</b></div>
  `

  const scopeHtml = `
    Kho: <b>${escapePrintHtml(data.filters.warehouse_id || 'Tất cả')}</b> |
    Tu ngay: <b>${escapePrintHtml(formatDateTime(data.filters.date_from))}</b> |
    Den ngay: <b>${escapePrintHtml(formatDateTime(data.filters.date_to))}</b>
  `

  const headerHtml = renderPrintHeaderHtml({
    title: 'Báo cáo cảnh báo vận hành kho',
    subtitle: 'Báo cáo tổng hợp các cảnh báo cần xử lý ngay trong vận hành kho và mua hàng.',
    code: 'INV-ALERT-REPORT',
    printedBy: session?.user?.username || 'Hệ thống',
    printedAt: new Date().toLocaleString('vi-VN'),
  }, scopeHtml, brand)

  const html = renderPrintShellHtml({
    titleTag: 'Báo cáo cảnh báo vận hành kho',
    headerHtml,
    bodyHtml,
    brand,
    autoPrint: sp.get('print') === '1',
  })

  return new NextResponse(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
}
