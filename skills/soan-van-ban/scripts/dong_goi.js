#!/usr/bin/env node
/**
 * dong_goi.js — Đóng gói skill thành một file .zip để tải lên tài khoản Claude.
 *
 * VÌ SAO ĐÂY LÀ ĐƯỜNG PHÁT HÀNH DUY NHẤT: skill tải lên tài khoản Claude mang theo được
 * cả script lẫn mẫu .docx, được đồng bộ xuống mọi thiết bị của người tải lên, và chia sẻ
 * được cho đồng nghiệp hoặc cả tổ chức — người được chia sẻ tự nhận bản mới ở lần dùng
 * kế tiếp. Không ai phải git pull, không ai phải chép thư mục, không ai phải cài gì nếu
 * dùng trong khung chat claude.ai (ở đó có sẵn Node và poppler).
 *
 * Chính vì một lần tải lên là đến tay tất cả mọi người, file .zip phải qua kiểm tra trước
 * khi ra đời. Ngày 11/09/2026, một mẫu hỏng cấu trúc đã được tải lên tài khoản và mọi
 * người dùng đều nhận văn bản Word không mở được. Script này chặn đúng loại lỗi đó.
 *
 * Dùng (trên bản gốc của người bảo trì):
 *   node scripts/dong_goi.js
 *   node scripts/dong_goi.js --ra "D:\phat hanh"
 *
 * KIỂM TRƯỚC KHI ĐÓNG — hỏng một mục là không ra file .zip:
 *   1. cú pháp mọi script
 *   2. mọi file JSON đọc được
 *   3. mọi mẫu sạch: đúng cấu trúc XML, không sót dữ kiện hồ sơ gốc (kiem_tra_mau.js)
 *   4. mọi file mà ban_do_ro_mau.json khai đều có mặt
 *   5. không có số căn cước thật lọt vào gói
 *   6. khuôn câu rút từ bảng thay (assets/khuon_cau.json, sinh lúc đóng gói) không còn họ
 *      tên, địa chỉ nơi ở hay số giấy tờ — soát bằng bộ kiểm độc lập với bộ xoá
 *   7. không file nào (script, tài liệu, cấu hình) nhắc tới họ tên người trong hồ sơ đã ký
 *
 * CHỈ ĐÓNG NHỮNG GÌ CẦN LÚC CHẠY. Bảng thay (bang_thay_*.json) và bản đã ký gốc
 * (assets/nguon_da_ky/) chỉ cần lúc LÀM MẪU, mà lại chứa nguyên họ tên, số căn cước, địa
 * chỉ của người dân trong hồ sơ gốc. Đóng vào gói là phát tán dữ liệu đó tới mọi người
 * được chia sẻ skill. Chúng ở lại trong bản gốc của người bảo trì. Thư mục .git cũng vậy:
 * nó mang theo lịch sử commit và email của người commit.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const L = require('./docx_lib.js');
const { khuonCau, conDuLieuCaNhan, conDuKienCu, hoTenTrongBanDaKy } = require('./sinh_khuon_cau.js');

const GOC = path.resolve(__dirname, '..');
// Skill này nằm trong một plugin (<plugin>/skills/<skill>/) thì đóng cả plugin: mọi skill
// anh em (soan-tra-lai) dùng chung script và mẫu của skill này qua đường dẫn ../soan-van-ban/.
const PLUGIN = path.resolve(GOC, '../..');
const CO_PLUGIN = fs.existsSync(path.join(PLUGIN, '.claude-plugin/plugin.json'));

function docThamSo(argv) {
  const ts = {};
  for (let i = 2; i < argv.length; i++) {
    if (argv[i].startsWith('--')) ts[argv[i].slice(2)] = argv[++i];
  }
  return ts;
}

/** Tên skill lấy từ SKILL.md: thư mục gốc trong .zip phải trùng đúng tên này, lệch là
 *  claude.ai từ chối nhận ("Skill folder name doesn't match the skill name"). */
function tenSkill(thuMuc = GOC) {
  const s = fs.readFileSync(path.join(thuMuc, 'SKILL.md'), 'utf8');
  const m = s.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const ten = m && (m[1].match(/^name:\s*(.+)$/m) || [])[1];
  if (!ten) throw new Error('SKILL.md thiếu dòng "name:" trong phần đầu ---');
  return ten.trim();
}

/** Danh sách file đưa vào gói, dạng đường dẫn tương đối kiểu "scripts/lam_ngay.js". */
function danhSachDongGoi() {
  const LAY = [
    (p) => p === 'SKILL.md',
    (p) => /^scripts\/[^/]+\.js$/.test(p),
    (p) => /^references\/[^/]+\.md$/.test(p),
    (p) => /^assets\/[^/]+\.json$/.test(p),
    (p) => /^assets\/mau\/.+\.docx$/.test(p),
  ];
  const ra = [];
  const duyet = (tuongDoi) => {
    for (const m of fs.readdirSync(path.join(GOC, tuongDoi), { withFileTypes: true })) {
      const p = tuongDoi ? `${tuongDoi}/${m.name}` : m.name;
      if (m.isDirectory()) { if (!['.git', 'dist', 'node_modules'].includes(m.name)) duyet(p); }
      else if (LAY.some((f) => f(p)) && p !== 'assets/khuon_cau.json') ra.push(p);
    }
  };
  duyet('');
  return ra.sort();
}

