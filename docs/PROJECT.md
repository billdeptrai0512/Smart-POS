# Smart POS — Project Vision & Development Tracker

## Niche mục tiêu
Xe cà phê mang đi quy mô nhỏ (1–3 nhân viên), bán buổi sáng, vận hành theo ca.

## Vấn đề cốt lõi cần giải quyết
1. Nhân viên không ghi kịp số ly khi đông khách → mất dấu đơn
2. Không đếm chính xác số ly → không tính được P&L thực
3. Không quản lý thất thoát nguyên liệu → không ước lượng được mua hàng
4. Chủ không biết tiền trong két có khớp với doanh thu app hay không
5. Không biết nên mua bao nhiêu nguyên liệu cho ngày mai / tuần

---

## Trạng thái tính năng hiện tại

### Bán hàng (`/pos`)
- [x] Bấm đơn nhanh, Extra options, topping (mua sẵn hoặc tự nấu từ nguyên liệu), ghi chú từng món
- [x] Offline-first, đồng bộ tự động khi có mạng; realtime giữa các thiết bị
- [x] Bàn ngồi + mang đi chung một màn: lưới bàn kéo-thả, đổi tên bàn, tách Ra món / Tính tiền / Dọn bàn, layout tablet chia đôi
- [x] Giảm giá: từng món / cả đơn, chương trình giảm giá tự động theo lịch và theo loại bàn
- [x] In phiếu bếp + bill có QR VietQR (máy in LAN và USB trên Android qua Capacitor)
- [x] Thanh điều hướng chung, chuông Thông báo (Cần chuẩn bị / Cần bổ sung / Việc cần làm), giữ màn hình sáng

### Kiểm soát tài chính (2 lớp độc lập)
- [x] **Lớp 1 — Đối soát tiền mặt**: Thực thu tiền mặt + chuyển khoản tự lưu khi rời ô, so với doanh thu app (Khớp / Thiếu / Dư); quản lý sửa được ngày quá khứ
- [x] **Lớp 2 — Đối soát nguyên liệu**: kiểm kê tồn quầy cuối ca, tồn lý thuyết = đầu kỳ + nhập − tiêu hao theo công thức; trừ cả đơn bán sau giờ đếm; tiêu hao từng ngày lưu đóng băng (`daily_ingredient_usage`)
- [x] Thẻ "Khả năng bấm thiếu": phân rã hao hụt theo công thức, kết hợp két dư/thiếu

### Nhật ký & Báo cáo (`/history`, `/report`)
- [x] Nhật ký bán hàng + Thu chi, biểu đồ cột theo thứ cho tuần/tháng, phân trang >1000 đơn
- [x] Báo cáo dòng tiền / doanh thu theo ngày hoặc khoảng ngày; tồn kho chia theo nhóm nguyên liệu; so sánh Thực thu/Doanh thu
- [x] In báo cáo dòng tiền cuối ca (xem trước rồi in)
- [x] Chia sẻ phiếu kiểm kê: nút "Chia sẻ" trong xem trước "In kiểm kê" gửi đúng tờ in thành ảnh PNG (`PrintPreview` prop `shareName`)
- [x] Chia sẻ báo cáo: nút "Chia sẻ" cuối tab Dòng tiền → ảnh PNG 1080px (doanh thu, số ly, tiền mặt/CK, thực nhận, chi tiết thực chi theo mục; không có lợi nhuận) → bảng chia sẻ của máy để gửi Zalo (`ShareReportModal`, `lib/shareImage.ts`). App native dùng `@capacitor/share` + `@capacitor/filesystem` (ghi ảnh vào cache rồi mở bảng chia sẻ); web/PWA dùng Web Share API, không hỗ trợ thì tải ảnh về
- [ ] Nút chia sẻ báo cáo nhanh (screenshot → Zalo)
- [ ] Phân tích menu: Star / Plow / Puzzle / Dog (Menu Engineering) — đợt 1 (lãi ở chi tiết món / tùy chọn / topping) xong, đợt 2–3 chưa làm (xem Roadmap)

