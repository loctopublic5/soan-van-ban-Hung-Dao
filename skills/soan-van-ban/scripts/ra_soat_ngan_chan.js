#!/usr/bin/env node
/**
 * ra_soat_ngan_chan.js — Lớp ngăn chặn VÒNG NGOÀI, chạy độc lập với phiếu pháp lý và bước soạn.
 *
 * Phiếu và bước soạn chỉ tra tại lúc chạy. Lệnh ngăn chặn đến sau đó thì văn bản đã nằm chờ ký.
 *
 *   node ra_soat_ngan_chan.js --goc "<thư mục tổng của phòng>"
 *       tra lại MỌI hồ sơ đã có phiếu hoặc đã soạn với danh sách mới nhất; mã thoát 3 nếu có hồ sơ phải dừng
 *   node ra_soat_ngan_chan.js --thu "<danh sách.xlsx>"
 *       nhận danh sách mới: giả làm hồ sơ của từng dòng xem máy có bắt được không; chỉ in số dòng, không in tên
 *   node ra_soat_ngan_chan.js --case
 *       chạy bộ tình huống giả định bên dưới (dong_goi.js cũng chạy)
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const L = require('./docx_lib.js');
const { docDanhSach, traHoSo, traDuLieu, chuaGo, timDanhSach } = require('./ngan_chan.js');
const PL = require('./kiem_phap_ly.js');

const docJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const cacFile = (tm) => (fs.existsSync(tm) ? fs.readdirSync(tm).map((x) => path.join(tm, x)) : []);

/** Mọi hồ sơ trong thư mục tổng: { dem, dung: [{ hoSo, viec, trung }], hong: [file] }. */
function raSoat(goc, ds) {
  const cauHinh = require('../assets/cau_hinh_chi_nhanh.json').gia_tri;
  const kq = { dem: 0, dung: [], hong: [] };
  const xet = (file, viec, tra) => {
    let d;
    try { d = docJson(file); } catch { kq.hong.push(file); return; }
    kq.dem += 1;
    const trung = chuaGo(tra(d), d.da_kiem_ngan_chan);
    if (trung.length) kq.dung.push({ hoSo: d.ho_so || d.pdf_nguon || file, viec, trung });
  };
  for (const f of cacFile(path.join(goc, PL.TM_PHIEU)).filter((x) => /\.json$/i.test(x))) xet(f, 'đã có phiếu pháp lý', (d) => PL.traPhieu(d, ds));
  for (const nhom of ['kết quả chuyển', 'kết quả trả lại']) {
    for (const tm of cacFile(path.join(goc, nhom, '_lam_viec'))) {
      const f = path.join(tm, 'ho_so.json');
      if (fs.existsSync(f)) xet(f, fs.existsSync(path.join(tm, 'da_soan.txt')) ? 'ĐÃ RA VĂN BẢN' : 'đang soạn', (d) => traDuLieu(ds, d, cauHinh));
    }
  }
  return kq;
}

/** Dòng trong danh sách mà hồ sơ mang đúng dữ liệu của nó lại không bị bắt. */
const dongLot = (ds) => ds.filter((d) => [
  ...d.seri.map((x) => traHoSo([d], `GCN ${x}`)), ...d.giay_to.map((x) => traHoSo([d], `CCCD ${x}`)),
  ...[...d.ten, ...d.ten_ngan].map((x) => { const t = x.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()); return traHoSo([d], t, [t]); }),
  ...(d.seri.length ? [] : d.thua.map((x) => traHoSo([d], '', [], [x]))),
].some((r) => !r.length));

/** File .xlsx tối thiểu để thử: mỗi hàng một mảng chữ. */
function ghiXlsx(file, hang) {
  const o = (v, r, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${L.themDauXML(v)}</t></is></c>`;
  const phan = {
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="NC" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${hang.map((h, r) => `<row r="${r + 1}">${h.map((v, c) => (v ? o(v, r, c) : '')).join('')}</row>`).join('')}</sheetData></worksheet>`,
  };
  L.ghiZip(file, Object.entries(phan).map(([ten, s]) => {
    const b = Buffer.from(s, 'utf8');
    return { ten, cach: 8, thoiGian: 0, ngay: 33, crc: L.tinhCRC(b), coGoc: b.length, duLieuNen: zlib.deflateRawSync(b) };
  }));
}

