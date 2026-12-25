#!/usr/bin/env node
/**
 * kiem_phap_ly.js — Phiếu kiểm tra pháp lý TRƯỚC khi soạn: thẩm quyền, ngăn chặn, điều kiện, hồ sơ.
 *
 *   node kiem_phap_ly.js --vao "<...>\hs chuyển\A.pdf" --bo-mau "tặng cho trang 4" [--goc "<thư mục tổng>"]
 *
 * Lượt 1: sinh khung "<gốc>\kiểm tra pháp lý\A.json". Điền xong chạy LẠI ĐÚNG LỆNH ĐÓ: tự tra danh
 * sách ngăn chặn, soát phiếu, in kết luận, xuất "A.docx" cạnh phiếu để in. Không ghi đè phiếu .json,
 * không sửa hồ sơ; riêng A.docx dựng lại mỗi lần chạy.
 *
 * Mã thoát: 0 đủ điều kiện soạn · 1 phiếu điền sai/thiếu · 2 gọi sai lệnh · 3 chưa được soạn.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { docDanhSach, traHoSo, chuaGo, seriTrong, thuaTrong, timDanhSach } = require('./ngan_chan.js');

const L = require('./docx_lib.js');
const { boDau } = require('./lam_ngay.js');
const BO = require('../assets/tieu_chi_phap_ly.json');
const TM_PHIEU = 'kiểm tra pháp lý';
const HAN_TRA = 3; // ngày: tra thứ Sáu, soạn thứ Hai vẫn dùng được; lâu hơn thì có thể đã có công văn ngăn chặn mới
const laBaoDam = (boMau) => (BO.thu_tuc[boMau] || []).includes('bao_dam');
const CHUA_TRA = /(chưa|không)\s+(ai\s+|có\s+|được\s+)*(tra|hỏi|kiểm|xác|xem)/iu;
const KET_QUA = { dat: 'Đạt', khong_dat: 'KHÔNG ĐẠT', can_xem: 'CẦN XEM', khong_ap_dung: 'Không áp dụng' };
const TEN_KQ = { ...KET_QUA, chua_kiem: 'Chưa kiểm' }; // chua_kiem chỉ do script đặt khi dừng sớm
const NHOM = { tham_quyen: 'I. THẨM QUYỀN', ngan_chan: 'II. NGĂN CHẶN', dieu_kien: 'III. ĐIỀU KIỆN', ho_so: 'IV. HỒ SƠ' };

const tieuChiCua = (boMau) => {
  const nhom = BO.thu_tuc[boMau];
  return nhom && BO.tieu_chi.filter((t) => (!t.ap_dung || t.ap_dung.some((n) => nhom.includes(n))) && !(t.tru || []).some((n) => nhom.includes(n)));
};
const canCuChu = (t) => Object.entries(t.can_cu)
  .map(([ma, d]) => `${BO.van_ban[ma].ten}: ${/^\d/.test(d) ? 'Điều ' : ''}${d}`).join('; ');
// Bản in: "Quyết định số 105/2026/QĐ-UBND Hà Nội" → "QĐ 105/2026", để phiếu vừa hai trang.
const rutGon = (s) => s.replace(/ \([^)]*\)/g, '').replace(/Luật Đất đai số 31\/2024\/QH15/g, 'Luật Đất đai 2024')
  .replace(/(Quyết định|Nghị định|Nghị quyết) số (\d+\/\d+)\/\S+?(?= Hà Nội|:)( Hà Nội)?/g, (_, l, so) => `${{ 'Quyết định': 'QĐ', 'Nghị định': 'NĐ', 'Nghị quyết': 'NQ' }[l]} ${so}`);
const ngayVN = (s) => {
  const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  const d = new Date(iso);
  return !Number.isNaN(+d) && d.toISOString().startsWith(iso) ? iso : ''; // 31/02 cũng bị loại
};
const isoMay = (d) => new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const danhSachO = (x) => (Array.isArray(x) ? x.map((s) => String(s || '').trim()).filter(Boolean) : []);
const hoTen = (s) => s.split(/[,;(\d]/)[0].replace(/^\s*(hộ\s+)?(ông|bà)\s+/iu, '').trim();

/** Ngày tra mới nhất (iso) trong các nguồn có cán bộ hoặc CSDL xác nhận; '' nếu không có. */
const ngayTraCuoi = (nguon, homNay) => nguon.filter((x) => /cán bộ|csdl|cơ sở dữ liệu/iu.test(x) && !CHUA_TRA.test(x))
  .flatMap((x) => (x.match(/\d{1,2}\/\d{1,2}\/\d{4}/g) || []).map(ngayVN)).filter((x) => x && x <= homNay).sort().pop() || '';
