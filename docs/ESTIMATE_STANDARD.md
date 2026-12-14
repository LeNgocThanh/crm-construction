# Chuẩn Dự toán sơ bộ (Estimate V2) – đầu vào, block, fact, template

> Phiên bản: 2026-12-10 · Trạng thái: **bản nháp chờ duyệt** (Bước 0 của lộ trình chuẩn hoá)
> Người đọc: dev + admin dự toán (người cấu hình danh mục, template, rule, đơn giá).
> Tài liệu liên quan: `ESTIMATE_V2_BLUEPRINT.md`, `ESTIMATE_BLOCK_PARAMETERS_GUIDE.md`, `ESTIMATE_ASSEMBLY_DESIGN_GUIDE.md`, `ESTIMATE_FORMULA_EXTENSIBILITY.md`.

---

## 1. Mục tiêu

1. Cùng một căn nhà thì cho cùng một kết quả, dù nhập bằng **form**, bằng **assembly (block 2D/3D)** hay **tính lại** từ báo giá cũ.
2. Mỗi con số trong báo giá phải truy được nguồn: lấy từ fact nào, template nào, đơn giá nào.
3. Admin tự mở rộng danh mục, template, rule mà không cần sửa code, và không thể làm hỏng server (công thức chạy trong bộ tính an toàn).

### Định hướng 2 tầng tính (các bước sau)

| Tầng | Cách tính | Dùng cho | Trạng thái |
|---|---|---|---|
| 1 – Diện tích quy đổi | Σ (diện tích hạng mục × % quy đổi) × đơn giá/m² theo gói và mức hoàn thiện | Báo giá nhanh của sales, đối chiếu | Bước 3 |
| 2 – Khối lượng (BOQ) | Σ (khối lượng từ fact × định mức template × đơn giá vật tư/nhân công) | Dự toán chi tiết | Đang có, sẽ chuyển sang tính **theo block** ở Bước 2 |

Khi đã có cả hai tầng, hệ thống sẽ **cảnh báo** nếu đơn giá/m² từ BOQ lệch quá ngưỡng so với tầng 1.

---

## 2. Luồng dữ liệu

```text
Form generate-v2 ─────────────┐
                              ├─► EstimateV2Input ─► buildFacts ─► rule (set_field/...) ─► refreshDerivedFacts
Assembly (block) ─► assembly-facts + assembly-geometry ─┘                                       │
                                                                                                 ▼
                                    template (khớp theo house_type/style/finish + template gắn block)
                                                                                                 ▼
                                                     khối lượng × đơn giá (bảng giá/NCC) × (1 + hao hụt)
                                                                                                 ▼
                                                      × hệ số (xem mục 8) × hệ số bối cảnh = tổng
```

Các file chính:
- `src/lib/estimate/engine-v2.ts`: engine. Hai route `recompute-*` dùng chung `buildEstimateFactsV2` và `calcTemplateItemQuantityV2`.
- `src/lib/estimate/assembly-facts.ts`: chuyển block thành input và fact.
- `src/lib/estimate/assembly-geometry.ts`: hình học cấp nhà (tầng, footprint, sàn, tường).
- `src/lib/estimate/formula.ts`: bộ tính công thức an toàn.

---

## 3. Chuẩn đầu vào dự án

