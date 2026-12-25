---
name: soan-mat-gcn
description: "Soạn bộ 3 văn bản cấp lại Giấy chứng nhận do bị MẤT theo đúng mẫu đã ký: công văn đề nghị UBND xã niêm yết công khai, báo cáo hủy GCN và đề xuất cấp lại, quyết định hủy GCN cũ và cấp GCN mới. Dùng khi người dùng nói mất giấy chứng nhận, mất GCN, mất sổ đỏ, cấp lại GCN do mất, niêm yết mất GCN, hoặc gọi /soan-mat-gcn. Không dùng cho thông báo trả lại hồ sơ (skill soan-tra-lai) và bộ BC-TB-PC trình ký (skill soan-van-ban)."
---

# Soạn bộ văn bản cấp lại GCN do mất

Hồ sơ mất giấy chứng nhận được **giải quyết**, không bị trả lại. Một lệnh ra đủ ba file, dùng chung
một `ho_so.json`:

| File | Văn bản | Người ký |
|---|---|---|
| `CV <mã>.docx` | Công văn đề nghị UBND xã niêm yết công khai 15 ngày | Phó Giám đốc |
| `BC <mã>.docx` | Báo cáo hủy GCN và đề xuất cấp lại | **Cán bộ thẩm định** (`can_bo_thu_ly` trong cấu hình) |
| `QD <mã>.docx` | Quyết định hủy GCN cũ, cấp GCN mới — Điều 1–3 chính là mục 1–3 của `BC` | Phó Giám đốc |

Thứ tự thật của thủ tục khác lúc soạn: `CV` ký trước; xã niêm yết 15 ngày rồi có 5 ngày gửi kết
quả về; `BC` và `QD` chỉ trình ký sau đó.

## Tài nguyên

Skill này dùng chung script và mẫu với skill `soan-van-ban` của cùng plugin: thư mục
`../soan-van-ban/` tính từ thư mục chứa file SKILL.md này. Không đi tìm mẫu trên máy người dùng,
không tự dựng lại mẫu.

## Kiểm tra pháp lý trước khi soạn

Script soạn tự xét phiếu trong `<thư mục tổng>\kiểm tra pháp lý\`: chưa "ĐỦ ĐIỀU KIỆN", phiếu sai thủ tục, sót một
bên hay sót số GCN thì in `PHÁP LÝ CHƯA ĐẠT` và không sinh văn bản. Báo nguyên lý do cho người dùng, sang skill
`kiem-tra-phap-ly` làm nốt; không tự sửa phiếu cho qua. Chưa có phiếu thì nhắc một câu rằng hồ sơ chưa kiểm thẩm
quyền, ngăn chặn; người dùng bảo cứ soạn thì soạn. Riêng
mất GCN luôn hỏi: GCN do ai cấp, đã đăng ký biến động qua VPĐK chưa. GCN do UBND huyện trước đây hoặc UBND
xã cấp mà chưa đăng ký biến động thì UBND xã cấp lại, không phải Chi nhánh (QĐ 105/2026/QĐ-UBND, Phụ lục 1
Phần III mục XXXI).

## Một hồ sơ

```bash
node <soan-van-ban>/scripts/lam_ngay.js --vao "<...>\hs chuyển\mất giấy chứng nhận\A.pdf" --bo-mau "mất giấy chứng nhận"
```

Hồ sơ nằm trong `hs chuyển` thì **không truyền `--goc-ra`**: kết quả tự về `kết quả chuyển\<mã
ngắn> <tên chủ> - Mất giấy chứng nhận\`. Hồ sơ ngoài thư mục đó thì thêm `--goc-ra "<thư mục kết
quả>"`. Nhiều hồ sơ thì xếp chung vào `hs chuyển\mất giấy chứng nhận\` rồi chạy
`--vao "<...>\hs chuyển"`.

Bốn lượt như skill `soan-van-ban`: chạy lệnh → đọc **một** `mini.pdf` nó in → điền khung
`ho_so.json` đã sinh sẵn → chạy **lại đúng lệnh đó** ra `.docx`. Khung không có khối `du_kien`:
câu văn đã cố định trong mẫu, chỉ điền **dữ kiện** vào từng ô, chép đúng giấy tờ. Script in nghĩa
từng ô ngay ở lượt 1, và `khung_mau.txt` cho thấy mỗi ô nằm giữa câu nào.

Hay sai nhất:
- Ba ô chỉ người khác nhau: `nguoi_de_nghi` (người nộp hồ sơ, viết giữa câu, có ủy quyền thì thêm
  "(UQ: …)"), `gcn_chu_su_dung` (chủ trên GCN bị mất), `nguoi_duoc_cap` (người nhận GCN mới, viết
  "ông A và vợ bà B").
- `gcn_moi_so` chưa có thì để rỗng: script đánh «CẦN ĐIỀN» đúng chỗ, không bao giờ lấy số GCN cũ.
- Mã hồ sơ chỉ có trong hệ thống: để rỗng **trừ khi người dùng gõ trong câu lệnh**. Không lấy mã
  in trong bản scan. Ngày ký, số văn bản để trống.

## Ngăn chặn giao dịch

Script tra danh sách ngăn chặn trước khi sinh văn bản, như skill `soan-van-ban` (mục "Danh sách
ngăn chặn" của nó: thư mục `ngăn chặn`, cách lấy danh sách mới khi chưa có hoặc đã cũ). Gặp
`NGĂN CHẶN` thì báo nguyên các dòng trùng và dừng; chỉ ghi `da_kiem_ngan_chan` (lời người dùng, kèm
mã `[NC-…]` của từng dòng) khi chính người dùng xác nhận. Hồ sơ mất GCN thường có tên trong trang "DS GCN bị thu hồi" (dòng "niêm yết công khai mất
GCN") — vẫn để người dùng xác nhận, không tự cho qua.

## Bàn giao

Báo đúng ba điều: ba file ở đâu · còn bao nhiêu ô «CẦN ĐIỀN», ô nào · chỗ nào trong hồ sơ mờ hoặc
mâu thuẫn. Kèm dòng `Tra ngăn chặn` (file nào, cập nhật lúc nào). Luôn nhắc: `BC` có câu "không
nhận đơn thư phản ánh" nên `BC` và `QD` chỉ trình ký sau khi xã gửi kết quả niêm yết đúng như vậy;
có người phản ánh thì bộ mẫu này không dùng được, báo người dùng tự xử lý.