// Hồ sơ thế chấp giải quyết trong ngày nên phải tra trong ngày.
const hanTra = (boMau) => (laBaoDam(boMau) ? 0 : HAN_TRA);
const conMoi = (ngay, bayGio, boMau) => (new Date(isoMay(bayGio)) - new Date(ngay)) / 864e5 <= hanTra(boMau);

/** tra_cuu.thua ghi "19/5" (thửa/tờ) hoặc "thửa 19 tờ 5". */
const thuaCua = (phieu) => danhSachO((phieu.tra_cuu || {}).thua).flatMap((x) => (/^\d+\s*\/\s*\d+$/.test(x) ? [x.split('/').map(Number).join('/')] : thuaTrong(x)));
const traPhieu = (phieu, ds) => {
  const nguoi = danhSachO((phieu.tra_cuu || {}).nguoi);
  return traHoSo(ds, [...danhSachO((phieu.tra_cuu || {}).gcn), ...nguoi].join('\n'), nguoi.map(hoTen), thuaCua(phieu));
};

/** Tra danh sách ngăn chặn. Không tra được, tra thiếu hay danh sách cũ đều là "Cần xem", không bao giờ là "Đạt". */
function traNganChan(phieu, danhSach, bayGio) {
  if (!danhSach) {
    // Chưa có file danh sách thì cán bộ tự kiểm được, nhưng phải có tên người và ngày còn mới.
    const loi = String(phieu.da_kiem_ngan_chan || '').normalize('NFC').trim();
    const ngay = ngayTraCuoi([loi], isoMay(bayGio));
    if (/[Cc]án bộ\s+\p{Lu}/u.test(loi) && ngay && conMoi(ngay, bayGio, phieu.bo_mau)) return { ket_qua: 'dat', ly_do: 'chưa có danh sách, cán bộ tự kiểm', nguon: [loi], tu_kiem: true };
    return { ket_qua: 'can_xem', ly_do: 'chưa có danh sách trong thư mục "ngăn chặn": lấy danh sách rồi chạy lại, hoặc cán bộ tự kiểm rồi ghi da_kiem_ngan_chan: "Cán bộ <họ tên> đã tự kiểm dd/mm/yyyy"' };
  }
  const ten = path.basename(danhSach.file);
  const gcn = danhSachO((phieu.tra_cuu || {}).gcn);
  const trung = traPhieu(phieu, danhSach.ds);
  const con = chuaGo(trung, phieu.da_kiem_ngan_chan);
  if (con.length) return { ket_qua: con.some((d) => !d.nghi) ? 'khong_dat' : 'can_xem', ly_do: con.map((d) => `[${d.ma}] ${d.nghi ? 'NGHI trùng' : 'trùng'} ${d.khop}, "${d.trang}" dòng ${d.dong}: ${d.mo_ta}`).join(' | '), nguon: [ten] };
  const kq = trung.length ? `cán bộ đã kiểm ${trung.length} dòng trùng: ${phieu.da_kiem_ngan_chan}` : `không trùng dòng nào trong ${danhSach.ds.length} dòng`;
  const boQua = danhSach.ds.bo_qua || [];
  const conDo = boQua.length ? `; ${boQua.length} dòng máy không so được, cán bộ tự dò: dòng ${boQua.slice(0, 20).map((x) => x.dong).join(', ')}` : '';
  if (!danhSach.ds.length) return { ket_qua: 'can_xem', ly_do: `${ten} không đọc được dòng nào` };
  // Trang không có cột họ tên: cán bộ dò xong thì ghi tên trang trong ngoặc kép vào da_kiem_ngan_chan.
  const thieu = (danhSach.ds.canh_bao || []).filter((x) => !x.trang || !String(phieu.da_kiem_ngan_chan || '').includes(`"${x.trang}"`));
  if (thieu.length) return { ket_qua: 'can_xem', ly_do: `${kq}, nhưng ${thieu.map((x) => x.chu + (x.trang ? `, rồi ghi vào da_kiem_ngan_chan kèm "${x.trang}"` : '')).join('; ')}` };
  const gio = Math.floor((bayGio - danhSach.luc) / 36e5);
  if (gio >= 24) return { ket_qua: 'can_xem', ly_do: `${kq}, nhưng danh sách đã cũ ${gio} giờ: lấy danh sách mới rồi chạy lại` };
  const la = gcn.filter((x) => !seriTrong(x).length);
  if (la.length) return { ket_qua: 'can_xem', ly_do: `không nhận ra số GCN "${la.join('", "')}": ghi đúng chữ cái và số in trên bìa, mỗi GCN một dòng` };
  // Có dòng chỉ ghi thửa đất thì phiếu phải có thửa mới so được.
  if (danhSach.ds.some((d) => (d.thua || []).length && !d.seri.length) && !thuaCua(phieu).length) return { ket_qua: 'can_xem', ly_do: 'danh sách có dòng chỉ ghi thửa đất: ghi tra_cuu.thua dạng "thửa/tờ", vd. ["19/5"], rồi chạy lại' };
  return { ket_qua: 'dat', ly_do: kq + conDo, nguon: [ten] };
}