| Trường | Đơn vị | Bắt buộc | Quy ước |
|---|---|---|---|
| `house_type` | key | ✔ | Theo taxonomy `house_type`: `nha_pho`, `biet_thu`, `nha_cap_4`, … |
| `style` | key | | Để trống thì dùng `mac_dinh` |
| `finish_level` | key | ✔ | `co_ban` / `tieu_chuan` / `cao_cap`. Mặc định `tieu_chuan` |
| `region_code` | mã tỉnh | ✔ | Dùng để chọn đơn giá. `ALL` = giá chung |
| `build_length_m` | m | ✔ | **Chiều ngang mặt tiền** của phần xây dựng (trục x trong assembly) |
| `build_width_m` | m | ✔ | **Chiều sâu** từ mặt tiền vào trong (trục y) |
| `floors` | tầng | ✔ | Số tầng nổi **không tính tum, không tính hầm**. Tầng lửng: xem câu hỏi mở Q6 |
| `floor_height_m` | m | | Chiều cao tầng trung bình. Mặc định 3 m (form) hoặc trung bình các tầng (assembly) |
| `floor_area_total` | m² | ✔ | Tổng sàn sử dụng = Σ diện tích các tầng + tum |
| `tum_count`, `tum_area_mode`, `tum_area_m2` / `tum_area_percent` | | | Diện tích tum tính theo m² hoặc theo % footprint |
| `basement_count` | | | Số tầng hầm |
| `stair_void_area` | m² | | Diện tích ô thang của **một** tầng. Bị trừ khỏi sàn treo |
| `foundation_type` | key | | `mong_don` / `mong_bang` / `mong_coc`. Để trống thì dùng `mong_bang` |
| `bedroom_count`, `wc_count`, `kitchen_count`, `living_room_count` | cái | | Assembly tự đếm từ block `room` |
| `has_elevator` | bool | | |
| `pricing_policy`, `preferred_supplier_key`, `supplier_match_mode` | | | Cách chọn đơn giá |
| `context_profile_key` + 5 hệ số bối cảnh | | | `geo`, `labor`, `transport`, `difficulty`, `market` |
| `package_type` | key | | **Chưa có.** Gói thầu (phần thô + nhân công / trọn gói), xem Q2 |

Với assembly, các trường trên được **suy ra từ block** (mục 4). Người dùng vẫn có thể ghi đè từng trường khi bấm "preview".

---

## 4. Chuẩn block (assembly)

Quy ước toạ độ mặt bằng (`coord_system = 'plan'`): `x_m` chạy ngang mặt tiền, `y_m` chạy sâu từ mặt tiền vào, `level_index` là tầng (0 = trệt), `z_m` là độ lệch cao độ so với sàn tầng. `length_m` đo theo x, `width_m` đo theo y, `height_m` là chiều cao.

| `component_type` | Ý nghĩa | Tham số bắt buộc | Đóng góp vào fact |
|---|---|---|---|
| `foundation` | Móng | L, W, H, `foundation_type` | `foundation_type`; footprint dự phòng |
| `room` | Không gian (phòng, hành lang, sảnh…) | L, W, H, `space_type` | Xác định **tầng**; footprint tầng; số phòng theo loại; tường; ô mở |
| `wall` | Tường riêng (tường rào, tường mặt tiền trang trí…) | L (chiều chạy), W (dày), H | Ở tầng **có phòng**: coi là một phần vỏ bao, không cộng thêm. Ở tầng **không có phòng**: khối xây = chiều chạy × H |
| `slab` | Sàn | L, W | Xác định tầng; footprint tầng |
| `stair` | Cầu thang | L, W, H, `stair_preset` | Footprint tầng; `stair_void_area` = Σ diện tích thang của tầng lớn nhất |
| `column` | Cột | | Footprint tầng |
| `ceiling` | Trần | | (chưa dùng cho khối lượng) |
| `tum` | Tum | L, W, H | `tum_area_total`, tường tum |
| `roof`, `tum_roof` | Mái | L, W, H, `roof_preset` | Đếm theo loại mái (`roof_preset_count_*`) |

**Quy tắc vẽ để ra số đúng:**
1. Mỗi tầng phải có block `room` hoặc `slab` **phủ kín** mặt bằng tầng, kể cả hành lang, ban công, khu thang. Footprint tầng là hình chữ nhật bao các block `room`/`slab`/`wall`/`stair`/`column` của tầng đó. Chỗ nào không vẽ thì không được tính diện tích.
2. Không dùng khối `room` để vẽ mái. Mái dùng `roof`/`tum_roof`.
3. Ô cửa nhập ở `openings` (cửa đi/cửa sổ/ô gió, có mặt, rộng, cao, cao bậu). Nếu không nhập thì dùng `opening_preset`.
4. `count` > 1 nghĩa là block lặp lại (ví dụ 2 WC giống nhau).

### Cách tính hình học cấp nhà (`assembly-geometry.ts`)

