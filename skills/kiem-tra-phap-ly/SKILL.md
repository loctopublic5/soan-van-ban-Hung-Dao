---
name: kiem-tra-phap-ly
description: "Kiểm tra pháp lý hồ sơ đất đai TRƯỚC khi soạn văn bản, đăng ký biến động hay giao dịch bảo đảm (đăng ký, thay đổi, xóa thế chấp): có đúng thẩm quyền Chi nhánh VPĐK không (hay của UBND xã, Văn phòng Thành phố), có bị ngăn chặn, kê biên, tranh chấp, thế chấp không, có đủ điều kiện chuyển quyền, tách, hợp thửa, đủ hồ sơ không; kèm điều luật. Dùng khi người dùng nói kiểm tra pháp lý, thẩm định trước khi làm, có làm được không, đủ thẩm quyền chưa, có bị ngăn chặn không, đủ điều kiện tách thửa không, kiểm hồ sơ thế chấp, giải chấp, hoặc gọi /kiem-tra-phap-ly. Không soạn văn bản: đủ điều kiện thì chuyển skill soan-van-ban hoặc soan-mat-gcn, phải trả lại thì soan-tra-lai."
---

# Kiểm tra pháp lý trước khi soạn

Vào vai viên chức thẩm tra của Chi nhánh Văn phòng Đăng ký đất đai. Câu hỏi phải trả lời: **hồ sơ
này Chi nhánh có được làm không, và làm lúc này có bị chặn không.** Máy lập phiếu và đề xuất, cán
bộ quyết. Sai ở khâu này thì văn bản soạn đẹp đến mấy cũng bị hủy, nên không chắc thì ghi "Cần xem".

Script, tiêu chí nằm ở skill `soan-van-ban` cùng plugin: thư mục `../soan-van-ban/` tính từ thư mục
chứa file này.

## Một hồ sơ

```bash
node <soan-van-ban>/scripts/kiem_phap_ly.js --vao "<...>\hs chuyển\A.pdf" --bo-mau "<tên mẫu>"
```

Tên mẫu như skill `soan-van-ban` ("tách thửa tặng cho", "mất giấy chứng nhận"…). Giao dịch nguyên thửa,
đính chính chỉ cần "thừa kế", "chuyển nhượng", "tặng cho", "đính chính": lúc kiểm chưa phải chọn trang 4 hay cấp đổi.
Có tách thửa thì phải nói rõ và có đổi chủ hay không.
Thủ tục không có mẫu văn bản riêng vẫn có phiếu: "đổi tên", "thay đổi thông tin"; "thỏa thuận vợ chồng", "bản án",
"xử lý tài sản thế chấp"; "xóa ghi nợ"; và nhóm thế chấp (mục dưới). "Xóa nợ" phải hỏi lại: xóa thế chấp hay xóa ghi nợ thuế, đất.
Người dùng chưa nói thủ tục thì hỏi. Hồ sơ ngoài `hs chuyển`, `hs trả lại` thì thêm `--goc "<thư mục
tổng của phòng>"`.

1. **Chạy lệnh**: sinh phiếu `<thư mục tổng>\kiểm tra pháp lý\A.json`, chỉ gồm tiêu chí của thủ tục
   đó, mỗi tiêu chí có sẵn `cach_kiem` và `can_cu`.
2. **Đọc hồ sơ.** Bản scan thì lọc trang trước rồi đọc một `mini.pdf`: chạy `lam_ngay.js` lượt 1 của
   skill `soan-van-ban` với cùng `--vao`, `--bo-mau`. Lượt đó chưa sinh văn bản, và lúc soạn dùng lại được. Thủ tục không có mẫu văn bản riêng thì chạy
   `loc_trang.js --pdf "<hồ sơ>" --ra "<thư mục tạm>" --mini-pdf`.
   Trang 3, 4 và trang bổ sung của GCN phải đọc: thế chấp, ghi nợ, biến động cũ nằm ở đó. Script in
   `Không có trong mini.pdf: tr. …` mà không phải trang trắng thì mở đúng các trang đó trong bản gốc.
3. **Điền phiếu**: `ngay_tiep_nhan`; `tra_cuu.gcn` (mọi số GCN, mỗi số một ô) và `tra_cuu.nguoi` (mỗi người
   một ô `"Họ tên, số căn cước"`, đủ **mọi bên**: vợ chồng, đồng sở hữu, người ủy quyền, chủ cũ trên GCN);
   `tra_cuu.thua` (mọi thửa, dạng `"thửa/tờ"`, vd. `"19/5"`); mỗi tiêu chí một `ket_qua`, `ly_do`, `nguon`.
   `tra_csdl`: ghi MỘT lần `"Cán bộ <tên> tra CSDL và công văn đến dd/mm/yyyy"`, dùng chung cho mọi tiêu chí phải tra; chỉ ghi khi cán bộ nói đã tra.