/** Soát phiếu và kết luận: { loi[], canh_bao[], dong[], ket_luan, ma }. bayGio: Date. */
function soat(phieu, danhSach, bayGio) {
  const loi = [];
  const loiTra = [];
  const canh_bao = [];
  const homNay = isoMay(bayGio);
  const viec = ((BO.thu_tuc_rieng[phieu.bo_mau] || {}).cho_mau || ['']).length ? 'soạn' : 'đăng ký'; // thủ tục không có mẫu văn bản thì không nói "soạn"
  const chuan = tieuChiCua(phieu.bo_mau);
  if (!chuan) return { loi: [`bo_mau "${phieu.bo_mau}" không có trong tieu_chi_phap_ly.json`], canh_bao, dong: [], ma: 1 };
  const nhom = BO.thu_tuc[phieu.bo_mau];
  const tc = phieu.tra_cuu || {};
  const nguoi = danhSachO(tc.nguoi);
  const soGCN = new Set(danhSachO(tc.gcn).flatMap((x) => (seriTrong(x).length ? seriTrong(x) : [x]))).size;
  if (!soGCN) loiTra.push('tra_cuu.gcn trống: ghi mọi số GCN trong hồ sơ, vd. ["BA 123456"]');
  const it = nhom.includes('giao_dich') ? 2 : 1;
  if (new Set(nguoi.map((x) => hoTen(x).toLowerCase())).size < it) loiTra.push(`tra_cuu.nguoi phải có ít nhất ${it} người${it > 1 ? ' (bên chuyển và bên nhận)' : ''}, mỗi người một ô: ["Họ tên, số giấy tờ"]`);
  for (const x of nguoi) if (!hoTen(x).includes(' ')) loiTra.push(`tra_cuu.nguoi "${x}": thiếu họ tên đầy đủ`);
  if (nhom.includes('hop_thua') && soGCN === 1 && !/chung (một )?GCN/iu.test(((phieu.tieu_chi || []).find((x) => x.ma === 'dk_hop_thua') || {}).ly_do || '')) {
    loiTra.push('hợp thửa mà mới ghi 1 số GCN: ghi đủ; nếu các thửa nằm chung GCN thì ghi "chung một GCN" ở ly_do của dk_hop_thua');
  }
  const tiepNhan = ngayVN(phieu.ngay_tiep_nhan);
  if (!tiepNhan || tiepNhan > homNay) loi.push('ngay_tiep_nhan phải là ngày có thật dd/mm/yyyy, không ở tương lai (phiếu tiếp nhận; không có thì hỏi cán bộ)');

  // Đã rõ trái thẩm quyền hoặc bị ngăn chặn thì kết luận ngay, tiêu chí còn trống ghi "Chưa kiểm".
  const oCua = (t) => (t.tu_dong ? traNganChan(phieu, danhSach, bayGio) : (phieu.tieu_chi || []).find((x) => x.ma === t.ma));
  const dungSom = chuan.some((t) => ['tham_quyen', 'ngan_chan'].includes(t.nhom) && (oCua(t) || {}).ket_qua === 'khong_dat');
  if (!dungSom) loi.push(...loiTra);

  const dong = chuan.map((t) => {
    const p = oCua(t);
    if (dungSom && (!p || !p.ket_qua || (t.tu_dong && p.ket_qua !== 'khong_dat' && loiTra.length))) return { ...t, ket_qua: 'chua_kiem', ly_do: 'đã dừng sớm', nguon: [] };
    if (!p) { loi.push(`thiếu tiêu chí ${t.ma} (${t.ten}): thêm vào phiếu rồi điền. Cách kiểm: ${t.cach_kiem}`); return null; }
    const nguon = (Array.isArray(p.nguon) ? p.nguon : [p.nguon]).map((x) => String(x || '').trim()).filter(Boolean);
    // Một lần tra CSDL dùng chung cho mọi tiêu chí phải tra; từng tiêu chí vẫn phải tự ghi kết quả.
    if (t.can_bo_tra && p.ket_qua === 'dat' && String(phieu.tra_csdl || '').trim()) nguon.push(String(phieu.tra_csdl).trim());
    if (!KET_QUA[p.ket_qua]) { loi.push(`${t.ma}: ket_qua phải là ${Object.keys(KET_QUA).join(' | ')}`); return null; }
    if (!String(p.ly_do || '').trim()) loi.push(`${t.ma}: thiếu ly_do`);
    if (['dat', 'khong_dat'].includes(p.ket_qua) && !nguon.length) loi.push(`${t.ma}: "${KET_QUA[p.ket_qua]}" phải có nguon (trang hồ sơ, CSDL, lời cán bộ); chưa có thì ghi can_xem`);
    let ngayTra = '';
    if (p.ket_qua === 'dat' && t.can_bo_tra) {
      ngayTra = ngayTraCuoi(nguon, homNay);
      if (!ngayTra) loi.push(`${t.ma}: bản scan không chứng minh được, "Đạt" phải có nguon "Cán bộ … tra dd/mm/yyyy" hoặc "CSDL … tra dd/mm/yyyy"; chưa hỏi thì ghi can_xem`);
    }
    if (p.ket_qua === 'khong_ap_dung' && (t.bat_buoc || ['tham_quyen', 'ngan_chan'].includes(t.nhom))) loi.push(`${t.ma}: thẩm quyền, ngăn chặn, thế chấp không được ghi khong_ap_dung`);
    let kq = p.ket_qua;
    let lyDo = String(p.ly_do || '');
    if (ngayTra && !conMoi(ngayTra, bayGio, phieu.bo_mau)) {
      kq = 'can_xem';
      lyDo += ` · ${laBaoDam(phieu.bo_mau) ? 'thế chấp phải tra trong ngày giải quyết' : `cán bộ tra đã quá ${HAN_TRA} ngày`} (${ngayTra.split('-').reverse().join('/')}): tra lại rồi ghi ngày mới`;
    }
    const het = Object.keys(t.can_cu).filter((m) => BO.van_ban[m].het_hieu_luc && homNay >= BO.van_ban[m].het_hieu_luc);
    if (p.ket_qua === 'dat' && het.length) {
      kq = 'can_xem';
      lyDo += ` · căn cứ đã hết hiệu lực: ${het.map((m) => BO.van_ban[m].ten).join(', ')}, tra văn bản thay thế`;
    }
    if (t.khong_chan && kq === 'khong_dat') kq = 'can_xem';
    if (t.khong_chan && kq === 'can_xem') canh_bao.push(`làm song song, không chặn ${viec} — ${t.ten}: ${lyDo}`);
    if (p.tu_kiem) canh_bao.push(`chưa có danh sách ngăn chặn, dựa vào lời cán bộ: ${nguon[0]}`);
    return { ...t, ket_qua: kq, ly_do: lyDo, nguon };
  }).filter(Boolean);

  if ((bayGio - new Date(BO.ngay_kiem)) / 864e5 > 30) canh_bao.push(`bộ tiêu chí kiểm hiệu lực lần cuối ${BO.ngay_kiem}, quá 30 ngày: kiểm lại văn bản trước khi dẫn`);
  const qd105 = BO.van_ban.qd_105_2026_hn;
  const baoDam = laBaoDam(phieu.bo_mau);
  const quyDinhCu = !baoDam && tiepNhan < qd105.hieu_luc_tu;
  if (loi.length) return { loi, canh_bao, dong, ma: 1 };

  const co = (kq, nhom) => dong.some((d) => d.ket_qua === kq && !d.khong_chan && (!nhom || d.nhom === nhom));
  const [ket_luan, ma] = quyDinhCu && !co('khong_dat', 'ngan_chan') ? ['HỒ SƠ TIẾP NHẬN TRƯỚC 25/7/2026: theo quy định cũ (QĐ 105 Điều 2), phiếu này dẫn quy định mới nên không kết luận được, cán bộ quyết', 3]
    : !quyDinhCu && co('khong_dat', 'tham_quyen') ? ['KHÔNG THUỘC THẨM QUYỀN CHI NHÁNH: không soạn, cán bộ quyết nơi chuyển', 3]
    : co('khong_dat', 'ngan_chan') ? ['BỊ NGĂN CHẶN: dừng hồ sơ, báo cán bộ', 3]
      : co('khong_dat') ? [baoDam ? 'CÓ CĂN CỨ TỪ CHỐI ĐĂNG KÝ: cán bộ quyết; từ chối thì lập văn bản nêu căn cứ theo NĐ 99 Điều 15, trong ngày làm việc' : 'CHƯA ĐỦ ĐIỀU KIỆN: cán bộ quyết trả lại hay bổ sung', 3]
        : co('can_xem') ? [`CÒN ${dong.filter((d) => d.ket_qua === 'can_xem' && !d.khong_chan).length} ĐIỂM CÁN BỘ PHẢI XEM: chưa ${viec}`, 3]
          : [`ĐỦ ĐIỀU KIỆN để ${viec}`, 0];
  return { loi, canh_bao, dong, ket_luan, ma, quy_dinh_cu: quyDinhCu };
}