const HANG = [
  ['Họ và tên', 'Số giấy chứng nhận', 'Địa chỉ', 'Ghi chú'],
  ['Hộ ông Trịnh Khắc Hoà - SN 1960', 'ZZ 123456', 'xã Thử', 'Thi hành án'],
  ['Lương Thị Khác', '', 'xã Thử', 'CCCD 987654321098'],
  ['TRINH VAN THU', '', 'xã Thử', 'Tòa án thụ lý'],
  ['', '', 'xã Thử', 'Dừng giao dịch thửa đất số 19, 20, tờ bản đồ số 5'],
  ['UBND xã Thử', '', '', 'Khu đất đang thanh tra'],
];
// [tình huống, tra_cuu, kết quả ở mục ngăn chặn, sửa thêm { hang, gio, da_kiem }]. Mặc định: người và GCN không liên quan.
const SACH = { gcn: ['YY 654321'], nguoi: ['Đoàn Văn Lạ, 987000000001', 'Kiều Thị Lạ, 987000000002'], thua: ['7/8'] };
const CASE = [
  ['sạch', {}, 'dat'],
  ['trùng số GCN, chủ đã đổi', { gcn: ['ZZ 0123456'] }, 'khong_dat'],
  ['một trong nhiều GCN bị chặn', { gcn: ['YY 654321', 'ZZ-123456'] }, 'khong_dat'],
  ['bên nhận trùng căn cước, tên khác', { nguoi: ['Đoàn Văn Lạ', 'Lương Thị Khang, 987654321098'] }, 'khong_dat'],
  ['trùng tên, gõ dấu kiểu khác', { nguoi: ['ông Trịnh Khắc Hòa', 'Kiều Thị Lạ'] }, 'khong_dat'],
  ['tên dài hơn, người khác', { nguoi: ['Lương Thị Khác Hoa', 'Kiều Thị Lạ'] }, 'dat'],
  ['GCN đọc sai một chữ số', { gcn: ['ZZ 123466'] }, 'can_xem'],
  ['GCN đảo hai chữ số', { gcn: ['ZZ 123546'] }, 'can_xem'],
  ['GCN đọc sai chữ cái', { gcn: ['ZT 123456'] }, 'can_xem'],
  ['GCN lệch hai chữ số', { gcn: ['ZZ 123999'] }, 'dat'],
  ['căn cước đọc sai một chữ số', { nguoi: ['Đoàn Văn Lạ', 'Kiều Thị Lạ, 987654321090'] }, 'can_xem'],
  ['danh sách gõ tên không dấu', { nguoi: ['Trịnh Văn Thử', 'Kiều Thị Lạ'] }, 'can_xem'],
  ['dòng chỉ ghi thửa đất', { thua: ['20/5'] }, 'can_xem'],
  ['cùng số thửa, khác tờ', { thua: ['19/6'] }, 'dat'],
  ['phiếu chưa ghi thửa', { thua: [] }, 'can_xem'],
  ['cán bộ nói đã kiểm, không kèm mã', { gcn: ['ZZ 123456'] }, 'khong_dat', { da_kiem: () => 'Cán bộ đã kiểm' }],
  ['cán bộ gỡ đúng mã', { gcn: ['ZZ 123456'] }, 'dat', { da_kiem: (ma) => `Cán bộ đã kiểm ${ma}` }],
  ['cán bộ gỡ dòng nghi', { gcn: ['ZZ 123466'] }, 'dat', { da_kiem: (ma) => `Cán bộ đã kiểm ${ma}` }],
  ['danh sách quá 24 giờ', {}, 'can_xem', { gio: 25 }],
  ['danh sách rỗng', {}, 'can_xem', { hang: HANG.slice(0, 1) }],
  ['danh sách mất dòng tiêu đề', {}, 'can_xem', { hang: HANG.slice(1) }],
  ['danh sách mới bị cụt', {}, 'can_xem', { hang: HANG.slice(0, 2), banTruoc: true }],
];

/** Chạy bộ tình huống qua đúng đường đọc file và soát phiếu thật: [{ ten, mong, duoc }]. */
function chayCase() {
  const tm = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-'));
  try {
    const ra = CASE.map(([ten, tra, mong, them = {}], i) => {
      const thuMuc = path.join(tm, String(i));
      fs.mkdirSync(thuMuc);
      if (them.banTruoc) {
        ghiXlsx(path.join(thuMuc, 'cu.xlsx'), HANG);
        fs.utimesSync(path.join(thuMuc, 'cu.xlsx'), new Date(0), new Date(0));
      }
      const file = path.join(thuMuc, 'ds.xlsx');
      ghiXlsx(file, them.hang || HANG);
      const ds = docDanhSach(file);
      const phieu = { ...PL.taoKhung('x.pdf', 'giao-dich-trang-4'), tra_cuu: { ...SACH, ...tra } };
      if (them.da_kiem) phieu.da_kiem_ngan_chan = them.da_kiem(PL.traPhieu(phieu, ds).map((d) => d.ma).join(' '));
      return { ten, mong, duoc: PL.traNganChan(phieu, { file, ds, luc: Date.now() - (them.gio || 0) * 36e5 }, new Date()).ket_qua };
    });
    // Lệnh đến sau khi đã soạn: hôm qua sạch, hôm nay danh sách thêm dòng.
    const goc = path.join(tm, 'goc');
    const lv = path.join(goc, 'kết quả chuyển/_lam_viec/A');
    fs.mkdirSync(lv, { recursive: true });
    fs.mkdirSync(path.join(goc, PL.TM_PHIEU));
    fs.writeFileSync(path.join(lv, 'ho_so.json'), JSON.stringify({ pdf_nguon: 'A.pdf', du_kien: { gcn_cu: { so: 'ZZ 123456' }, thua_cu: { so: '7', to: '8' } } }));
    fs.writeFileSync(path.join(lv, 'da_soan.txt'), '');
    fs.writeFileSync(path.join(goc, PL.TM_PHIEU, 'B.json'), JSON.stringify({ ho_so: 'B.pdf', tra_cuu: SACH }));
    const dem = (ds) => { const r = raSoat(goc, ds); return `${r.dem}/${r.dung.length}`; };
    const moi = docDanhSach(path.join(tm, '0/ds.xlsx'));
    ra.push({ ten: 'rà soát: danh sách hôm qua', mong: '2/0', duoc: dem(moi.slice(1)) }, { ten: 'rà soát: lệnh đến sau khi đã soạn', mong: '2/1', duoc: dem(moi) });
    ra.push({ ten: 'nhận danh sách: dòng nào cũng bắt được, đếm dòng phải tự dò', mong: '0/1', duoc: `${dongLot(moi).length}/${moi.bo_qua.length}` });
    return ra;
  } finally { fs.rmSync(tm, { recursive: true, force: true }); }
}

