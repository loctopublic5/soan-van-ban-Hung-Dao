#!/usr/bin/env node
/**
 * kiem_phap_ly.js — Phiếu kiểm tra pháp lý TRƯỚC khi soạn: thẩm quyền, ngăn chặn, điều kiện, hồ sơ.
 *
 *   node kiem_phap_ly.js --vao "<...>\hs chuyển\A.pdf" --bo-mau "tặng cho trang 4" [--goc "<thư mục tổng>"]
 *
 * Lượt 1: sinh khung "<gốc>\kiểm tra pháp lý\A.json". Điền xong chạy LẠI ĐÚNG LỆNH ĐÓ: tự tra danh
 * sách ngăn chặn, soát phiếu, in kết luận. Không ghi đè phiếu, không sửa hồ sơ.
 *
 * Mã thoát: 0 đủ điều kiện soạn · 1 phiếu điền sai/thiếu · 2 gọi sai lệnh · 3 chưa được soạn.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { docDanhSach, traHoSo, timDanhSach } = require('./ngan_chan.js');

const BO = require('../assets/tieu_chi_phap_ly.json');
const TM_PHIEU = 'kiểm tra pháp lý';
const KET_QUA = { dat: 'Đạt', khong_dat: 'KHÔNG ĐẠT', can_xem: 'CẦN XEM', khong_ap_dung: 'Không áp dụng' };
const NHOM = { tham_quyen: 'I. THẨM QUYỀN', ngan_chan: 'II. NGĂN CHẶN', dieu_kien: 'III. ĐIỀU KIỆN', ho_so: 'IV. HỒ SƠ' };

const tieuChiCua = (boMau) => {
  const nhom = BO.thu_tuc[boMau];
  return nhom && BO.tieu_chi.filter((t) => !t.ap_dung || t.ap_dung.some((n) => nhom.includes(n)));
};
const canCuChu = (t) => Object.entries(t.can_cu)
  .map(([ma, d]) => `${BO.van_ban[ma].ten}: ${/^\d/.test(d) ? 'Điều ' : ''}${d}`).join('; ');
const ngayVN = (s) => {
  const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
};

/** Tra danh sách ngăn chặn. Không tra được, tra thiếu hay danh sách cũ đều là "Cần xem", không bao giờ là "Đạt". */
function traNganChan(phieu, danhSach, bayGio) {
  if (!danhSach) return { ket_qua: 'can_xem', ly_do: 'chưa có danh sách trong thư mục "ngăn chặn": lấy danh sách mới rồi chạy lại' };
  const ten = path.basename(danhSach.file);
  const trung = traHoSo(danhSach.ds, phieu.tra_cuu);
  if (trung.length) {
    const dong = trung.map((d) => `trùng ${d.khop}, "${d.trang}" dòng ${d.dong}: ${d.mo_ta}`).join(' | ');
    return String(phieu.da_kiem_ngan_chan || '').trim()
      ? { ket_qua: 'dat', ly_do: `cán bộ đã kiểm: ${phieu.da_kiem_ngan_chan} (${dong})`, nguon: [ten] }
      : { ket_qua: 'khong_dat', ly_do: dong, nguon: [ten] };
  }
  if (!danhSach.ds.length) return { ket_qua: 'can_xem', ly_do: `${ten} không đọc được dòng nào` };
  const gio = Math.floor((bayGio - danhSach.luc) / 36e5);
  if (gio >= 24) return { ket_qua: 'can_xem', ly_do: `không trùng, nhưng danh sách đã cũ ${gio} giờ: lấy danh sách mới rồi chạy lại` };
  // ngan_chan.js chỉ khớp seri hai chữ cái; GCN đời cũ một chữ ("L 123456") phải dò tay, không được báo Đạt.
  const chu = String(phieu.tra_cuu).toUpperCase();
  if (/(?<![\p{L}\d])[A-ZĐ]\s?\d{6}(?!\d)/u.test(chu)) return { ket_qua: 'can_xem', ly_do: 'số GCN một chữ cái, script không tra được: cán bộ tìm tay trong danh sách' };
  if (!/(?<![\p{L}\d])[A-ZĐ]{2}\s?\d{6,8}(?!\d)/u.test(chu)) return { ket_qua: 'can_xem', ly_do: 'ô tra_cuu chưa có số GCN' };
  return { ket_qua: 'dat', ly_do: `không trùng dòng nào trong ${danhSach.ds.length} dòng`, nguon: [ten] };
}

