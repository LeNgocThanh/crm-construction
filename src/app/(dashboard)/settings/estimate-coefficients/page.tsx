import { redirect } from 'next/navigation'

// Trang nay da gop vao /settings/estimate-config (Dot 3). Giu duong dan cu de link/bookmark van dung.
export default function LegacyEstimateConfigRedirect() {
  redirect('/settings/estimate-config?tab=coefficients')
}