| Fact | Cách tính |
|---|---|
| Tầng (`floors`) | Số level có ít nhất một block `room`, `slab` hoặc `wall` |
| `build_length_m` × `build_width_m` (footprint) | Footprint tầng lớn nhất. Nếu không có tầng nào thì lấy block `foundation` lớn nhất, rồi đến block lớn nhất không phải mái |
| `main_floor_area_total` | Σ footprint các tầng |
| `floor_area_total` | `main_floor_area_total` + diện tích tum |
| `stair_void_area` | Σ diện tích thang của tầng có thang lớn nhất |
| `ground_floor_area` | Footprint tầng thấp nhất (nền) |
| `suspended_slab_area` | Σ (footprint tầng − ô thang tầng đó), tính cho các tầng phía trên tầng thấp nhất |
| `roof_slab_area` | = footprint. **Giả định có sàn mái BTCT**, xem Q5 |
| `tum_roof_slab_area` | = diện tích tum |
| `slab_area_total` | `suspended_slab_area` + `roof_slab_area` + `tum_roof_slab_area` (tổng sàn BTCT phải đổ) |
| `ceiling_area_total` | = `slab_area_total` (trần là mặt dưới các sàn phía trên mỗi tầng) |
| `gross_wall_area_total` (tường xây) | Mỗi tầng: (Σ chu vi phòng × cao + chu vi ngoài × cao tầng) / 2, rồi cộng thêm tường tum |
| `wall_surface_area_total` = `net_wall_area_total` | Tường xây − tổng diện tích ô mở |
| `wall_length_total` | Tường xây / chiều cao tầng |
| `wall_interior_finish_area` | Σ chu vi phòng × cao (mặt trong, tính cả hai mặt vách ngăn) − ô mở. Dùng cho trát và sơn trong |
| `wall_exterior_finish_area` | Chu vi ngoài × cao (cộng tường tum) − diện tích cửa sổ. Dùng cho trát và sơn ngoài |
| `level_<n>_floor_area`, `level_<n>_height_m` | Số liệu từng tầng |

Vì sao tường xây lại chia 2: vách giữa hai phòng bị đếm 2 lần trong "Σ chu vi phòng", còn tường bao chỉ đếm 1 lần. Cộng thêm chu vi ngoài rồi chia 2 thì mỗi bức tường được tính đúng một lần.

> Fact do assembly đưa vào là **fact tường minh**: engine giữ nguyên, không tính lại bằng công thức ước lượng. Rule `set_field` cũng được giữ nguyên.

---

## 5. Chuẩn fact và cơ sở tính (`quantity_basis_key`)

Template chỉ được dùng các cơ sở tính có trong danh sách dưới đây. Mỗi cơ sở tính phải được khai báo trong taxonomy `quantity_basis`.

| Nhóm | Fact | Đơn vị | Ghi chú |
|---|---|---|---|
| Diện tích | `floor_area_total`, `main_floor_area_total`, `footprint_area`, `ground_floor_area`, `tum_area_total` | m² | `tum_area` là alias cũ của `tum_area_total` |
| Sàn / trần | `slab_area_total`, `suspended_slab_area`, `roof_slab_area`, `tum_roof_slab_area`, `slab_net_area`, `ceiling_area_total` | m² | |
| Tường | `wall_surface_area_total` (xây, đã trừ ô mở), `gross_wall_area_total`, `wall_interior_finish_area`, `wall_exterior_finish_area`, `wall_length_total` | m², m | Hai fact `*_finish_area` chỉ có khi nhập bằng assembly |
| Ô mở | `opening_area_total`, `door_count_total`, `window_count_total`, `vent_count_total`, `door_area_total`, `window_area_total` | cái, m² | |
| Đếm | `floors`, `floor_count_total`, `bedroom_count`, `wc_count`, `kitchen_count`, `living_room_count`, `room_count`, `column_count` | cái | |
| Kết cấu | `column_linear_total`, `perimeter` | m | `column_count` hiện do rule đặt |
| Block | `space_type_area_<loai>`, `space_type_count_<loai>`, `roof_preset_count_<preset>`, `interior_bed_count`, `kitchen_counter_length_total_m`, `wc_fixture_set_count`, … | | Chỉ có khi nhập bằng assembly |

Sắp có ở Bước 2: fact cấp block `block.area`, `block.perimeter`, `block.wall_area_net`, `block.floor_finish_area`, `block.door_count`, …

---

## 6. Chuẩn template

### 6.1 Header