/** Soát phiếu và kết luận: { loi[], canh_bao[], dong[], ket_luan, ma }. bayGio: Date. */
function soat(phieu, danhSach, bayGio) {
  const loi = [];
  const canh_bao = [];
  const homNay = bayGio.toISOString().slice(0, 10);
  const chuan = tieuChiCua(phieu.bo_mau);
  if (!chuan) return { loi: [`bo_mau "${phieu.bo_mau}" không có trong tieu_chi_phap_ly.json`], canh_bao, dong: [], ma: 1 };
  if (!String(phieu.tra_cuu || '').trim()) loi.push('tra_cuu trống: ghi số GCN, họ tên và số giấy tờ của mọi bên');
  const tiepNhan = ngayVN(phieu.ngay_tiep_nhan);
  if (!tiepNhan) loi.push('ngay_tiep_nhan phải là dd/mm/yyyy (phiếu tiếp nhận; không có thì hỏi cán bộ)');

  const dong = chuan.map((t) => {
    const p = t.tu_dong ? traNganChan(phieu, danhSach, bayGio) : (phieu.tieu_chi || []).find((x) => x.ma === t.ma);
    if (!p) { loi.push(`thiếu tiêu chí ${t.ma}`); return null; }
    const nguon = (Array.isArray(p.nguon) ? p.nguon : [p.nguon]).map((x) => String(x || '').trim()).filter(Boolean);
    if (!KET_QUA[p.ket_qua]) { loi.push(`${t.ma}: ket_qua phải là ${Object.keys(KET_QUA).join(' | ')}`); return null; }
    if (!String(p.ly_do || '').trim()) loi.push(`${t.ma}: thiếu ly_do`);
    if (['dat', 'khong_dat'].includes(p.ket_qua) && !nguon.length) loi.push(`${t.ma}: "${KET_QUA[p.ket_qua]}" phải có nguon (trang hồ sơ, CSDL, lời cán bộ); chưa có thì ghi can_xem`);
    if (p.ket_qua === 'dat' && t.can_bo_tra && !nguon.some((x) => /cán bộ|csdl|cơ sở dữ liệu/iu.test(x))) {
      loi.push(`${t.ma}: bản scan không chứng minh được, "Đạt" phải có nguon "Cán bộ …" hoặc "CSDL …"; chưa hỏi thì ghi can_xem`);
    }
    if (p.ket_qua === 'khong_ap_dung' && ['tham_quyen', 'ngan_chan'].includes(t.nhom)) loi.push(`${t.ma}: nhóm thẩm quyền, ngăn chặn không được ghi khong_ap_dung`);
    let kq = p.ket_qua;
    let lyDo = String(p.ly_do || '');
    const het = Object.keys(t.can_cu).filter((m) => BO.van_ban[m].het_hieu_luc && homNay >= BO.van_ban[m].het_hieu_luc);
    if (kq === 'dat' && het.length) {
      kq = 'can_xem';
      lyDo += ` · căn cứ đã hết hiệu lực: ${het.map((m) => BO.van_ban[m].ten).join(', ')}, tra văn bản thay thế`;
    }
    return { ...t, ket_qua: kq, ly_do: lyDo, nguon };
  }).filter(Boolean);

  if ((bayGio - new Date(BO.ngay_kiem)) / 864e5 > 30) canh_bao.push(`bộ tiêu chí kiểm hiệu lực lần cuối ${BO.ngay_kiem}, quá 30 ngày: kiểm lại văn bản trước khi dẫn`);
  const qd105 = BO.van_ban.qd_105_2026_hn;
  if (tiepNhan && tiepNhan < qd105.hieu_luc_tu) canh_bao.push('hồ sơ tiếp nhận trước 25/7/2026: thẩm quyền, trình tự theo quy định cũ (QĐ 105 Điều 2), phiếu này dẫn quy định mới');
  if (loi.length) return { loi, canh_bao, dong, ma: 1 };

  const co = (kq, nhom) => dong.some((d) => d.ket_qua === kq && (!nhom || d.nhom === nhom));
  const [ket_luan, ma] = co('khong_dat', 'tham_quyen') ? ['KHÔNG THUỘC THẨM QUYỀN CHI NHÁNH: không soạn, cán bộ quyết nơi chuyển', 3]
    : co('khong_dat', 'ngan_chan') ? ['BỊ NGĂN CHẶN: dừng hồ sơ, báo cán bộ', 3]
      : co('khong_dat') ? ['CHƯA ĐỦ ĐIỀU KIỆN: cán bộ quyết trả lại hay bổ sung', 3]
        : co('can_xem') ? [`CÒN ${dong.filter((d) => d.ket_qua === 'can_xem').length} ĐIỂM CÁN BỘ PHẢI XEM: chưa soạn`, 3]
          : ['ĐỦ ĐIỀU KIỆN để soạn', 0];
  return { loi, canh_bao, dong, ket_luan, ma };
}