module.exports = { chayCase };

if (require.main === module) {
  const [co, gt] = process.argv.slice(2);
  const dung = (s) => { console.error(s); process.exit(2); };
  if (co === '--case') {
    const r = chayCase();
    for (const x of r) console.log(`${x.duoc === x.mong ? '✓' : '✗'} ${x.ten}: ${x.duoc}${x.duoc === x.mong ? '' : ` (phải là ${x.mong})`}`);
    process.exitCode = r.every((x) => x.duoc === x.mong) ? 0 : 1;
  } else if (co === '--thu' && gt) {
    if (!fs.existsSync(gt)) dung(`Không thấy ${gt}`);
    const ds = docDanhSach(gt);
    if (!ds.length) dung('Không đọc được dòng nào: danh sách này CHƯA dùng được.');
    const lot = dongLot(ds);
    const ke = (a) => a.slice(0, 30).map((x) => `"${x.trang}" dòng ${x.dong}`).join(', ');
    console.log(`Đọc ${ds.length} dòng: ${ds.filter((d) => d.seri.length).length} có số GCN, ${ds.filter((d) => d.giay_to.length).length} có số giấy tờ, ${ds.filter((d) => d.ten.length || d.ten_ngan.length).length} có họ tên, ${ds.filter((d) => d.thua.length).length} có thửa đất.`);
    for (const x of ds.canh_bao) console.log(`! ${x.chu}`);
    if (ds.bo_qua.length) console.log(`! ${ds.bo_qua.length} dòng không có gì để so, cán bộ phải tự dò: ${ke(ds.bo_qua)}`);
    console.log(lot.length ? `✗ ${lot.length} dòng máy KHÔNG bắt được: ${ke(lot)}` : '✓ Dòng nào đọc được cũng bắt được.');
    process.exitCode = lot.length || ds.canh_bao.length ? 3 : 0;
  } else if (co === '--goc' && gt) {
    if (!fs.existsSync(gt)) dung(`Không thấy ${gt}`);
    const f = timDanhSach(gt);
    const ds = f ? docDanhSach(f) : [];
    if (!ds.length) dung('! CHƯA RÀ SOÁT: không có danh sách .xlsx đọc được trong thư mục "ngăn chặn".');
    const r = raSoat(gt, ds);
    const gio = Math.floor((Date.now() - fs.statSync(f).mtimeMs) / 36e5);
    console.log(`Rà ${r.dem} phiếu và hồ sơ đã soạn với ${path.basename(f)} (${ds.length} dòng, cập nhật ${fs.statSync(f).mtime.toLocaleString('vi-VN')}).`);
    if (gio >= 24) console.log(`! DANH SÁCH CŨ ${gio} giờ: lấy bản mới rồi rà lại.`);
    for (const x of ds.canh_bao) console.log(`! ${x.chu}`);
    if (ds.bo_qua.length) console.log(`! ${ds.bo_qua.length} dòng không có gì để so, cán bộ tự dò (xem: --thu "${f}").`);
    for (const x of r.hong) console.log(`! Không đọc được, CHƯA rà: ${x}`);
    for (const h of r.dung) {
      console.log(`\nDỪNG: ${h.hoSo} — ${h.viec}`);
      for (const d of h.trung.slice(0, 15)) console.log(`  [${d.ma}] ${d.nghi ? 'NGHI trùng' : 'trùng'} ${d.khop} — "${d.trang}" dòng ${d.dong}: ${d.mo_ta.slice(0, 220)}`);
    }
    console.log(r.dung.length ? `\n${r.dung.length} chỗ phải dừng: không trình ký, không trả kết quả tới khi cán bộ xem.` : '\nKhông hồ sơ nào trùng.');
    process.exitCode = r.dung.length || r.hong.length ? 3 : 0;
  } else dung('Dùng: --goc "<thư mục tổng>" | --thu "<danh sách.xlsx>" | --case');
}