| Trường | Quy ước |
|---|---|
| `template_code` | `<loại>_<đối_tượng>_<mức>`, chữ thường, không dấu. Ví dụ: `room_bedroom_tc`, `room_wc_cc`, `foundation_mong_coc_tc`, `structure_column_tc`, `wall_masonry_tc`, `tum_basic_cb`. `<mức>`: `cb` / `tc` / `cc` |
| `template_type` | Phải là một **loại block** hoặc `house`: `foundation`, `room`, `wall`, `slab`, `stair`, `roof`, `tum`, `structure`, `mep`, `house` |
| `room_type` | Chỉ dùng khi `template_type = room` (giá trị = `space_type`: `bedroom`, `wc`, `kitchen`, …) hoặc `foundation` (giá trị = `foundation_type`). Các loại khác **để trống** |
| `house_type`, `style`, `finish_level` | Điều kiện khớp. Để trống = áp cho mọi loại |
| `priority` | Số lớn được ưu tiên khi cùng nhóm `template_type` + `room_type` |
| `version` | Sửa định mức thì **tạo version mới**, không sửa đè, để báo giá cũ vẫn truy được |
| `effective_from/to` | Khoảng thời gian hiệu lực |

### 6.2 Item (dòng định mức)

| `apply_mode` | Khối lượng = | Ghi chú |
|---|---|---|
| `per_area` | `quantity_value` × fact `quantity_basis_key` | Bắt buộc có `quantity_basis_key` |
| `per_unit` | `quantity_value` × fact đếm (`wc_count`…) | Không có basis thì đếm theo `room_type` |
| `fixed` | `quantity_value` | Trọn gói |
| `formula` | Kết quả của `formula_expr` | Khai báo `required_facts`. Thiếu fact thì khối lượng = 0 |
| `per_m2`, `per_room` | (cũ) | **Không dùng cho template mới.** Sẽ chuyển dần sang `per_area` / `per_unit` |

- `waste_factor`: tỉ lệ hao hụt (0.05 = 5%).
- Mỗi item trỏ tới một `catalog_item` (vật tư, nhân công, thiết bị). Đơn giá lấy theo `item_code`.

### 6.3 Cú pháp công thức (`formula.ts`)

- Toán tử: `+ - * / ^`, dấu ngoặc, số thập phân.
- Hàm: `min`, `max`, `round(x, số_lẻ)`, `ceil`, `floor`, `abs`, `sqrt`, `pow`, `clamp(x, min, max)`, `if_gt(a, b, nếu_đúng, nếu_sai)`.
- Biến: tên fact (cho phép dấu chấm, chuẩn bị cho `block.area`). Cách viết cũ `Math.max(...)` vẫn chạy được.
- Fact không tồn tại thì công thức lỗi (khối lượng = 0, có ghi chú). Không chạy được mã JavaScript tuỳ ý.

---

## 7. Danh mục và đơn giá

- `catalog_item.item_type`: `material` | `labor` | `equipment` | `fixture` | `service`. **Nhân công là một item `labor`**, có đơn giá riêng.
- `item_group`: `ket_cau` | `xay_to` | `hoan_thien` | `mep_dien` | `mep_nuoc` | `noi_that` | `khac`.
- Đơn giá: theo `material_key = item_code`, `region_code` (rơi về `ALL`), thời gian hiệu lực, nhà cung cấp (chọn theo `pricing_policy`).
- Mỗi giá phải có `source_note` (nguồn: báo giá nhà cung cấp, thông báo giá, hay giá tham khảo).

---

## 8. Hệ số

| Hệ số | Khi tính theo hạng mục (template/case) | Khi tính theo `base_cost_per_m2` |
|---|---|---|
| Mức hoàn thiện (`finish_*_multiplier`) | **Không áp** (template đã chọn theo mức) | Áp |
| Tum (`tum_coeff`) | **Không áp** (diện tích tum đã nằm trong khối lượng) | Áp |
| Tầng cao (`floors_coeff_per_extra`), hầm, thang máy | Áp | Áp |
| Rule `multiply_coeff` | Áp | Áp |
| Hệ số bối cảnh (5 hệ số) | Áp | Áp |

Engine ghi lại cả hai mức hệ số vào `details` để dễ đối chiếu.

---

## 9. Trạng thái báo giá

| `template_state` khi lưu | `status` | Có được dùng làm case học không |
|---|---|---|
| `candidate` (mặc định) | `draft` | Không |
| `validated_by_admin` | `approved_as_correct` | Có (case gần nhất) |
| `standard` (tick "lưu làm mẫu chuẩn") | `approved_as_correct` | Có (case chuẩn của nhóm) |
| `archived` | `draft` | Không |