### Tồn kho (`/inventory`)
- [x] Trang Kiểm kê và Nguyên liệu tách riêng; in phiếu kiểm kê tồn quầy
- [x] Quy cách đóng gói 2 cấp (thùng/hộp), bao bì, tồn tối thiểu cho kho và quầy, nhãn Hết / Sắp hết
- [x] Kho tổng dùng chung nhiều chi nhánh: Soạn cho ngày mai, Chia hàng, Bổ sung tồn kho, cho phép kho âm
- [x] Bán thành phẩm: sản xuất mẻ, huỷ mẻ, Nhật ký thành phẩm + nguyên liệu gốc
- [x] Nhật ký nguyên liệu có lọc (địa chỉ, loại thẻ, người ghi nhận, công nợ); công nợ nhà cung cấp, tab Công nợ
- [x] Tổng hợp nhập kho (`/inventory/summary`), giá vốn bình quân gia quyền (WAC)
- [x] Gợi ý đi chợ / dự báo chạy hết theo tiêu hao thực tế

### Danh mục (`/category`)
- [x] Một danh sách Thực đơn gộp Món chính / Bán thành phẩm / Topping; sắp xếp bằng giữ + kéo
- [x] Trang chi tiết món: Định lượng | Tùy chọn thêm (giá ±, gợi ý học từ các món khác)
- [x] Lãi mỗi ly + % giá vốn ở trang chi tiết món (vàng khi vốn > 40%; thẻ món giữ gọn như menu bán hàng), lãi cộng thêm và lãi cả ly của từng tùy chọn, thẻ Giá cộng thêm · Giá vốn · Lãi mỗi phần cho topping, nhãn "Tốn vốn" cho tùy chọn miễn phí mà tốn nguyên liệu, cảnh báo NVL chưa có giá nhập
- [x] Nhập / xuất Excel toàn bộ (món, nguyên liệu, công thức, topping, giảm giá, quy cách)

### Quản lý địa điểm (`/addresses`)
- [x] Multi-address: menu, giá, nhân viên, báo cáo riêng từng xe; nhân bản chi nhánh chép đủ cấu hình
- [x] Thẻ tổng theo Hôm nay / 7 / 30 ngày / khoảng ngày; thẻ địa chỉ hiện KPI, gói và ngày hết hạn
- [x] Việc cần làm theo địa chỉ, tab Nhân sự, soft-delete địa chỉ, backup & restore

### Onboarding & gói cước
- [x] Màn đăng nhập: Đăng nhập · **Đăng ký** → nhập tên quán → **Tạo quán**: tạo ngay quán thật bằng tài khoản ẩn danh Supabase (anonymous sign-ins), chi nhánh + menu mẫu, vào thẳng trang Nguyên liệu (`AuthContext.startShop`)
- [x] Chi nhánh đầu tiên của mỗi chủ tự có **dùng thử 3 ngày** (trigger `grant_trial_on_first_address`, 20261209); chi nhánh sau theo luật gói thường
- [x] **Lưu tài khoản** sau: dòng đầu chuông "Việc cần làm" (+1 số chuông) → /signup ở chế độ Lưu tài khoản (tài khoản, mật khẩu, email), giữ nguyên quán (`saveAccount`, RPC `set_my_username`). Chưa lưu thì Đăng xuất dẫn sang đây; "Đăng xuất không lưu" (bấm 2 lần) xoá mềm chi nhánh rồi đăng xuất
- [x] Demo "một ngày của quán" (khách dùng thử localStorage, 6 bước) **tạm ẩn**, code còn nguyên
- [x] Gói 88.888đ/tháng/địa chỉ, thanh toán chuyển khoản tự xác nhận (SePay webhook), hoàn tiền 7 ngày đầu
- [x] PWA (cập nhật có tiến độ tải) + app Android/iOS qua Capacitor; SEO cơ bản (robots, sitemap, JSON-LD)
- [ ] Checklist thiết lập quán 4 việc: Nguyên liệu (đơn vị, giá) → tạo NVL → gắn vào món → nhập tồn thực tế
- [x] Nút "Liên lạc" (mở Zalo) ở góc phải dưới mỗi quán trong thẻ "Quán mới"; form Lưu tài khoản có ô "Số Zalo" không bắt buộc (lưu `users.phone` qua `set_my_phone`, không đổi DB)
- [x] Thẻ "Quán mới" ở /admin/dashboard (2027-01-02) thay phễu: từng quán đã xong việc nào, kẹt ở đâu, im lặng bao lâu (chỉ tính lúc có người thao tác), bán được mấy đơn trên mức nhận quà (vd 19/27 đơn), còn thiếu thực thu nào; "ổn" = bán đơn ở 2 ngày khác nhau. Hai bước cuối: đổi quà 88.888đ thành 1 tháng, rồi có đơn ở ngày thứ 2; đủ cả hai thì quán sang thẻ "Cách dùng của quán" (biểu đồ tròn theo 7 ngày qua: dùng đủ / không lưu thực thu / không kiểm kê / chỉ bán đơn / không có đơn); hết dùng thử chưa trả phí là "Rớt"; quán đã xoá chỉ đếm số (bao nhiêu quán không lưu tài khoản), không liệt kê. Mở một nhóm trong biểu đồ thấy gói, hạn dùng và lần cuối bán / lưu thực thu / kiểm kê của từng quán (20270103). Cần chạy migration `20270102_admin_new_shops.sql`
- [x] Dọn quán không tài khoản: xoá mềm sau 7 ngày nếu 7 ngày không có đơn, chưa từng trả tiền (cron `purge-anonymous-shops`, 20261213)
- [ ] Dọn quán có tài khoản không hoạt động sau 90 ngày (chưa chốt "không hoạt động" tính theo gì, có báo trước không)
- [ ] CAPTCHA cho anonymous sign-ins (chống tạo quán rác)