function taoKhung(vao, boMau) {
  return {
    ho_so: path.resolve(vao), bo_mau: boMau, ngay_tiep_nhan: '', tra_cuu: '', da_kiem_ngan_chan: '',
    tieu_chi: tieuChiCua(boMau).filter((t) => !t.tu_dong)
      .map((t) => ({ ma: t.ma, ten: t.ten, cach_kiem: t.cach_kiem, can_cu: canCuChu(t), ket_qua: '', ly_do: '', nguon: [] })),
  };
}

function main() {
  const { chonBoMau, nguonHoSo } = require('./lam_ngay.js');
  const ts = {};
  for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) ts[process.argv[i].slice(2)] = process.argv[++i];
  const dung = (s) => { console.error(s); process.exit(2); };
  if (!ts.vao || !ts['bo-mau']) dung('Cần --vao "<hồ sơ>" và --bo-mau "<tên mẫu>".');
  if (!fs.existsSync(ts.vao)) dung(`Không thấy hồ sơ: ${ts.vao}`);
  const c = chonBoMau(require('../assets/ban_do_ro_mau.json'), ts['bo-mau']);
  if (!c.ten) dung(`Không chọn được mẫu từ "${ts['bo-mau']}"${c.cac ? `; khớp: ${c.cac.join(', ')}` : ''}. Xem tên: node lam_ngay.js --bo-mau ?`);
  if (!tieuChiCua(c.ten)) dung(`"${c.ten}" là mẫu trả lại: kiểm tra theo thủ tục người dân xin làm (vd. "tách thửa tặng cho").`);
  const nguon = nguonHoSo(ts.vao);
  const goc = ts.goc || (nguon && nguon.goc);
  if (!goc) dung('Hồ sơ không nằm trong "hs chuyển" hay "hs trả lại": thêm --goc "<thư mục tổng của phòng>".');

  // Theo đường dẫn trong thư mục nguồn, để hai file A.pdf ở hai thư mục mẫu không chung một phiếu.
  const ten = nguon ? path.relative(nguon.thuMuc, path.resolve(ts.vao)).replace(/[\\/]+/g, ' - ') : path.basename(ts.vao);
  const file = path.join(goc, TM_PHIEU, `${ten.replace(/\.pdf$/i, '')}.json`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(taoKhung(ts.vao, c.ten), null, 2)}\n`);
    console.log(`Đã tạo phiếu: ${file}\nĐiền ngay_tiep_nhan, tra_cuu và từng tiêu chí, rồi chạy lại đúng lệnh này.`);
    return;
  }
  let phieu;
  try { phieu = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { dung(`${file} hỏng JSON: ${e.message}`); }
  if (phieu.bo_mau !== c.ten || path.resolve(phieu.ho_so || '') !== path.resolve(ts.vao)) {
    dung(`${file} là phiếu của "${phieu.ho_so}" theo mẫu ${phieu.bo_mau}. Đổi tên phiếu cũ rồi chạy lại để lập phiếu mới.`);
  }

  const fDS = timDanhSach(goc);
  const r = soat(phieu, fDS && { file: fDS, ds: docDanhSach(fDS), luc: fs.statSync(fDS).mtimeMs }, new Date());
  if (r.loi.length) { console.error(`PHIẾU CHƯA DÙNG ĐƯỢC: ${file}`); for (const l of r.loi) console.error(`  ✗ ${l}`); process.exit(1); }
  console.log(`${path.basename(ts.vao)} · ${c.ten}`);
  for (const [n, tieuDe] of Object.entries(NHOM)) {
    console.log(`\n${tieuDe}`);
    for (const d of r.dong.filter((x) => x.nhom === n)) {
      console.log(`  [${KET_QUA[d.ket_qua]}] ${d.ten}: ${d.ly_do}${d.nguon.length ? ` (nguồn: ${d.nguon.join('; ')})` : ''}`);
      if (d.ket_qua !== 'dat' && d.ket_qua !== 'khong_ap_dung') console.log(`      căn cứ: ${canCuChu(d)}`);
    }
  }
  for (const x of r.canh_bao) console.log(`\n! ${x}`);
  console.log(`\nKẾT LUẬN (máy đề xuất, cán bộ quyết): ${r.ket_luan}\nPhiếu: ${file}`);
  process.exitCode = r.ma;
}

module.exports = { BO, tieuChiCua, taoKhung, soat };
if (require.main === module) main();