Còn mở: giới hạn quyền chọn `validated_by_admin` / `standard` cho admin dự toán (Q7).

---

## 10. Dữ liệu hiện có cần dọn (làm ở Bước 4)

| Template hiện tại | Vấn đề | Đề xuất |
|---|---|---|
| `np_structure_clolumn_cc` | Sai chính tả; `template_type = house` nhưng `room_type = master-room` | `structure_column_cc`, type `structure`, bỏ `room_type` |
| `tpl_wall_colume_std` | Sai chính tả; trộn tường và cột; `room_type = master-room` | Tách thành `wall_masonry_tc` + `structure_column_tc` |
| `tpl_tum_std` | type `house`, finish `co_ban`, `room_type = master-room` | `tum_basic_cb`, type `tum` |
| `tpl_room_bedroom_std`, `np_room_bedroom_cc` | Đèn/dây điện `per_m2` theo **diện tích cả nhà** (ra 177 đèn) | Chuyển sang `per_unit` × `bedroom_count`, hoặc `per_area` × `space_type_area_bedroom` |
| `tpl_room_wc_std` | type `wc` | type `room`, `room_type = wc` |
| Tất cả | Thiếu bê tông, cốt thép theo m² sàn, mái, cầu thang, phòng khách, bếp, **nhân công** | Seed bộ template chuẩn |
| Đơn giá | Giá thử (cọc 250×250 giá 10.000 đ/m) | Nhập bảng giá thật, hoặc giá tham khảo có ghi nguồn |

---

## 11. Câu hỏi mở (cần chốt)

| # | Câu hỏi | Đề xuất |
|---|---|---|
| Q1 | Phương pháp tính: BOQ, diện tích quy đổi, hay cả hai? | Cả hai, có đối chiếu |
| Q2 | Gói báo giá: phần thô + nhân công hoàn thiện / trọn gói / cả hai? | Thêm `package_type`. Template gắn với gói |
| Q3 | Đơn giá thật: công ty có bảng giá (Excel) không? | Làm chức năng nhập Excel |
| Q4 | Nhân công tính theo m² sàn hay theo định mức công từng hạng mục? | Theo m² sàn ở tầng 1, theo hạng mục ở BOQ |
| Q5 | Nhà mái ngói/tôn (mái Thái, mái đơn) có sàn mái BTCT không? | Lấy từ `roof_preset`: mái BTCT dán ngói = có sàn, kèo thép lợp ngói/tôn = không có sàn, chỉ có trần |
| Q6 | Tầng lửng tính là tầng hay tính % diện tích? | Block `room` có cờ `is_mezzanine`, tính theo diện tích thực |
| Q7 | Ai được duyệt báo giá thành case chuẩn? | Chỉ vai trò admin hoặc trưởng dự toán |

---

## 12. Nhật ký thay đổi Bước 1 (2026-12-10)

1. **Công thức an toàn**: bỏ `new Function` ở engine, ở 2 route recompute và ở màn hình xem thử, thay bằng `formula.ts`.
2. **Gộp logic trùng**: 2 route recompute dùng chung hàm của engine (trước đây chép lại và đã lệch nhau).
3. **Hình học assembly** (`assembly-geometry.ts`):
   - footprint không còn lấy nhầm block mái;
   - diện tích tum được truyền vào engine;
   - số tầng, diện tích sàn tính theo từng tầng;
   - tường tính từ phòng và trừ ô mở;
   - block tường tính theo chiều chạy (trước đây tính theo chu vi);
   - có `stair_void_area`.
4. **Sàn / trần**: công thức mới ở mục 4, cho cả nhập bằng form và bằng assembly. Trước đây nhà 2 tầng chỉ tính 1 sàn.
5. **Hệ số**: không nhân hệ số hoàn thiện và hệ số tum khi đã bóc theo hạng mục.
6. **Trạng thái lưu**: mặc định lưu là `draft` / `candidate`. Chỉ báo giá đã thẩm định mới dùng làm case.
7. Rule `set_field` và fact tường minh từ assembly được giữ nguyên khi tính lại fact dẫn xuất.

So sánh trên nhà mẫu "Nhà phố 2 tầng + tum 5×16":