function taoKhung(vao, boMau) {
  return {
    ho_so: path.resolve(vao), bo_mau: boMau, ngay_tiep_nhan: '', tra_cuu: { gcn: [], nguoi: [], thua: [] }, tra_csdl: '', da_kiem_ngan_chan: '',
    tieu_chi: tieuChiCua(boMau).filter((t) => !t.tu_dong)
      .map((t) => ({ ma: t.ma, ten: t.ten, cach_kiem: t.cach_kiem, can_cu: canCuChu(t), ket_qua: '', ly_do: '', nguon: [] })),
  };
}

/** document.xml của phiếu in: cùng nội dung màn hình, thêm chỗ ký. Người chỉ in họ tên, không in số giấy tờ. */
function xmlPhieu(phieu, r, thuTuc, ngayKiem) {
  const CH = require('../assets/cau_hinh_chi_nhanh.json').gia_tri;
  const chu = (s, { b, i, sz = 26 } = {}) => `<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${L.themDauXML(String(s))}</w:t></w:r>`;
  const doan = (ruot, jc = 'left', them = '') => `<w:p><w:pPr>${them}<w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/><w:ind w:left="0" w:firstLine="0"/><w:jc w:val="${jc}"/></w:pPr>${ruot}</w:p>`;
  const o = (rong, ruot, them = '') => `<w:tc><w:tcPr><w:tcW w:w="${rong}" w:type="dxa"/>${them}</w:tcPr>${ruot}</w:tc>`;
  const bang = (cot, hang, vien) => `<w:tbl><w:tblPr><w:tblW w:w="${cot.reduce((a, x) => a + x)}" w:type="dxa"/>${vien ? `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((v) => `<w:${v} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${cot.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>${hang.join('')}</w:tbl>`;
  const COT = [2400, 1200, 3554, 2200];
  const nho = { sz: 22 };
  const hang = ['Tiêu chí', 'Kết quả', 'Nhận xét, nguồn', 'Căn cứ'];
  const daKiem = r.dong.filter((d) => d.ket_qua !== 'chua_kiem');
  const than = Object.entries(NHOM).filter(([n]) => daKiem.some((d) => d.nhom === n)).flatMap(([n, tieuDe]) => [
    `<w:tr><w:trPr><w:cantSplit/></w:trPr>${o(9354, doan(chu(tieuDe, { ...nho, b: true }), 'left', '<w:keepNext/>'), '<w:gridSpan w:val="4"/>')}</w:tr>`,
    ...daKiem.filter((d) => d.nhom === n).map((d) => {
      const dam = ['khong_dat', 'can_xem'].includes(d.ket_qua);
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${o(COT[0], doan(chu(d.ten, nho)))}${o(COT[1], doan(chu(TEN_KQ[d.ket_qua], { ...nho, b: dam }), 'center'))}${
        o(COT[2], doan(chu(d.ly_do, nho)) + (d.nguon.length ? doan(chu(`Nguồn: ${d.nguon.join('; ')}`, { ...nho, i: true })) : ''))}${o(COT[3], doan(chu(rutGon(canCuChu(d)), { sz: 20 })))}</w:tr>`;
    }),
  ]);
  const dongTin = (nhan, s) => doan(chu(`${nhan}: `, { b: true }) + chu(s));
  const tc = phieu.tra_cuu || {};
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${[
    doan(chu(CH.tieu_de_chi_nhanh, { b: true })),
    doan(chu('PHIẾU KIỂM TRA PHÁP LÝ HỒ SƠ', { b: true, sz: 30 }), 'center'),
    doan(chu(`Phiếu nội bộ trước khi soạn văn bản, kiểm ngày ${ngayKiem}. Máy đề xuất, cán bộ quyết.`, { i: true, sz: 24 }), 'center'),
    dongTin('Hồ sơ', path.basename(phieu.ho_so || '')), dongTin('Thủ tục', thuTuc), dongTin('Ngày tiếp nhận', phieu.ngay_tiep_nhan),
    dongTin('Số GCN', danhSachO(tc.gcn).join('; ') || 'chưa ghi'), dongTin('Người liên quan', danhSachO(tc.nguoi).map(hoTen).join('; ') || 'chưa ghi'),
    doan(chu('Đề xuất: ', { b: true }) + chu(r.ket_luan, { b: true })),
    bang(COT, [`<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${hang.map((h, i) => o(COT[i], doan(chu(h, { ...nho, b: true }), 'center'))).join('')}</w:tr>`, ...than], true),
    ...(daKiem.length < r.dong.length ? [doan(chu(`Dừng sớm, còn ${r.dong.length - daKiem.length} tiêu chí chưa kiểm.`, { i: true }))] : []),
    ...(r.quy_dinh_cu ? [] : [doan(chu(`Thời hạn giải quyết${ghiChuHan(phieu.bo_mau)}:`, { b: true })), ...thoiHan(phieu.bo_mau).map((x) => doan(chu(`- ${x}`)))]),
    ...r.canh_bao.map((x) => doan(chu(`Lưu ý: ${x}`, { i: true }))),
    doan(chu('Ý kiến của cán bộ thụ lý: ', { b: true }) + chu('.'.repeat(75)), 'left', '<w:keepNext/>'),
    doan(chu('.'.repeat(120)), 'left', '<w:keepNext/>'),
    bang([4677, 4677], [`<w:tr><w:trPr><w:cantSplit/></w:trPr>${o(4677, doan(chu('CÁN BỘ THỤ LÝ', { b: true }), 'center') + doan('', 'center').repeat(3) + doan(chu(CH.can_bo_thu_ly, { b: true }), 'center'))}${o(4677, doan(chu('LÃNH ĐẠO CHI NHÁNH', { b: true }), 'center'))}</w:tr>`]),
    '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>', // Word bắt có đoạn cuối; để cỡ thường là thừa một trang trắng
  ].join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:left="1418" w:right="1134" w:gutter="0" w:header="0" w:top="851" w:footer="0" w:bottom="851"/></w:sectPr></w:body></w:document>`;
}

/** Hồ sơ chuyển quyền, đính chính có cấp GCN mới vẫn theo thời hạn của thủ tục chính, không theo mục VI. */
const thoiHan = (boMau) => BO.thu_tuc[boMau].filter((n, _, ds) => n !== 'cap_doi' || ds.length === 1).map((n) => BO.thoi_han[n]).filter(Boolean);
const ghiChuHan = (boMau) => (laBaoDam(boMau) ? '' : ' (QĐ 105, tính từ khi đủ hồ sơ, không tính thời gian làm nghĩa vụ tài chính)');

/** Thủ tục chưa có mẫu văn bản (thế chấp, đổi thông tin, bản án…): khớp cả tên gọi, để "chuyển nhượng đang thế chấp" không rơi vào đây. */
const thuTucRieng = (nhap) => Object.keys(BO.thu_tuc_rieng).find((k) => k === nhap || new RegExp(`^(${BO.thu_tuc_rieng[k].goi})$`).test(boDau(nhap)));

/**
 * Lúc kiểm pháp lý chưa cần biết in trang 4 hay cấp GCN mới: "thừa kế", "chuyển nhượng", "đính chính" lấy bộ
 * tiêu chí đủ hơn trong hai mẫu. Tách, hợp thửa thì vẫn phải nói rõ, vì có đổi chủ hay không là khác tiêu chí.
 */
function mauChung(cac) {
  const ung = (cac || []).filter((x) => !/thua/.test(x) && tieuChiCua(x));
  return ung.length === 2 && ung.find((x) => ung.every((y) => tieuChiCua(y).every((t) => tieuChiCua(x).includes(t))));
}

/** Theo đường dẫn trong thư mục nguồn, để hai file A.pdf ở hai thư mục mẫu không chung một phiếu. */
function filePhieu(vao, nguon, goc) {
  const ten = nguon ? path.relative(nguon.thuMuc, path.resolve(vao)).replace(/[\\/]+/g, ' - ') : path.basename(vao);
  return path.join(goc, TM_PHIEU, `${ten.replace(/\.pdf$/i, '')}.json`);
}

/** Cửa chặn lúc soạn (tao_bo_van_ban.js). null = chưa có phiếu; { duoc, chu[] } = có phiếu, được soạn hay không. */
function cuaSoan(duLieu, boMau, nguon, goc, danhSach, bayGio) {
  const file = filePhieu(duLieu.pdf_nguon, nguon, goc);
  if (!fs.existsSync(file)) return null;
  const khong = (...chu) => ({ duoc: false, chu: [...chu, `Phiếu: ${file}`] });
  let phieu;
  try { phieu = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return khong(`phiếu hỏng JSON: ${e.message}`); }
  const co = tieuChiCua(phieu.bo_mau) || [];
  const choMau = (BO.thu_tuc_rieng[phieu.bo_mau] || {}).cho_mau || [];
  if (!choMau.includes(boMau) && !tieuChiCua(boMau).every((t) => co.includes(t))) return khong(`phiếu kiểm theo thủ tục "${phieu.bo_mau}", đang soạn "${boMau}": đổi tên phiếu cũ, kiểm lại đúng thủ tục`);
  const r = soat(phieu, danhSach, bayGio);
  if (r.loi.length) return khong('phiếu chưa điền xong', ...r.loi.slice(0, 5));
  // Phiếu sót một bên hoặc ghi GCN khác thì kết luận "đủ điều kiện" không phải của hồ sơ đang soạn.
  const dk = duLieu.du_kien || {};
  const gon = (s) => hoTen(String(s || '')).normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
  const daTra = new Set(danhSachO((phieu.tra_cuu || {}).nguoi).map(gon));
  const gcnTra = new Set(danhSachO((phieu.tra_cuu || {}).gcn).flatMap(seriTrong));
  const sot = [
    ...Object.values(dk.nguoi || {}).map((x) => (x || {}).ho_ten).filter((x) => x && !daTra.has(gon(x))),
    ...[(dk.gcn_cu || {}).so, ...[].concat(dk.thua_goc || []).map((g) => (g || {}).gcn_so)].flat().flatMap((x) => seriTrong(String(x || ''))).filter((x) => !gcnTra.has(x)),
  ];
  if (sot.length) return khong(`phiếu chưa kiểm: ${[...new Set(sot)].join(', ')} — thêm vào tra_cuu, tra lại rồi soạn`);
  if (r.ma === 0) return { duoc: true, chu: [r.ket_luan] };
  // Quy định cũ thì script không bao giờ kết luận được, nên cần lời cán bộ. Các kết luận khác: cán bộ sửa ngay trong phiếu.
  if (r.quy_dinh_cu && !r.dong.some((d) => d.ket_qua === 'khong_dat') && String(duLieu.da_kiem_phap_ly || '').trim()) return { duoc: true, chu: [`theo quy định cũ, cán bộ quyết: ${duLieu.da_kiem_phap_ly}`] };
  return khong(r.ket_luan, ...r.dong.filter((d) => ['khong_dat', 'can_xem'].includes(d.ket_qua)).map((d) => `[${KET_QUA[d.ket_qua]}] ${d.ten}: ${d.ly_do}`),
    ...(r.quy_dinh_cu ? ['Cán bộ quyết soạn thì ghi "da_kiem_phap_ly": "<lời cán bộ, ngày>" vào ho_so.json rồi chạy lại.'] : []));
}

function main() {
  const { chonBoMau, nguonHoSo } = require('./lam_ngay.js');
  const ts = {};
  for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) ts[process.argv[i].slice(2)] = process.argv[++i];
  const dung = (s) => { console.error(s); process.exit(2); };
  if (!ts.vao || !ts['bo-mau']) dung('Cần --vao "<hồ sơ>" và --bo-mau "<tên mẫu>".');
  if (!fs.existsSync(ts.vao)) dung(`Không thấy hồ sơ: ${ts.vao}`);
  const rieng = thuTucRieng(ts['bo-mau']);
  const c = rieng ? { ten: rieng } : chonBoMau(require('../assets/ban_do_ro_mau.json'), ts['bo-mau']);
  const chung = !c.ten && mauChung(c.cac);
  if (chung) {
    c.ten = chung;
    if (c.cac.some((x) => /thua/.test(x))) console.log(`Kiểm "${ts['bo-mau']}" nguyên thửa. Hồ sơ có tách thửa thì ghi rõ, vd. "tách thửa ${ts['bo-mau']}".`);
  }
  if (!c.ten) dung(`Không chọn được mẫu từ "${ts['bo-mau']}"${c.cac ? `; khớp: ${c.cac.join(', ')}` : ''}. Xem tên: node lam_ngay.js --bo-mau ?\nThủ tục chỉ có phiếu, không có mẫu văn bản: ${Object.values(BO.thu_tuc_rieng).map((x) => x.ten).join('; ')}.`);
  if (!tieuChiCua(c.ten)) dung(`"${c.ten}" là mẫu trả lại: kiểm tra theo thủ tục người dân xin làm (vd. "tách thửa tặng cho").`);
  const nguon = nguonHoSo(ts.vao);
  const goc = ts.goc || (nguon && nguon.goc);
  if (!goc) dung('Hồ sơ không nằm trong "hs chuyển" hay "hs trả lại": thêm --goc "<thư mục tổng của phòng>".');

  const file = filePhieu(ts.vao, nguon, goc);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(taoKhung(ts.vao, c.ten), null, 2)}\n`);
    console.log(`Đã tạo phiếu: ${file}\nĐiền ngay_tiep_nhan, tra_cuu và từng tiêu chí, rồi chạy lại đúng lệnh này.`);
    return;
  }
  let phieu;
  try { phieu = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { dung(`${file} hỏng JSON: ${e.message}`); }
  // Phiếu lập với bộ tiêu chí rộng hơn ("thừa kế") dùng được khi soạn theo mẫu cụ thể ("thừa kế trang 4").
  const co = tieuChiCua(phieu.bo_mau) || [];
  const hopMau = tieuChiCua(c.ten).every((t) => co.includes(t)) || (chung && c.cac.includes(phieu.bo_mau));
  if (!hopMau || path.resolve(phieu.ho_so || '') !== path.resolve(ts.vao)) {
    dung(`${file} là phiếu của "${phieu.ho_so}" theo mẫu ${phieu.bo_mau}. Đổi tên phiếu cũ rồi chạy lại để lập phiếu mới.`);
  }

  const fDS = timDanhSach(goc);
  const r = soat(phieu, fDS && { file: fDS, ds: docDanhSach(fDS), luc: fs.statSync(fDS).mtimeMs }, new Date());
  if (r.loi.length) { console.error(`PHIẾU CHƯA DÙNG ĐƯỢC: ${file}`); for (const l of r.loi) console.error(`  ✗ ${l}`); process.exit(1); }
  console.log(`${path.basename(ts.vao)} · ${ts['bo-mau']}`);
  for (const [n, tieuDe] of Object.entries(NHOM)) {
    console.log(`\n${tieuDe}`);
    for (const d of r.dong.filter((x) => x.nhom === n)) {
      console.log(`  [${TEN_KQ[d.ket_qua]}] ${d.ten}: ${d.ly_do}${d.nguon.length ? ` (nguồn: ${d.nguon.join('; ')})` : ''}`);
      if (['khong_dat', 'can_xem'].includes(d.ket_qua)) console.log(`      căn cứ: ${canCuChu(d)}`);
    }
  }
  if (!r.quy_dinh_cu) console.log(`\nTHỜI HẠN GIẢI QUYẾT, nhận ${phieu.ngay_tiep_nhan}${ghiChuHan(phieu.bo_mau)}\n  ${thoiHan(phieu.bo_mau).join('\n  ')}`);
  for (const x of r.canh_bao) console.log(`\n! ${x}`);
  console.log(`\nKẾT LUẬN (máy đề xuất, cán bộ quyết): ${r.ket_luan}\nPhiếu: ${file}`);
  const fIn = file.replace(/\.json$/, '.docx');
  const khung = path.join(__dirname, '../assets/mau/giao-dich-trang-4/TB-cap-nhat.docx'); // chỉ mượn vỏ .docx, thay hết nội dung
  try {
    L.ghiZip(fIn, L.docZip(khung), { 'word/document.xml': xmlPhieu(phieu, r, ts['bo-mau'], new Date().toLocaleDateString('vi-VN')) });
    console.log(`Bản in: ${fIn}`);
  } catch (e) {
    if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
    console.error(`! Chưa ghi được bản in (${path.basename(fIn)} đang mở trong Word?): đóng lại rồi chạy lại. Kết luận ở trên vẫn đúng.`);
  }
  process.exitCode = r.ma;
}

module.exports = { TM_PHIEU, traPhieu, traNganChan, BO, tieuChiCua, taoKhung, soat, xmlPhieu, mauChung, thuTucRieng, cuaSoan };
if (require.main === module) main();
