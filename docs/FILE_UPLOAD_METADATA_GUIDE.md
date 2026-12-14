# Lưu trữ file upload (Cloudinary)

Mọi file upload của hệ thống nằm trên Cloudinary. Không còn lưu file trên máy chủ (`public/uploads`) hay qua server webhook cũ.

## Cấu hình
Trong `.env` (xem `.env.example`):
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: bắt buộc.
- `CLOUDINARY_FOLDER_PREFIX`: thư mục gốc, mặc định `crm`.

Sau khi sửa `.env` phải khởi động lại server. Kiểm tra kết nối và dung lượng tại **Quản trị → Lưu trữ file (Cloudinary)** (`/settings/cloudinary`).

Giới hạn gói miễn phí (đã kiểm tra cả ở trình duyệt lẫn server): ảnh 10MB, video/âm thanh 100MB, file khác 10MB.

## Thành phần
- `src/lib/cloudinary.ts` (chỉ server): upload, xoá, đọc link, trạng thái tài khoản.
- `src/lib/media-url.ts` (dùng được ở trình duyệt): ảnh thu nhỏ, ảnh bìa video, link tải về giữ tên file.
- `src/lib/file-records.ts`: dọn file trên Cloudinary khi không còn nơi nào dùng.
- `src/components/common/FileUpload.tsx`: nút/vùng kéo thả upload có thanh tiến trình.
- `src/components/common/ImageUploadField.tsx`: ô chọn một ảnh (avatar, logo).
- Bảng `file_records`: metadata chung của file.

## API
`POST /api/files/upload` (`multipart/form-data`):
- `file` (bắt buộc)
- `purpose`: vd. `project_document`, `diary_image`, `asset_document`, `asset_action`, `avatar`, `print_logo`
- `owner_type` (`project` | `customer` | `asset` | `user`) và `owner_id`
- `tag` (tuỳ chọn)

Thư mục trên Cloudinary: `crm/<projects|customers|assets|users>/<owner_id>/<purpose>`; không có chủ sở hữu thì `crm/general/<purpose>`.

Trả về `{ data: FileRecord }` gồm `id`, `file_url`, `file_name`, `mime_type`, `thumbnail_url`…

Quyền: admin, manager, sales. Riêng avatar của chính mình thì mọi tài khoản đều upload được.

`POST /api/upload-audio`: ghi âm cuộc gọi. Chuyển giọng nói thành chữ trước, thành công mới lưu vào `crm/customers/<id>/audio`.

## Trường chính của `file_records`
- `storage_provider = 'cloudinary'`
- `external_file_id` = `storage_filename` = `public_id` trên Cloudinary
- `bucket` = `resource_type` (`image` | `video` | `raw`)
- `display_name`: tên gốc khi upload
- `purpose`, `owner_type`, `owner_id`: phân loại nghiệp vụ
- `metadata_json`: kích thước, định dạng, thời lượng…

## Xoá file
Khi bỏ hoặc xoá dữ liệu có file (tài liệu dự án, ảnh nhật ký, ảnh lỗi, tài liệu tài sản, avatar, logo, ghi âm), hệ thống kiểm tra xem còn nơi nào dùng file không. Nếu không còn thì xoá trên Cloudinary và đặt `file_records.is_active = false`.

Một file có thể dùng ở nhiều nơi bằng cách gửi `file_record_id` (vd. `POST /api/projects/[id]/documents`) thay vì upload lại.

## Nhật ký dự án
Ảnh/video nhật ký lưu ở `project_diary_media`. Trang `/projects/[id]/diary` có viewer toàn màn hình (bấm ảnh để mở; `←` `→` `Esc`). Ảnh thu nhỏ do Cloudinary nén và cắt đúng cỡ, video có ảnh bìa.