| Số liệu | Trước | Sau |
|---|---|---|
| Footprint | 88,56 m² (lấy nhầm mái) | 80 m² |
| Tum | 0 m² | 16,72 m² |
| Sàn BTCT | 88,56 m² | 150,22 m² |
| Tường xây (net) | 37 m² | 347,5 m² |
| Hệ số tổng | 1,11 | 1,00 |

Tổng tiền **vẫn chưa sát thực tế**, vì bộ template và đơn giá còn thiếu (Bước 4).

## 13. Dọn trang – Đợt 1 (2026-12-10)

- **Đã bỏ engine v1** (khái toán theo recipe %): `src/lib/estimate/engine.ts`, các API `/api/estimates` và `/api/estimates/generate`, các API recipe và recipe-items, và phần recipe trong trang bảng giá.
  - `/estimates` giờ chuyển hướng sang `/estimates/generate-v2`.
  - Bảng `estimation_recipes` và `estimation_recipe_items` vẫn còn trong schema và DB, không còn code dùng. Sẽ xoá bằng migration khi chốt.
- **Đã bỏ** `/settings/result-v2` (trang chỉ chuyển hướng). generate-v2 mở thẳng `/estimates/result-v2`.
- **"Dữ liệu gốc" đổi thành "Bảng giá vật tư dự toán".** Engine v2 vẫn đọc bảng `estimation_material_prices`, nên chưa bỏ được. Sẽ gộp với "NCC & bảng giá" khi làm phần thành tiền.
- **Menu Dự toán:**
  - Người dùng: Dự toán theo kích thước · Nhập từ văn bản (AI) · Phương án khối · Dựng khối 2D · Dựng khối 3D · Dự toán theo khối.
  - Admin: Thư viện định mức · Bảng giá vật tư dự toán · Rule khối → template · Preset khối 2D/3D · Danh mục dự toán · Hệ số bối cảnh · Hệ số tính.

## 14. Dọn trang – Đợt 2 (2026-12-10)

- **Trang mới `/estimates/saved` "Dự toán đã lưu"** (API `GET /api/estimates/v2`).
  - Lọc theo khách (tên hoặc SĐT), trạng thái, khoảng ngày. Có phân trang.
  - Các cột: nguồn (form / phương án khối), diện tích, số tầng, tổng, đơn giá/m², trạng thái, người lưu.
- **Component kết quả dùng chung** `src/components/estimate/EstimateResultView.tsx`. Hai trang dưới đây chỉ còn là lớp bọc mỏng:
  - `/estimates/result-v2`: bản xem trước từ form;
  - `/estimates/result-v2/[id]`: dự toán đã lưu, có link về khách hàng và phương án khối.
  - Component thêm các phần: số liệu bóc tách, cảnh báo, giả định, đơn giá/m², và các hạng mục không thuộc template (rule/case).
- **Trang "Dự toán theo khối"**:
  - Vẫn giữ là trang riêng, vì có quy trình sales (brief, proposal, chi phí theo tầng).
  - Có thêm nút **"Lưu dự toán"**: gọi `POST /api/assemblies/[id]/estimate-preview` với `save: true`, lưu ở trạng thái nháp.
- generate-v2 sau khi lưu hiện link "Mở dự toán đã lưu". Thẻ KPI "Dự toán đã gửi" ở dashboard trỏ tới `/estimates/saved`.

## 15. Dọn trang – Đợt 3 (2026-12-10)

- **5 trang cấu hình đã gộp vào trang `/settings/estimate-config` "Danh mục & tham số"**, mỗi trang thành một tab:

  | Tab | `?tab=` |
  |---|---|
  | Danh mục | `taxonomies` |
  | Preset khối 2D/3D | `presets` |
  | Rule khối → template | `bundles` |
  | Hệ số bối cảnh | `context` |
  | Hệ số tính | `coefficients` |

- Nội dung các trang cũ giờ là component trong `src/components/estimate/settings/*Panel.tsx`, logic giữ nguyên.
- Các đường dẫn cũ (`/settings/estimate-taxonomies`, `/settings/assembly-presets`, `/settings/assembly-template-bundles`, `/settings/estimate-context-profiles`, `/settings/estimate-coefficients`) tự chuyển sang tab tương ứng.
- Menu Dự toán phần admin còn 3 mục: Thư viện định mức · Bảng giá vật tư dự toán · Danh mục & tham số.

Còn lại:
- **Đợt 4:** gộp bảng giá.