### Admin (nội bộ, chỉ role admin)
- [x] Phễu khách mới (8 nhóm, theo có/chưa kiểm kê, ngưng trước/sau trả phí), cấp dùng thử 3 ngày
- [x] Admin Dashboard (`/admin/dashboard`): tổng quan billing + customer health toàn hệ thống — MRR-equivalent, số địa chỉ active/trial, delta so tháng trước, feed hoạt động (payment/địa chỉ mới/referral/review); giao diện gọn 2027-01: hoạt động hôm nay trên tổng địa chỉ + Cần chú ý ở đầu trang, số quán đang trả phí (tiền thật, kèm mới / nghỉ trong 30 ngày), công tắc "Tính tiền user" là nút nổi góc phải dưới (chạm 2 lần mới đổi), nút "Liên lạc" Zalo ở từng quán, "Cần chú ý" không đếm quán còn ở Phễu quán mới và báo không hoạt động từ 7 ngày, bỏ thẻ Sức khoẻ vận hành (RPC `admin_ops_health` còn trong DB, không dùng)
- [x] Đối soát thanh toán (`/admin/reconciliation`): danh sách "Cần chú ý" (lệch tiền, sắp hết hạn, không hoạt động, đã rời bỏ...), resolve thủ công có audit log
- [x] Mock/Reset gói cước cho địa chỉ (test flow không cần chuyển khoản thật)
- [x] Xoá dữ liệu bán hàng theo địa chỉ (công cụ hỗ trợ)