/** Các skill khác trong cùng plugin: chỉ SKILL.md và tài liệu .md của chúng — script, mẫu
 *  nằm ở skill này. */
function skillAnhEm() {
  if (!CO_PLUGIN) return [];
  return fs.readdirSync(path.join(PLUGIN, 'skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && path.join(PLUGIN, 'skills', d.name) !== GOC)
    .map((d) => {
      const thuMuc = path.join(PLUGIN, 'skills', d.name);
      const file = fs.readdirSync(thuMuc).filter((f) => f.endsWith('.md')).sort();
      return { thuMuc: d.name, ten: tenSkill(thuMuc), file, duong: thuMuc };
    });
}

/* ------------------------------------------------------------------- kiểm ---- */

function kiem(dsFile) {
  const loi = [];

  for (const f of dsFile.filter((x) => x.endsWith('.js'))) {
    try { execFileSync(process.execPath, ['--check', path.join(GOC, f)], { stdio: 'pipe' }); }
    catch (e) { loi.push(`cú pháp ${f}: ${String(e.stderr).split('\n').find((d) => d.trim()) || e.message}`); }
  }

  for (const f of dsFile.filter((x) => x.endsWith('.json'))) {
    try { JSON.parse(fs.readFileSync(path.join(GOC, f), 'utf8')); }
    catch (e) { loi.push(`JSON ${f}: ${e.message}`); }
  }

  try {
    execFileSync(process.execPath, [path.join(__dirname, 'kiem_tra_mau.js'), '--tat-ca'], { stdio: 'pipe' });
  } catch (e) {
    const tong = String(e.stdout || '').split('\n').find((d) => d.startsWith('Tổng:')) || 'có lỗi';
    loi.push(`mẫu chưa sạch — ${tong}. Chạy node scripts/kiem_tra_mau.js --tat-ca để xem.`);
  }

  const banDo = JSON.parse(fs.readFileSync(path.join(GOC, 'assets/ban_do_ro_mau.json'), 'utf8'));
  for (const [ten, bo] of Object.entries(banDo.bo_mau)) {
    for (const vb of bo.van_ban) {
      if (!dsFile.includes(`assets/${vb.mau}`)) loi.push(`bộ mẫu ${ten} khai ${vb.mau} nhưng không có file`);
    }
  }

  // Mọi tên gọi khai trong ban_do phải về đúng bộ mẫu của nó (hoặc là tên cố ý mơ hồ có bộ
  // đó trong danh sách hỏi lại). Một tên gọi trả lại mà khớp sang bộ BC-TB-PC — hay ngược lại
  // — là cả lô ra nhầm loại văn bản.
  const { chonBoMau } = require('./lam_ngay.js');
  for (const [ten, bo] of Object.entries(banDo.bo_mau)) {
    for (const g of bo.ten_goi_khac || []) {
      const c = chonBoMau(banDo, g);
      if (c.ten !== ten && !(c.loi === 'nhieu-ket-qua' && c.cac.includes(ten))) loi.push(`tên gọi "${g}" của ${ten} lại chọn ra ${c.ten || c.loi}`);
    }
  }

  // Hai thư mục nguồn của phòng: đổi tên là kết quả về sai chỗ hoặc mẫu trả lại lọt vào hs chuyển.
  const { nguonHoSo, tenTheoNguon } = require('./lam_ngay.js');
  const nguonThu = (p) => (nguonHoSo(p) || {}).ketQua;
  if (nguonThu('D:/x/HS Chuyển/lô/a.pdf') !== 'kết quả chuyển' || nguonThu('D:/x/hs trả lại') !== 'kết quả trả lại'
    || nguonThu('D:/x/hs chuyển.pdf') || tenTheoNguon('vi phạm', nguonHoSo('D:/hs trả lại')) !== 'trả lại vi phạm'
    || tenTheoNguon('trang 4', nguonHoSo('D:/hs chuyển')) !== 'trang 4') {
    loi.push('nguonHoSo/tenTheoNguon không còn nhận đúng "hs chuyển", "hs trả lại"');
  }

  // Ngăn chặn: bắt sót là hồ sơ bị ngăn chặn vẫn ra văn bản; bắt thừa là "Trịnh Khắc Giản" bị chặn vì "Trịnh Khắc Giả".
  const { traHoSo, tachTen, tenTrongO, chuaGo } = require('./ngan_chan.js');
  const dongNC = (ten, seri = [], giayTo = []) => [{ trang: 't', dong: 1, mo_ta: '', ten, seri, giay_to: giayTo }];
  if (!tachTen('trần văn ất phạm thị bính').includes('phạm thị bính') || tachTen('mai duy dương').length !== 1
    || traHoSo(dongNC(['trịnh khắc giả']), 'ông Trịnh Khắc Giả, thửa 1').length !== 1
    || traHoSo(dongNC(['trịnh khắc giả']), 'ông Trịnh Khắc Giản').length
    || traHoSo(dongNC([], ['ZZ123456']), 'GCN số zz 123456').length !== 1
    || traHoSo(dongNC([], [], ['987654321098']), 'CCCD 987654321098').length !== 1
    || traHoSo(dongNC([], [], ['987654321098']), 'SĐT 9876543210981').length
    || traHoSo(dongNC(['trịnh khắc giả']), 'ông Trịnh Khắc Giả Hoa').length
    || traHoSo(dongNC(['trịnh khắc giả']), 'TRỊNH KHẮC GIẢ\nCăn cước').length !== 1
    || ['Trịnh Khắc Giả Lương Thị Khác', 'Trịnh Khắc Giả Sinh năm 1970', 'Trịnh Khắc Giả CCCD 1'].some((s) => traHoSo(dongNC(['trịnh khắc giả']), s).length !== 1)
    || ['ZZ-123456', 'ZZ.123456', 'ZZ 123 456', 'ZZ 0123456'].some((s) => traHoSo(dongNC([], ['ZZ123456']), s).length !== 1)
    || traHoSo(dongNC([], ['ZZ123456']), 'ZZ 1234567').length || !traHoSo(dongNC([], ['Z123456']), 'ZZ 123456').every((d) => d.nghi)
    || traHoSo(dongNC([], [], ['987654321098']), 'CCCD 987 654 321 098').length !== 1
    || ['Ông Trịnh Khắc Hoà', 'Triịnh Khắc Hoà', 'Trịnh Khăắc Hoà', 'TRỊNH KHẮC HOÀ', 'Trịnh Khắc Hòa - SN 1960', '1. Lương Thị Khác 2. Trịnh Khắc Hoà', 'Lương Thị Khác vợ ông Trịnh Khắc Hoà']
      .some((o) => traHoSo(dongNC(tenTrongO(o)), 'ông Trịnh Khắc Hòa, thửa 1').length !== 1)
    || tenTrongO('Lương Thị Khác - thửa đất số 5').includes('thửa đất số') || tenTrongO('Trịnh Văn Sinh').join() !== 'trịnh văn sinh') {
    loi.push('ngan_chan.js không còn khớp đúng số GCN, số giấy tờ, họ tên');
  }

  for (const x of require('./ra_soat_ngan_chan.js').chayCase()) if (x.duoc !== x.mong) loi.push(`ngăn chặn, tình huống "${x.ten}": ra ${x.duoc}, phải là ${x.mong}`);

  // Lỗi của script con phải in đủ: dòng trùng ngăn chặn và mã gỡ nằm ở dòng 2 trở đi.
  if (require('./docx_lib.js').loiCon({ stderr: 'NGĂN CHẶN: trùng 1 dòng\n  dòng 5 [NC-1]\n' }).length !== 2) loi.push('loiCon() làm mất dòng báo lỗi');

  // Kiểm tra pháp lý: chưa ai xác nhận mà ra "đủ điều kiện" là soạn văn bản cho hồ sơ bị chặn.
  const PL = require('./kiem_phap_ly.js');
  for (const [ten, bo] of Object.entries(banDo.bo_mau)) if (bo.nhom !== 'tra-lai' && !PL.BO.thu_tuc[ten]) loi.push(`tieu_chi_phap_ly.json chưa khai thủ tục ${ten}`);
  for (const n of new Set(Object.values(PL.BO.thu_tuc).flat())) if (!PL.BO.thoi_han[n] && !/^the_chap_/.test(n)) loi.push(`tieu_chi_phap_ly.json chưa có thoi_han cho ${n}`);
  for (const t of PL.BO.tieu_chi) for (const m of Object.keys(t.can_cu)) if (!PL.BO.van_ban[m]) loi.push(`tieu_chi_phap_ly.json: ${t.ma} dẫn văn bản chưa khai ${m}`);
  const nay = new Date('2026-12-24T03:00:00Z');
  const traThu = { gcn: ['ZZ 123456'], nguoi: ['Trịnh Khắc Giả', 'bà Lương Hà, 1'] };
  const phieuThu = (them = {}, sua = {}) => {
    const p = { ...PL.taoKhung('x.pdf', 'giao-dich-trang-4'), ngay_tiep_nhan: '20/12/2026', tra_cuu: traThu, ...them };
    p.tieu_chi = p.tieu_chi.map((t) => ({ ...t, ket_qua: 'dat', ly_do: 'x', nguon: ['Cán bộ tra CSDL 23/12/2026'], ...sua[t.ma] }));
    return p;
  };
  const dsThu = (dong, gio = 1) => ({ file: 'ds.xlsx', ds: dong, luc: nay - gio * 36e5 });
  const sach = dsThu(dongNC(['lương thị khác']));
  const trungDS = dsThu(dongNC([], ['ZZ123456']));
  const maDong = traHoSo(trungDS.ds, 'ZZ 123456')[0].ma;
  const ma = (p, ds, luc = nay) => PL.soat(p, ds, luc).ma;
  // Cửa chặn lúc soạn: có phiếu mà chưa đạt, sai thủ tục, sót người hay sót GCN thì không được ra văn bản.
  const gocThu = fs.mkdtempSync(path.join(require('os').tmpdir(), 'phieu-'));
  const cua = (p, dk = {}, hs = {}, mau = 'giao-dich-trang-4') => {
    fs.mkdirSync(path.join(gocThu, 'kiểm tra pháp lý'), { recursive: true });
    fs.writeFileSync(path.join(gocThu, 'kiểm tra pháp lý/x.json'), JSON.stringify(p));
    return PL.cuaSoan({ pdf_nguon: 'x.pdf', du_kien: dk, ...hs }, mau, null, gocThu, sach, nay).duoc;
  };
  const cu = phieuThu({ ngay_tiep_nhan: '24/07/2026' });
  const phieuTT = phieuThu(); // phiếu đổi thông tin soạn bằng mẫu đính chính
  phieuTT.bo_mau = 'doi-thong-tin';
  phieuTT.tieu_chi = PL.taoKhung('x.pdf', 'doi-thong-tin').tieu_chi.map((t) => ({ ...t, ket_qua: 'dat', ly_do: 'x', nguon: ['Cán bộ tra CSDL 23/12/2026'] }));
  if (!cua(phieuThu(), { nguoi: { a: { ho_ten: 'Trịnh Khắc Giả' } }, gcn_cu: { so: 'ZZ 123456' } })
    || cua(phieuThu({}, { nc_ke_bien: { ket_qua: 'khong_dat' } }), {}, { da_kiem_phap_ly: 'cho soạn' }) || cua(phieuThu({}, { nc_ke_bien: { ket_qua: 'can_xem' } }))
    || cua(phieuThu(), {}, {}, 'hop-thua') || cua(phieuThu(), { nguoi: { a: { ho_ten: 'Lương Thị Mới' } } }) || cua(phieuThu(), { gcn_cu: { so: ['YY 654321'] } })
    || cua(cu) || !cua(cu, {}, { da_kiem_phap_ly: 'cán bộ cho soạn' })
    || !cua(phieuTT, {}, {}, 'dinh-chinh-trang-4') || cua(phieuTT)
    || PL.cuaSoan({ pdf_nguon: 'y.pdf' }, 'hop-thua', null, gocThu, sach, nay) !== null) loi.push('cuaSoan() cho soạn hồ sơ chưa đạt pháp lý, hoặc chặn hồ sơ đã đạt');
  fs.rmSync(gocThu, { recursive: true, force: true });
  // Lọc trang: hai trang giống hệt và trang chỉ có một dấu nhỏ phải còn đủ, chỉ trang trắng bị bỏ.
  const tmLoc = fs.mkdtempSync(path.join(require('os').tmpdir(), 'loc-'));
  const noiDung = ['0 0 0 rg 100 100 300 300 re f', '0 0 0 rg 350 700 40 40 re f', ''];
  const pdfThu = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Count 4/Kids[3 0 R 4 0 R 5 0 R 6 0 R]>>',
    ...[7, 7, 8, 9].map((n) => `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${n} 0 R>>`),
    ...noiDung.map((c) => `<</Length ${c.length}>>stream\n${c}\nendstream`)];
  fs.writeFileSync(path.join(tmLoc, 'x.pdf'), `%PDF-1.4\n${pdfThu.map((o, i) => `${i + 1} 0 obj${o}endobj\n`).join('')}trailer<</Root 1 0 R/Size 10>>\n%%EOF`);
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'loc_trang.js'), '--pdf', path.join(tmLoc, 'x.pdf'), '--ra', tmLoc], { stdio: 'pipe' });
    const giu = JSON.parse(fs.readFileSync(path.join(tmLoc, 'x/loc.json'), 'utf8')).giu.join();
    if (giu !== '1,2,3') loi.push(`loc_trang.js giữ trang ${giu || '(không)'}, phải là 1,2,3`);
  } catch (e) { loi.push(`loc_trang.js không chạy được (cần poppler): ${String(e.stderr || e.message).slice(0, 200)}`); }
  fs.rmSync(tmLoc, { recursive: true, force: true });
  if (ma(phieuThu(), sach) !== 0 || ma(phieuThu(), trungDS) !== 3 || ma(phieuThu({ da_kiem_ngan_chan: 'đã kiểm' }), trungDS) !== 3
    || ma(phieuThu({ da_kiem_ngan_chan: `đã kiểm ${maDong}` }), trungDS) !== 0 || ma(phieuThu({ da_kiem_ngan_chan: `đã kiểm ${maDong}` }), dsThu(trungDS.ds, 25)) !== 3
    || chuaGo(traHoSo([...trungDS.ds, ...dongNC(['trịnh khắc giả'])], 'ZZ 123456, Trịnh Khắc Giả'), maDong).length !== 1
    || ma(phieuThu(), dsThu([{ ...sach.ds[0], ten_ngan: ['lương hà'] }])) !== 3
    || ma(phieuThu(), dsThu(Object.assign([...sach.ds], { canh_bao: [{ trang: 'T2', chu: 'x' }] }))) !== 3
    || ma(phieuThu({ da_kiem_ngan_chan: 'đã dò "T2"' }), dsThu(Object.assign([...sach.ds], { canh_bao: [{ trang: 'T2', chu: 'x' }] }))) !== 0
    || ma(phieuThu(), null) !== 3 || ma(phieuThu(), dsThu(sach.ds, 25)) !== 3 || ma(phieuThu({ tra_cuu: { ...traThu, gcn: ['số vào sổ 12'] } }), sach) !== 3
    || ma(phieuThu({ tra_cuu: { ...traThu, nguoi: ['Trịnh Khắc Giả'] } }), sach) !== 1 || ma(phieuThu({ ngay_tiep_nhan: '45/13/2026' }), sach) !== 1
    || ma(phieuThu({ ngay_tiep_nhan: '25/12/2026' }), sach) !== 1 || ma(phieuThu({ ngay_tiep_nhan: '24/07/2026' }), sach) !== 3
    || ma(phieuThu({}, { nc_ke_bien: { nguon: ['Cán bộ chưa tra 23/12/2026'] } }), sach) !== 1
    || ma(phieuThu({}, { nc_ke_bien: { nguon: ['CSDL, cán bộ tra 20/12/2026'] } }), sach) !== 3
    || ma(phieuThu({}, { nc_the_chap: { nguon: ['PDF tr. 4'] } }), sach) !== 1
    || !/THẨM QUYỀN/.test(PL.soat(phieuThu({}, { tq_doi_tuong: { ket_qua: 'khong_dat' } }), trungDS, nay).ket_luan)
    || ma(phieuThu(), dsThu(sach.ds, -24 * 70), new Date('2027-03-01T03:00:00Z')) !== 3) {
    loi.push('kiem_phap_ly.js không còn chặn đúng hồ sơ trái thẩm quyền, bị ngăn chặn hay chưa ai xác nhận');
  }

  // Chưa có danh sách: cán bộ tự kiểm có tên và ngày thì đi tiếp. Quá hạn 30 ngày chỉ nhắc. Thiếu đồng ý của ngân hàng là giấy tờ bổ sung được.
  const tuKiem = (chu) => phieuThu({ da_kiem_ngan_chan: chu });
  const r30 = PL.soat(phieuThu({}, { hs_30_ngay: { ket_qua: 'can_xem' } }), sach, nay);
  if (ma(tuKiem('Cán bộ Trịnh Khắc Giả đã tự kiểm 23/12/2026'), null) !== 0 || ma(tuKiem('đã tự kiểm 23/12/2026'), null) !== 3
    || ma(tuKiem('Cán bộ Trịnh Khắc Giả đã tự kiểm 20/12/2026'), null) !== 3 || ma(tuKiem('Cán bộ Trịnh Khắc Giả đã tự kiểm 23/12/2026'), trungDS) !== 3
    || r30.ma !== 0 || !r30.canh_bao.length || !/^CHƯA ĐỦ/.test(PL.soat(phieuThu({}, { nc_the_chap: { ket_qua: 'khong_dat' } }), sach, nay).ket_luan)
    || ma(phieuThu({}, { nc_the_chap: { ket_qua: 'khong_ap_dung' } }), sach) !== 1
    || ma(phieuThu({ tra_csdl: 'Cán bộ Giả tra CSDL 23/12/2026' }, { nc_ke_bien: { nguon: [] } }), sach) !== 0) {
    loi.push('kiem_phap_ly.js: tự kiểm ngăn chặn, hạn 30 ngày, thế chấp hoặc tra_csdl không còn đúng');
  }
  // Giao dịch bảo đảm: phiếu riêng, tra trong ngày, một bên là đủ, không theo mốc QĐ 105.
  const phieuTC = (ten, sua = {}, ngay = '24/12/2026') => {
    const p = { ...PL.taoKhung('x.pdf', ten), ngay_tiep_nhan: '24/12/2026', tra_cuu: { gcn: ['ZZ 123456'], nguoi: ['Trịnh Khắc Giả'] }, tra_csdl: `Cán bộ Giả tra CSDL ${ngay}` };
    p.tieu_chi = p.tieu_chi.map((t) => ({ ...t, ket_qua: 'dat', ly_do: 'x', nguon: ['PDF tr. 1'], ...sua[t.ma] }));
    return p;
  };
  for (const ten of ['dang-ky-the-chap', 'thay-doi-the-chap', 'xoa-the-chap']) {
    const maTC = PL.tieuChiCua(ten).map((t) => t.ma);
    if (ma(phieuTC(ten), sach) !== 0 || ma(phieuTC(ten, {}, '23/12/2026'), sach) !== 3 || maTC.some((x) => !/^(bd_|nc_danh_sach$)/.test(x))
      || !/Điều 15/.test(PL.soat(phieuTC(ten, { bd_ho_so: { ket_qua: 'khong_dat' } }), sach, nay).ket_luan)) loi.push(`kiem_phap_ly.js: phiếu ${ten} không còn đúng`);
  }
  const goi = { 'đăng ký thế chấp': 'dang-ky-the-chap', 'thế chấp': 'dang-ky-the-chap', 'xóa thế chấp': 'xoa-the-chap', 'giải chấp': 'xoa-the-chap', 'thay đổi thế chấp': 'thay-doi-the-chap',
    'xử lý tài sản thế chấp': 'thay-doi-theo-van-ban', 'bản án': 'thay-doi-theo-van-ban', 'đổi tên': 'doi-thong-tin', 'xóa ghi nợ': 'xoa-ghi-no',
    'chuyển nhượng': undefined, 'chuyển nhượng đang thế chấp': undefined, 'tách thửa tặng cho': undefined, 'chuyển đổi': undefined, 'xóa nợ': undefined };
  for (const [x, dung] of Object.entries(goi)) if (PL.thuTucRieng(x) !== dung) loi.push(`kiem_phap_ly.js: "${x}" ra thủ tục ${PL.thuTucRieng(x)}, phải là ${dung}`);
  for (const x of Object.keys(banDo.bo_mau)) if ([x, ...(banDo.bo_mau[x].ten_goi_khac || [])].map(PL.thuTucRieng).some((r) => r && !PL.BO.thu_tuc_rieng[r].cho_mau.includes(x))) loi.push(`kiem_phap_ly.js: thu_tuc_rieng giành mất tên của mẫu ${x}`);

  // Dừng sớm: trái thẩm quyền thì không bắt điền tiếp; chưa rõ trái thẩm quyền thì ô trống vẫn là lỗi.
  const trong = (them) => phieuThu({ tra_cuu: { gcn: [], nguoi: [] } }, Object.fromEntries(PL.BO.tieu_chi.map((t) => [t.ma, { ket_qua: '', ly_do: '', nguon: [], ...them[t.ma] }])));
  const rSom = PL.soat(trong({ tq_doi_tuong: { ket_qua: 'khong_dat', ly_do: 'tổ chức & <x>', nguon: ['PDF tr. 1'] } }), sach, nay);
  const mauTu = (s) => PL.mauChung(chonBoMau(banDo, s).cac);
  if (!/THẨM QUYỀN/.test(rSom.ket_luan) || rSom.dong.some((d) => d.ket_qua === 'dat') || ma(trong({}), sach) !== 1
    || L.kiemTraXML(PL.xmlPhieu(phieuThu(), rSom, 'thừa kế', '24/12/2026')) || mauTu('thừa kế') !== 'giao-dich-cap-doi' || chonBoMau(banDo, 'tách thửa thừa kế').ten !== 'tach-thua-phat-sinh-chu'
    || mauTu('chuyển nhượng') !== 'giao-dich-cap-doi' || !/^dinh-chinh/.test(mauTu('đính chính')) || mauTu('tách thửa') || mauTu('đổi tên')) {
    loi.push('kiem_phap_ly.js: dừng sớm, tên thủ tục chung hoặc phiếu in không còn đúng');
  }

  // Phiếu PTK ra kèm bộ tách/hợp thửa: cột đất ở, cây lâu năm tách từ mục đích; loại đất khác thì để cán bộ điền.
  const { ghepCau } = require('./ghep_cau.js');
  const hsPTK = (mucDich) => ({ du_kien: { nguoi: { a: { goi: 'ông', ho_ten: 'Trịnh Khắc Giả' } }, nguoi_de_nghi: ['a'],
    gcn_cu: { so: 'ZZ 123456', co_quan_cap: 'UBND huyện X', ngay_cap: '01/02/2010', chu: ['a'] },
    thua_cu: { so: '1', to: '2', dien_tich: '300', muc_dich: 'Đất ở' }, hop_dong: {}, ban_ve: {},
    thua_moi: [{ so: '10', dien_tich: '100', muc_dich: 'Đất ở', chu: ['a'] }, { so: '11', dien_tich: '200', muc_dich: mucDich, chu: ['a'] }] } });
  const gPTK = (md) => ghepCau(hsPTK(md), 'tach-thua-khong-doi-chu').giaTri;
  const g1 = gPTK([{ loai: 'Đất ở', dien_tich: '50' }, { loai: 'Đất trồng cây lâu năm', dien_tich: '150' }]);
  if (String(g1.bang_dt_o) !== '100.0,50.0' || String(g1.bang_dt_cln) !== '0.0,150.0' || g1.tong_dt_moi !== '300.0'
    || g1.tong_thua_moi !== '02' || gPTK('Đất trồng lúa').bang_dt_o !== undefined) {
    loi.push('ghep_cau.js không còn ghép đúng bảng của phiếu PTK');
  }

  for (const sk of skillAnhEm()) {
    if (sk.ten !== sk.thuMuc) loi.push(`skills/${sk.thuMuc}/SKILL.md mang name "${sk.ten}" — phải trùng tên thư mục`);
  }

  for (const f of dsFile.filter((x) => /\.(md|json|js)$/.test(x))) {
    const m = fs.readFileSync(path.join(GOC, f), 'utf8').match(/\b0\d{11}\b/);
    if (m) loi.push(`${f} chứa một dãy trông như số căn cước (${m[0].slice(0, 4)}********) — gỡ ra trước khi phát hành`);
  }

  // Họ tên người dân trong các bản đã ký không được có mặt ở BẤT KỲ file nào vào gói —
  // mã nguồn và tài liệu cũng vậy, không riêng khuôn câu. Tên thật từng lọt vào chú thích
  // và ví dụ (15/09/2026) mà ba cửa kiểm trên đều không thấy, vì chúng không tìm tên.
  const tenThat = [...hoTenTrongBanDaKy()];
  const canSoatTen = [
    ...dsFile.filter((x) => /\.(md|json|js)$/.test(x)).map((f) => [f, path.join(GOC, f)]),
    ...skillAnhEm().flatMap((sk) => sk.file.map((f) => [`skills/${sk.thuMuc}/${f}`, path.join(sk.duong, f)])),
  ];
  for (const [f, duong] of canSoatTen) {
    const chu = fs.readFileSync(duong, 'utf8').normalize('NFC');
    // Nguyên tên: "Nguyễn Văn A" trong hồ sơ không được bắt nhầm cán bộ "Nguyễn Văn A Bình" — tên
    // còn nối tiếp bằng một chữ viết hoa là tên dài hơn, người khác.
    const chuCai = (c) => /\p{L}/u.test(c || '');
    const coTen = (t) => {
      for (let i = chu.indexOf(t); i >= 0; i = chu.indexOf(t, i + 1)) {
        const sau = chu.slice(i + t.length, i + t.length + 4);
        if (!chuCai(chu[i - 1]) && !chuCai(sau[0]) && !/^\s+\p{Lu}/u.test(sau)) return true;
      }
      return false;
    };
    const gap = tenThat.filter((t) => coTen(t.normalize('NFC')));
    if (gap.length) loi.push(`${f} nhắc tới người trong hồ sơ đã ký: ${gap.slice(0, 3).join(', ')}${gap.length > 3 ? '…' : ''} — thay bằng tên giả (Nguyễn Văn A)`);
  }

  // Khuôn câu rút từ bảng thay (có dữ liệu thật) — soát độc lập xem đã xoá hết họ tên,
  // địa chỉ, số giấy tờ chưa. Sót một cái là không đóng gói: gói đến tay mọi người dùng.
  for (const l of conDuLieuCaNhan(khuonCau())) loi.push(`khuôn câu ${l}`);
  // Số thửa, tên xã… của hồ sơ gốc không chỉ ra được ai nên chỉ cảnh báo, không chặn.
  for (const l of conDuKienCu(khuonCau())) console.log(`  Cảnh báo: khuôn còn dữ kiện hồ sơ gốc — ${l}`);

  // ghiZip không bật cờ UTF-8 cho tên file trong .zip, nên tên phải là ASCII — nếu không
  // thì giải nén trên Linux (máy chủ claude.ai) ra tên méo.
  for (const f of dsFile) if (/[^\x20-\x7e]/.test(f)) loi.push(`tên file có dấu: ${f}`);

  return loi;
}

