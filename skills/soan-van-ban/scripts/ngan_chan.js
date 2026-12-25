#!/usr/bin/env node
/**
 * ngan_chan.js — Tra hồ sơ trong danh sách ngăn chặn giao dịch trước khi soạn.
 *
 * Danh sách là file Excel chị Nhi gửi qua mail ("DS ngăn chặn giao dịch"), tác vụ định kỳ tải
 * về "<thư mục hồ sơ>\ngăn chặn\". Lấy file .xlsx mới nhất trong đó. Mọi trang tính có dòng
 * tiêu đề "Họ và tên" đều được đọc; trang có cột "Số giấy chứng nhận" thì đọc cả số seri.
 *
 * Trùng là DỪNG, không phán: trùng số seri GCN là gần như chắc chắn; trùng họ tên thì có thể
 * chỉ là người trùng tên. Cả hai đều dừng và in đúng dòng trong danh sách để cán bộ xem.
 *
 * Dùng thử:  node ngan_chan.js --ds "<file.xlsx>" --tim "AA 123456 Nguyễn Văn A"
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('./docx_lib.js');

const THU_MUC = 'ngăn chặn';
const COT_TEN = /^(họ và tên|họ tên|tên chủ|chủ sử dụng|người sử dụng)/;
// Nhận cả cách viết rời "BA-123456", "BA 123 456" và seri một chữ cái đời cũ; bỏ số 0 đứng đầu để "BA 0123456" vẫn khớp.
const RE_SERI = /(?<![\p{L}\d])[A-ZĐ]{1,2}[\s.\-–]*(?:\d{6,8}|\d{3}[\s.]\d{3}|\d{2}[\s.]\d{3}[\s.]\d{3})(?!\d)/gu;
const seriTrong = (s) => (String(s || '').normalize('NFC').toUpperCase().match(RE_SERI) || [])
  .map((x) => x.replace(/[^\p{L}\d]/gu, '').replace(/^(\p{L}+)0+/u, '$1'));
// "Hoà"/"Hòa", "Thuý"/"Thúy" là một chữ gõ hai kiểu: đưa dấu về một chỗ.
const datDau = (s) => String(s || '').normalize('NFD').replace(/(o(?=[ae])|u(?=y))([aey])([\u0300\u0301\u0303\u0309\u0323])(?![\p{L}\p{M}])/giu, '$1$3$2')
  .replace(/([aeiou])\p{M}*(?=\1\p{M})|d(?=đ)/giu, '').normalize('NFC'); // lỗi gõ có thật trong danh sách: "Nguyêễn", "Vuương", "Dđinh"
const chuan = (s) => datDau(s).toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
// Cột "Họ và tên" có dòng ghi tên cơ quan ("UBND huyện Quốc Oai") — mọi hồ sơ đều nhắc tới. Công ty thì vẫn so: có thể là một bên.
const CO_QUAN = /^(ubnd|ủy ban|uỷ ban|sở|văn phòng|chi nhánh|cơ quan|tòa|toà|viện|ngân hàng|phòng|hội đồng|cục|bộ|trung tâm|ban)(?= |$)/u;
const soGiayTo = (s) => (String(s || '').match(/(?<!\d)(?:\d{12}|\d{9}|\d{3}(?:[ .]\d{3}){3})(?!\d)/g) || []).map((x) => x.replace(/\D/g, ''));
// Chữ hay đứng ngay sau họ tên mà không phải phần tiếp của tên.
const SAU_TEN = new Set('sinh cccd cmnd cmt căn chứng số ngày địa thường hộ và cùng vợ chồng ông bà gcn'.split(' '));

// Ô ghi nhiều người không xuống dòng ("Trần Văn Ất Phạm Thị Bính"): tách trước một họ phổ
// biến khi cả hai phần đều đủ 3 chữ, để "Mai Duy Dương" không bị cắt thành "Mai Duy".
const HO = new Set('nguyễn trần lê phạm hoàng huỳnh phan vũ võ đặng bùi đỗ ngô dương đinh trương trịnh đoàn vương phùng kiều lương khuất nghiêm'.split(' '));
function tachTen(s) {
  const w = s.split(' ');
  const ra = [];
  let dau = 0;
  for (let i = 3; i <= w.length - 3; i++) if (HO.has(w[i]) && i - dau >= 3) { ra.push(w.slice(dau, i).join(' ')); dau = i; }
  ra.push(w.slice(dau).join(' '));
  return ra.length > 1 ? [s, ...ra] : ra;
}

// Ô tên ghi kèm danh xưng, năm sinh, người thứ hai: "Hộ ông Nguyễn Văn A - SN 1970 và vợ là bà Trần Thị B".
const NGAT_TEN = /[^\p{L}\p{M}\s]+|[\r\n]+|\s+(?:và|cùng|với|vợ|chồng|sinh năm|sinh ngày|sn|cccd|cmnd|cmt|căn cước|địa chỉ|thường trú)(?=\s|$)/iu;
const TIEN_TO = /^(?:(?:hộ|gia đình|ông|bà|anh|chị|cụ|vợ|chồng|là)\s+)+/iu;
function tenTrongO(o) {
  return String(o || '').normalize('NFC').split(NGAT_TEN).map((x) => x.trim()).filter(Boolean).flatMap((x, i) => {
    const y = x.replace(TIEN_TO, '');
    // Từ mẩu thứ hai phải viết hoa từng chữ mới là tên, để "thửa đất số" không chặn mọi hồ sơ.
    if (i && !y.split(/\s+/).every((w) => /^\p{Lu}/u.test(w))) return [];
    return [...tachTen(chuan(y)), ...(x === y ? [] : [chuan(x)])]; // giữ cả bản đầy đủ: "Ông Ích Khiêm" họ Ông
  });
}

const giaiXml = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Số ngày kiểu Excel (46351) → "25/11/2026"; chữ thì giữ nguyên. */
function ngay(v) {
  if (!/^\d{5}$/.test(String(v || ''))) return String(v || '').trim();
  const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

/** File danh sách không phải .xlsx và mới hơn mốc: script không đọc được, dùng bản cũ là tra thiếu. */
const banKhac = (tm, moc = 0) => fs.readdirSync(tm).find((x) => /\.(xls|xlsb|xlsm|csv)$/i.test(x) && !x.startsWith('~$') && fs.statSync(path.join(tm, x)).mtimeMs > moc) || '';

/**
 * Mọi dòng có họ tên, số seri hoặc số giấy tờ của mọi trang tính: { trang, dong, ten[], seri[], mo_ta }.
 * File hỏng thì trả rỗng: nơi gọi coi rỗng là CHƯA tra. Mảng kèm canh_bao[{ chu, trang? }]: phần chưa tra được.
 */
function docDanhSach(file) {
  let m;
  try { m = L.docZip(file); } catch (e) { console.error(`! Không mở được danh sách ngăn chặn ${path.basename(file)}: ${e.message}`); return []; }
  const ss = L.layNoiDung(m, 'xl/sharedStrings.xml') || '';
  const chuoi = (ss.match(/<si\/>|<si>[\s\S]*?<\/si>/g) || [])
    .map((si) => giaiXml((si.match(/<t[^>]*>[^<]*<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  const rels = L.layNoiDung(m, 'xl/_rels/workbook.xml.rels') || '';
  const dich = Object.fromEntries([...rels.matchAll(/<Relationship [^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map((x) => [x[1], x[2]]));
  const ra = [];
  ra.canh_bao = [];
  const moi = banKhac(path.dirname(file), fs.statSync(file).mtimeMs);
  if (moi) ra.canh_bao.push({ chu: `có "${moi}" mới hơn nhưng không đọc được: mở bằng Excel, lưu thành .xlsx rồi chạy lại` });
  for (const s of (L.layNoiDung(m, 'xl/workbook.xml') || '').match(/<sheet [^>]*>/g) || []) {
    const trang = giaiXml((s.match(/name="([^"]*)"/) || [])[1] || '');
    const dich1 = dich[(s.match(/r:id="([^"]+)"/) || [])[1]] || '';
    const xml = L.layNoiDung(m, `xl/${dich1.replace(/^\/?xl\//, '')}`) || '';
    let cot = null;
    let coDong = 0;
    for (const h of xml.match(/<row[\s\S]*?<\/row>/g) || []) {
      const dong = Number((h.match(/<row [^>]*?r="(\d+)"/) || [])[1]);
      const o = {};
      for (const c of h.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const r = (c.match(/r="([A-Z]+)\d+"/) || [])[1];
        const t = (c.match(/ t="([^"]*)"/) || [])[1];
        const v = t === 'inlineStr' ? (c.match(/<t[^>]*>([\s\S]*?)<\/t>/) || [])[1] : (c.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        if (v !== undefined) o[r] = t === 's' ? chuoi[+v] : giaiXml(v);
      }
      if (!cot) {
        const tim = (re) => Object.keys(o).find((k) => re.test(chuan(o[k])));
        if (Object.keys(o).length > 1 && tim(COT_TEN)) {
          cot = { ten: tim(COT_TEN), seri: tim(/giấy chứng nhận|gcn|seri|số phát hành/), ghi: tim(/^ghi chú$/),
            nhan: tim(/^ngày tháng nhận$/), cq: tim(/^cơ quan gửi$/), dc: tim(/^địa chỉ$/) };
          continue;
        }
      }
      const c1 = cot || {}; // trang chưa thấy tiêu đề: vẫn dò số GCN, số giấy tờ
      const moiTen = tenTrongO(o[c1.ten]).filter((x) => !CO_QUAN.test(x));
      const ten = moiTen.filter((x) => x.split(' ').length >= 3);
      // shortcut: tên 2 chữ ("Lê Hà") chỉ so với danh sách người của phiếu pháp lý; dò trong văn bản thì khớp nhầm "Đỗ Lê Hà".
      const ten_ngan = moiTen.filter((x) => x.split(' ').length === 2);
      // Dò mọi ô: số GCN hay nằm ở cột Ghi chú, có ô rơi số 0 đầu ("AM 12345"). Ô số của Excel làm rơi số 0 đầu căn cước (còn 10–11 chữ số).
      const cacO = Object.values(o).map((x) => String(x).trim());
      const seri = [...new Set(cacO.flatMap((x) => seriTrong(x.replace(/^([A-ZĐ]{1,2})\s?(\d{5})$/u, '$1 0$2'))))];
      const giayTo = cacO.flatMap((x) => (/^\d{10,11}$/.test(x) ? [x.padStart(12, '0')] : soGiayTo(x)));
      if (!moiTen.some((x) => x.includes(' ')) && !seri.length && !giayTo.length) continue;
      coDong += 1;
      const moTa = (cot ? [o[cot.ten], o[cot.seri], o[cot.dc], cot.nhan && ngay(o[cot.nhan]) && `nhận ${ngay(o[cot.nhan])}`, o[cot.cq], o[cot.ghi]] : cacO)
        .map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
      ra.push({ trang, dong, ten, ten_ngan, seri, giay_to: giayTo, mo_ta: moTa });
    }
    if (!cot && coDong) ra.canh_bao.push({ trang, chu: `trang "${trang}" không thấy cột họ tên, mới tra số GCN và số giấy tờ (${coDong} dòng): cán bộ tự dò họ tên ở trang này` });
  }
  return ra;
}

/**
 * Dòng danh sách trùng hồ sơ: trùng số seri GCN, số CCCD/CMND, hoặc nguyên họ tên (đúng ranh giới từ).
 * nguoi: họ tên từng người (nếu có) để so cả tên 2 chữ. `ma` của mỗi dòng dùng để cán bộ gỡ đúng dòng đó.
 */
function traHoSo(ds, chuHoSo, nguoi = []) {
  const seri = new Set(seriTrong(chuHoSo));
  const giayTo = new Set(soGiayTo(chuHoSo));
  // Giữ chữ hoa song song để biết tên trong hồ sơ có còn nối tiếp không: "Trần Thị Mơ" trong danh
  // sách không phải "Trần Thị Mơ Hoa" trong hồ sơ.
  // Dấu câu và xuống dòng thành vạch "|": tên đứng cuối một ô không bị coi là nối sang ô sau.
  const hoa = ` ${datDau(chuHoSo).replace(/[^\p{L}\s]|\n/gu, ' | ').replace(/\s+/g, ' ').trim()} `;
  const chu = hoa.toLowerCase();
  const tenNguoi = new Set(nguoi.map(chuan));
  const coTen = (x) => {
    for (let i = chu.indexOf(` ${x} `); i >= 0; i = chu.indexOf(` ${x} `, i + 1)) {
      const sau = hoa.slice(i + x.length + 2).split(' ');
      const noi = sau.findIndex((w) => !/^\p{Lu}/u.test(w));
      const dau = sau[0].toLowerCase();
      // Từ 3 chữ hoa trở lên, hoặc một họ, là tên người kế tiếp viết liền; thà dừng thừa còn hơn lọt.
      if (noi === 0 || noi >= 3 || noi < 0 || SAU_TEN.has(dau) || (noi === 2 && HO.has(dau))) return true;
    }
    return false;
  };
  const ra = [];
  for (const d of ds) {
    const s = d.seri.filter((x) => seri.has(x));
    const g = d.giay_to.filter((x) => giayTo.has(x));
    const t = [...d.ten.filter(coTen), ...(d.ten_ngan || []).filter((x) => tenNguoi.has(x))];
    const khop = s.length ? `số GCN ${s.join(', ')}` : g.length ? `số giấy tờ ${g.join(', ')}` : t.length ? `họ tên ${t[0]}` : '';
    if (khop) ra.push({ ...d, khop, ma: `NC-${crypto.createHash('sha1').update([khop, d.trang, d.mo_ta].join('|')).digest('hex').slice(0, 6)}` });
  }
  return ra.sort((a, b) => b.khop.startsWith('số') - a.khop.startsWith('số'));
}

/** Dòng trùng chưa được gỡ: lời cán bộ phải kèm mã của từng dòng, để dòng thêm sau này không đi theo lần xác nhận cũ. */
const chuaGo = (trung, daKiem) => trung.filter((d) => !String(daKiem || '').includes(d.ma));

/** File .xlsx mới nhất trong "<gốc>\ngăn chặn\" — null nếu thư mục chưa có. */
function timDanhSach(goc) {
  const tm = path.join(goc, THU_MUC);
  if (!fs.existsSync(tm)) return null;
  const f = fs.readdirSync(tm).filter((x) => /\.xlsx$/i.test(x) && !x.startsWith('~$'))
    .map((x) => path.join(tm, x)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const khac = f[0] ? '' : banKhac(tm);
  if (khac) console.error(`! Danh sách "${khac}" không phải .xlsx: mở bằng Excel, lưu thành .xlsx rồi chạy lại.`);
  return f[0] || null;
}

module.exports = { docDanhSach, traHoSo, chuaGo, seriTrong, timDanhSach, tachTen, tenTrongO, THU_MUC };

if (require.main === module) {
  const ts = {};
  for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) ts[process.argv[i].slice(2)] = process.argv[++i];
  if (!ts.ds) { console.error('Cần --ds <file.xlsx>.'); process.exit(2); }
  const ds = docDanhSach(ts.ds);
  const trang = {};
  for (const d of ds) trang[d.trang] = (trang[d.trang] || 0) + 1;
  console.log(`Đọc ${ds.length} dòng: ${Object.entries(trang).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  for (const x of ds.canh_bao || []) console.log(`  ! ${x.chu}`);
  if (ts.tim) for (const d of traHoSo(ds, ts.tim)) console.log(`  TRÙNG [${d.ma}] ${d.khop} — "${d.trang}" dòng ${d.dong}: ${d.mo_ta}`);
}