### Infrastructure
- [x] DB indexes cho orders, order_items, shift_closings, expenses
- [x] RPC aggregate thay thế 2 query riêng (revenue + cups)
- [x] Không còn select('*') — tất cả query dùng column list cụ thể
- [x] Fetch cache báo cáo (`services/cache.ts`, navigation lần 2 instant)
- [x] useMemo / O(1) Map lookup — không re-render thừa
- [x] Error tracking: Sentry (`@sentry/react`), gắn context addressId/role, alert lỗi mới
- [x] CI: GitHub Actions chạy lint/typecheck/test + check search_path trên mọi PR
- [x] Skill `/ponytail-review` trong `.claude/skills/` (chép từ plugin [ponytail](https://github.com/DietrichGebert/ponytail) v5.4.0, commit `c018488`): rà bug, bảo mật, tải, test, code thừa; chỉ báo cáo, không sửa code. Chép thẳng vào repo vì phiên cloud không tải plugin khai trong `settings.json`
- [x] Realtime gate theo multi-device: chỉ mở kênh `orders-realtime` / `shift-closing-db` khi ≥2 phiên hoạt động cùng địa chỉ — tránh phí quota khi chỉ 1 thiết bị
- [x] Đồng bộ đơn offline idempotent (order id client-generated UUID, retry không tạo trùng)
- [x] Test tiền tầng SQL trên staging thật: `npm run test:inventory` (nhập kho/WAC), `npm run test:money` (bán hàng — `bulk_create_orders`)

---

## Roadmap ưu tiên

> Các mục dưới đây còn mở trong code nhưng chưa được Bill xác nhận lại thứ tự ưu tiên (2026-12-02).

### Ngắn hạn
- (chưa có mục nào, Bill chọn tiếp từ Trung hạn)

### Trung hạn
- [ ] **Daily target + KPI**: Chủ đặt mục tiêu ly / doanh thu ngày. Hiển thị tiến độ trên POS. Đồng bộ với 2 lớp kiểm soát (tiền khớp + nguyên liệu khớp) để tính KPI ca thực tế.
- [ ] **Push notification**: Cảnh báo tồn kho thấp, doanh thu đạt mục tiêu
- [ ] **Menu Engineering**: phân loại món Star / Plow / Puzzle / Dog. Phân tích đầy đủ: [Claude Doc](https://claude.ai/artifact/EaK7gs33sBdkwCPZ9CXeYp).
  - [x] Đợt 1 (2026-12-02) — lãi ở `/category`, chỉ hiển thị, không đổi cách tính giá vốn (`src/utils/margin.ts`, `COST_WARN_PCT = 40`):
    - Chi tiết món: nút "+ Thêm nguyên liệu" lên đầu; thẻ Giá bán · Giá vốn · Lãi mỗi ly + thanh tỉ lệ vốn/lãi, cảnh báo vốn > 40%, NVL chưa có giá nhập
    - Tùy chọn thêm: 3 chip Lãi thêm · Lãi cả ly · Vốn % (vàng khi > 40%); nhãn "Tốn vốn" khi miễn phí mà tốn NVL
    - Topping: thẻ Giá cộng thêm · Giá vốn · Lãi mỗi phần (từ nguồn tồn kho)
    - Thẻ món ở danh sách giữ gọn như menu bán hàng (không hiện lãi)
  - [ ] Đợt 2 — thẻ "Hiệu quả thực đơn": xếp 4 nhóm Món chủ lực / Bán chạy lãi mỏng / Lãi cao ít bán / Nên bỏ theo số ly bán 7–30 ngày, chia theo nhóm menu (divider). Tính trên client, **không đổi schema** (Bill chốt: hiếm đổi giá → chia `orders.total` theo tỉ lệ giá hiện tại). Sửa luôn `productStats` thiếu tiền topping + chưa trừ giảm giá. *Chưa chốt: đặt ở `/report` hay `/category` (đề xuất `/report`).*
  - [ ] Đợt 3 — bảng tùy chọn thêm theo tỉ lệ khách chọn × lãi mỗi lần; góc nguyên liệu (NVL chiếm nhiều vốn nhất, tăng giá 10% thì món nào rớt, NVL chỉ phục vụ món Nên bỏ)
  - [ ] Tuỳ chọn — lưu `order_items.unit_price` nếu sau này hay đổi giá

### Đã xong từ roadmap cũ
- [x] Cải thiện /addresses: KPI trên card địa điểm
- [x] Cổng thanh toán tự động + Admin dashboard
- [x] Onboarding tự động (demo có hướng dẫn) → 2026-12: thay bằng Đăng ký tạo quán thật ngay

---

## Monetization
Chi tiết: `docs/MONETIZATION.md`.
- **Free**: Bán hàng, chốt ca, kho, công thức, menu — không giới hạn
- **Trả phí**: 88.888đ/tháng/địa chỉ (dùng thử 3 ngày) — mở khoá trọn bộ báo cáo (dòng tiền, lợi nhuận, tồn kho)

---

*Cập nhật lần cuối: 2027-01-02*