4. **Hỏi cán bộ một lượt** mọi điểm chỉ họ tra được (mục dưới), ghi câu trả lời vào phiếu.
5. **Chạy lại đúng lệnh đó**: script tra danh sách ngăn chặn, soát phiếu, in kết luận và xuất `A.docx` cạnh
   phiếu để in, kẹp hồ sơ. Muốn sửa thì sửa phiếu `.json` rồi chạy lại, vì `A.docx` dựng lại mỗi lần.

**Dừng sớm**: điền `ngay_tiep_nhan`, `tra_cuu` và nhóm thẩm quyền trước rồi chạy. Trái thẩm quyền hoặc trùng
ngăn chặn thì script kết luận luôn, không cần điền các mục sau. Chưa kết luận thì điền tiếp.

## Điền thế nào cho đúng

| `ket_qua` | Khi nào |
|---|---|
| `dat` | Có bằng chứng, ghi ở `nguon`: "PDF tr. 5", "CSDL đất đai, cán bộ tra 24/12/2026" |
| `khong_dat` | Có bằng chứng ngược lại; lệch số liệu thì ghi cả hai chỗ |
| `can_xem` | Thiếu trang, mờ, chưa ai tra, luật chưa rõ |
| `khong_ap_dung` | Chỉ cho nhóm điều kiện, hồ sơ; nói vì sao |

- **Không thấy trong bản scan không có nghĩa là không có.** Kê biên, tranh chấp, thế chấp, nợ nghĩa vụ
  tài chính, vi phạm chỉ có trong cơ sở dữ liệu và công văn đến. Chưa có cán bộ hoặc CSDL xác nhận thì
  để `can_xem`. "Đạt" phải ghi nguồn kèm ngày tra ("CSDL, cán bộ tra 24/12/2026"); quá 3 ngày script bắt tra lại. Không tự ghi thay lời cán bộ.
- **Thế chấp tra ở CSDL, không kết luận từ trang 4.** Từ 15/01/2026 đăng ký thế chấp cập nhật vào CSDL, trang 4 sạch không chứng minh gì.
- **Danh sách ngăn chặn không thay cho CSDL.** Không trùng chỉ nghĩa là không có trong danh sách đó.
- Danh sách chưa có hoặc quá 24 giờ: lấy bản mới theo mục "Danh sách ngăn chặn" của skill
  `soan-van-ban`. Trùng thì báo nguyên dòng và dừng; chỉ ghi `da_kiem_ngan_chan` khi chính người dùng
  nói đã kiểm, không phải hồ sơ bị ngăn chặn, kèm mã `[NC-…]` của từng dòng đã xem.
- Script báo `NGHI trùng`: mở lại bản scan đối chiếu số trước, đọc sai thì sửa `tra_cuu`; đọc đúng thì cán bộ xem dòng đó và gỡ bằng mã.
- **Phiếu "Đạt" chỉ đúng lúc tra.** Có danh sách mới, hoặc trước khi trình ký, thì rà lại mọi hồ sơ bằng `ra_soat_ngan_chan.js`
  (mục "Vòng ngoài" của skill `soan-van-ban`).
- Không có danh sách nào: cán bộ tự kiểm rồi thì ghi `da_kiem_ngan_chan`: `"Cán bộ <họ tên> đã tự kiểm dd/mm/yyyy"`, script cho đi tiếp và in
  lưu ý lên phiếu. Lời này phải do chính cán bộ nói, quá 3 ngày thì kiểm lại; có danh sách rồi thì script tra danh sách.
- Script báo một trang không thấy cột họ tên: nhờ cán bộ tự dò tên ở trang đó. Cán bộ dò xong mới ghi lời
  cán bộ vào `da_kiem_ngan_chan`, kèm tên trang trong ngoặc kép.
- **Bẫy thẩm quyền hay gặp**: mất GCN, đính chính, cấp đổi phải xem GCN **do ai cấp** và đã đăng ký
  biến động qua VPĐK chưa. Nhiều trường hợp là việc của UBND xã.

## Giao dịch bảo đảm

Gọi `--bo-mau "đăng ký thế chấp"`, `"thay đổi thế chấp"` hoặc `"xóa thế chấp"`. Theo NĐ 99/2022 (sửa đổi bởi NĐ 18/2026), khác hồ sơ biến động:

- **Làm trong ngày**, nên phải tra CSDL và công văn đến ngay trong ngày; tra hôm trước là script bắt tra lại.
- **Chỉ từ chối theo căn cứ ở Điều 15**, bằng văn bản, nêu căn cứ và cách hoàn thiện. Đừng lấy lý do trả hồ sơ biến động sang dùng. Plugin chưa có mẫu
  văn bản từ chối: nói rõ và để cán bộ soạn.
- **Không xét thẩm quyền theo ngân hàng.** `tra_cuu.nguoi` ghi bên thế chấp (đủ vợ chồng, thành viên hộ); tên ngân hàng ghi ở `ly_do`.
- **Không đòi bản gốc GCN** khi tra được CSDL, trừ khi xóa hoặc rút bớt thế chấp đã ghi trên GCN trước 15/01/2026.
- Nộp cùng lúc xóa thế chấp và chuyển nhượng: hai phiếu, xóa thế chấp trước.
- Đủ điều kiện thì cán bộ đăng ký vào CSDL, không chuyển sang `soan-van-ban`.

## Căn cứ pháp luật

- Chỉ dẫn điều luật có trong `can_cu` của phiếu, hoặc điều vừa mở đọc toàn văn. **Không dẫn số điều,
  diện tích, số ngày từ trí nhớ.**
- Cần đọc nguyên văn hoặc gặp tình huống ngoài phiếu: dùng thư mục `Kho luật` nếu máy có
  (`dieu\<mã>\dieu-N.txt`), hoặc skill `noi-vu-tu-phap:tra-cuu-luat` nếu có cài, rồi tới trang chính
  thức (vbpl.vn, Công báo, vanban.hanoi.gov.vn). Trang tư nhân chỉ để dò. Không tìm được thì `can_xem`.
- Tra trên mạng chỉ gõ vấn đề pháp lý. Không đưa họ tên, số căn cước, số GCN, địa chỉ thửa đất.
- Script báo căn cứ quá 30 ngày chưa kiểm hoặc đã hết hiệu lực: tra văn bản thay thế và nói rõ với cán
  bộ. QĐ 33 và QĐ 105 của Hà Nội áp dụng đến hết 28/02/2027; Luật Đất đai mới từ 01/7/2027.
- Hồ sơ tiếp nhận trước 25/7/2026 theo quy định cũ (QĐ 105 Điều 2): script không kết luận, báo cán bộ quyết. Cán bộ cho
  soạn thì ghi `da_kiem_phap_ly`: lời cán bộ kèm ngày, vào `ho_so.json`.

## Kết luận và bước sau

Script soạn đọc lại phiếu này: chưa "ĐỦ ĐIỀU KIỆN" thì không ra văn bản. Cán bộ xem xong điểm nào thì ghi vào phiếu
(kết quả, nguồn, ngày), không có đường vòng nào khác.

| Script in | Làm gì |
|---|---|
| ĐỦ ĐIỀU KIỆN | Có dòng `! làm song song` (quá hạn 30 ngày chưa thấy biên bản) thì báo kèm. Hỏi người dùng soạn luôn không; sang `soan-van-ban`, hoặc `soan-mat-gcn` nếu mất GCN |
| CÒN … ĐIỂM CÁN BỘ PHẢI XEM | Liệt kê câu hỏi ngắn, chờ trả lời, cập nhật phiếu, chạy lại |
| CHƯA ĐỦ ĐIỀU KIỆN | Nêu HẾT các điểm thiếu trong một lần để dân bổ sung một lượt, kèm điều luật. **Cán bộ quyết** trả lại hay bổ sung, và chọn dạng của `soan-tra-lai` |
| CÓ CĂN CỨ TỪ CHỐI ĐĂNG KÝ | Chỉ có ở hồ sơ thế chấp. Nêu căn cứ Điều 15, chỗ phải sửa; cán bộ quyết trong ngày |
| BỊ NGĂN CHẶN | Dừng. Báo nguyên dòng trùng hoặc văn bản ngăn chặn |
| KHÔNG THUỘC THẨM QUYỀN | Dừng. Nói thuộc cơ quan nào, theo mục nào; cán bộ quyết cách chuyển |

Báo lại ngắn: kết luận trước, rồi các điểm không đạt hoặc cần xem (lý do, nguồn, điều luật), rồi thời hạn giải quyết script in, rồi file
phiếu và bản in. Điểm đạt chỉ cần nói số lượng. Phiếu có dữ liệu cá nhân: để trong thư mục của phòng, không gửi đi đâu.

Nhiều hồ sơ: mỗi hồ sơ một lệnh, một phiếu; gom câu hỏi của cả lô rồi hỏi một lần.