/* -------------------------------------------------------------- phiên bản ---- */

function phienBan() {
  const hom = new Date();
  const ngay = `${hom.getFullYear()}.${String(hom.getMonth() + 1).padStart(2, '0')}.${String(hom.getDate()).padStart(2, '0')}`;
  let commit = null;
  let chuaCommit = false;
  try {
    commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: GOC, encoding: 'utf8' }).trim();
    chuaCommit = execFileSync('git', ['status', '--porcelain'], { cwd: GOC, encoding: 'utf8' }).trim() !== '';
  } catch { /* không có git — vẫn đóng được, chỉ mất dấu vết */ }
  return {
    phien_ban: `${ngay}${commit ? `-${commit}` : ''}${chuaCommit ? '-chua-commit' : ''}`,
    dong_goi_luc: hom.toISOString(),
    commit,
    co_thay_doi_chua_commit: chuaCommit,
    _ghi_chu: 'Sinh tự động bởi scripts/dong_goi.js. Khi người dùng báo lỗi, hỏi số phiên bản này trước — nó chỉ đúng bản mà họ đang chạy.',
  };
}

/* ---------------------------------------------------------------- đóng zip ---- */

function ngayGioDOS(d) {
  return {
    thoiGian: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    ngay: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

function mucZip(ten, noiDung, luc) {
  const { thoiGian, ngay } = ngayGioDOS(luc);
  return { ten, cach: 8, thoiGian, ngay, crc: L.tinhCRC(noiDung), coGoc: noiDung.length,
    duLieuNen: zlib.deflateRawSync(noiDung, { level: 9 }) };
}

function main() {
  const ts = docThamSo(process.argv);
  const ten = tenSkill();
  const dsFile = danhSachDongGoi();

  console.log(`Skill: ${ten} — ${dsFile.length} file cần đóng gói\n`);
  console.log('Kiểm trước khi đóng…');
  const loi = kiem(dsFile);
  if (loi.length) {
    console.error(`\nKHÔNG ĐÓNG GÓI — ${loi.length} lỗi. Bản này mà tải lên là đến tay mọi người dùng:\n`);
    for (const l of loi) console.error(`  ✗ ${l}`);
    process.exit(1);
  }
  console.log('  ✓ cú pháp script · JSON · mẫu sạch · đủ file khai báo · không có số căn cước · khuôn câu đã xoá dữ liệu cá nhân · không file nào nhắc tên người trong hồ sơ\n');

  const pb = phienBan();
  const luc = new Date();
  // Nội dung một skill: file trên đĩa + hai file sinh lúc đóng (khuôn câu, phiên bản).
  const noiDungSkill = (dau) => [
    ...dsFile.map((f) => mucZip(`${dau}/${f}`, fs.readFileSync(path.join(GOC, f)), luc)),
    mucZip(`${dau}/assets/khuon_cau.json`, Buffer.from(JSON.stringify(khuonCau(), null, 2), 'utf8'), luc),
    mucZip(`${dau}/assets/phien_ban.json`, Buffer.from(JSON.stringify(pb, null, 2), 'utf8'), luc),
  ];

  const thuMucRa = path.resolve(ts.ra || path.join(CO_PLUGIN ? PLUGIN : GOC, 'dist'));
  fs.mkdirSync(thuMucRa, { recursive: true });

  /** Ghi rồi đọc ngược: đếm đủ mục và SKILL.md nằm đúng chỗ — claude.ai tìm nó ở
   *  <tên skill>/SKILL.md, lệch một tầng thư mục là tải lên bị từ chối. */
  const ghi = (fileRa, cacMuc, phaiCo) => {
    fs.mkdirSync(path.dirname(fileRa), { recursive: true });
    L.ghiZip(fileRa, cacMuc, {});
    const docLai = L.docZip(fileRa);
    if (docLai.length !== cacMuc.length || phaiCo.some((p) => !docLai.some((m) => m.ten === p))) {
      console.error(`File ${fileRa} ghi ra không đọc lại được đúng — đừng tải lên.`);
      process.exit(1);
    }
    console.log(`Đã đóng gói: ${fileRa}  (${(fs.statSync(fileRa).size / 1024).toFixed(0)} KB, ${docLai.length} file)`);
  };

  if (CO_PLUGIN) {
    // Plugin: .claude-plugin/plugin.json ở gốc, mỗi skill một thư mục skills/<tên>/.
    const tenPlugin = JSON.parse(fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json'), 'utf8')).name;
    const anhEm = skillAnhEm();
    const cacMuc = [
      mucZip('.claude-plugin/plugin.json', fs.readFileSync(path.join(PLUGIN, '.claude-plugin/plugin.json')), luc),
      ...noiDungSkill(`skills/${ten}`),
      ...anhEm.flatMap((sk) => sk.file.map((f) => mucZip(`skills/${sk.ten}/${f}`, fs.readFileSync(path.join(sk.duong, f)), luc))),
    ];
    ghi(path.join(thuMucRa, `${tenPlugin}.zip`), cacMuc,
      ['.claude-plugin/plugin.json', `skills/${ten}/SKILL.md`, ...anhEm.map((sk) => `skills/${sk.ten}/SKILL.md`)]);
    console.log(`  plugin "${tenPlugin}": ${[ten, ...anhEm.map((sk) => sk.ten)].join(' + ')}`);
  }
  // Skill lẻ: dự phòng khi tài khoản chưa tải được plugin — riêng skill này vẫn soạn đủ cả
  // BC-TB-PC lẫn trả lại (gọi "trả lại …"), chỉ thiếu lối gọi /soan-tra-lai.
  ghi(path.join(thuMucRa, CO_PLUGIN ? 'skill-le' : '', `${ten}.zip`), noiDungSkill(ten), [`${ten}/SKILL.md`]);

  console.log(`Phiên bản:   ${pb.phien_ban}`);
  if (pb.co_thay_doi_chua_commit) {
    console.log('\n! Thư mục còn thay đổi chưa commit — bản này không ứng với commit nào, khó truy lại khi có lỗi.');
    console.log('  Nên commit trước rồi đóng gói lại.');
  }
  if (CO_PLUGIN) {
    console.log('\nTải file plugin .zip lên mục Plugins của Claude (Customize → Plugins → tải lên); lần sau tải bản mới đè đúng plugin đó.');
    console.log('Tài khoản chưa có mục tải plugin thì dùng skill-le/*.zip ở mục Skills như trước:');
  } else {
    console.log('\nTải lên bản mới vào ĐÚNG skill đang có (giữ nguyên tên, đừng xoá rồi thêm lại):');
  }
  console.log('  skill của riêng bạn / chia sẻ đích danh → https://claude.ai/customize/skills');
  console.log('  skill cấp cho cả tổ chức               → https://claude.ai/admin-settings/skills');
  console.log(`Rồi mở một cuộc trò chuyện mới, nhờ Claude chạy thong_ke_mau.js: phải thấy phiên bản ${pb.phien_ban}.`);
  console.log('Đồng nghiệp tự nhận bản mới ở lần dùng kế tiếp — không ai phải tải gì về.');
}

if (require.main === module) main();
