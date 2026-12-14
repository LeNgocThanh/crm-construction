import { redirect } from 'next/navigation'

// Trang "Khai toan nhanh" (engine v1 theo recipe) da bo. Giu duong dan /estimates de link cu van dung.
export default function EstimatesIndexPage() {
  redirect('/estimates/generate-v2')
}
