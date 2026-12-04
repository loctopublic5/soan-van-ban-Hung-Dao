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
const L = require('./docx_lib.js');

const THU_MUC = 'ngăn chặn';
const RE_SERI = /(?<![\p{L}\d])[A-ZĐ]{2}\s?\d{6,8}(?!\d)/gu;
const seriTrong = (s) => (String(s || '').toUpperCase().match(RE_SERI) || []).map((x) => x.replace(/\s+/g, ''));
const chuan = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
// Cột "Họ và tên" có dòng ghi tên cơ quan ("UBND huyện Quốc Oai") — mọi hồ sơ đều nhắc tới.
const CO_QUAN = /^(ubnd|ủy ban|uỷ ban|sở|văn phòng|chi nhánh|công ty|cơ quan|tòa|toà|viện|ngân hàng|phòng|hội đồng|cục|bộ|trung tâm|ban)\b/u;
const soGiayTo = (s) => String(s || '').match(/(?<!\d)(\d{12}|\d{9})(?!\d)/g) || [];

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

const giaiXml = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Số ngày kiểu Excel (46351) → "25/11/2026"; chữ thì giữ nguyên. */
function ngay(v) {
  if (!/^\d{5}$/.test(String(v || ''))) return String(v || '').trim();
  const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

/** Mọi dòng có họ tên hoặc số seri của mọi trang tính: { trang, dong, ten[], seri[], mo_ta }. */
function docDanhSach(file) {
  const m = L.docZip(file);
  const ss = L.layNoiDung(m, 'xl/sharedStrings.xml') || '';
  const chuoi = (ss.match(/<si>[\s\S]*?<\/si>/g) || [])
    .map((si) => giaiXml((si.match(/<t[^>]*>[^<]*<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, '')).join('')));
  const rels = L.layNoiDung(m, 'xl/_rels/workbook.xml.rels') || '';
  const dich = Object.fromEntries([...rels.matchAll(/<Relationship [^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map((x) => [x[1], x[2]]));
  const ra = [];
  for (const s of (L.layNoiDung(m, 'xl/workbook.xml') || '').match(/<sheet [^>]*>/g) || []) {
    const trang = giaiXml((s.match(/name="([^"]*)"/) || [])[1] || '');
    const dich1 = dich[(s.match(/r:id="([^"]+)"/) || [])[1]] || '';
    const xml = L.layNoiDung(m, `xl/${dich1.replace(/^\/?xl\//, '')}`) || '';
    let cot = null;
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
        if (tim(/^họ và tên$/)) {
          cot = { ten: tim(/^họ và tên$/), seri: tim(/^số giấy chứng nhận$/), ghi: tim(/^ghi chú$/),
            nhan: tim(/^ngày tháng nhận$/), cq: tim(/^cơ quan gửi$/), dc: tim(/^địa chỉ$/) };
        }
        continue;
      }
      // shortcut: tên 2 chữ ("Lê Hà") bỏ qua vì khớp cả "Lê Hà Phương"; chỉ bắt được qua số GCN/CCCD.
      const ten = String(o[cot.ten] || '').split(/[\r\n,;]+|\s+và\s+/).map(chuan).flatMap(tachTen)
        .filter((x) => x.split(' ').length >= 3 && !CO_QUAN.test(x));
      const seri = seriTrong(o[cot.seri]);
      const giayTo = soGiayTo(Object.values(o).join(' '));
      if (!ten.length && !seri.length && !giayTo.length) continue;
      const moTa = [o[cot.ten], o[cot.seri], o[cot.dc], cot.nhan && ngay(o[cot.nhan]) && `nhận ${ngay(o[cot.nhan])}`, o[cot.cq], o[cot.ghi]]
        .map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
      ra.push({ trang, dong, ten, seri, giay_to: giayTo, mo_ta: moTa });
    }
  }
  return ra;
}

/** Dòng danh sách trùng hồ sơ: trùng số seri GCN, số CCCD/CMND, hoặc nguyên họ tên (đúng ranh giới từ). */
function traHoSo(ds, chuHoSo) {
  const seri = new Set(seriTrong(chuHoSo));
  const giayTo = new Set(soGiayTo(chuHoSo));
  // Giữ chữ hoa song song để biết tên trong hồ sơ có còn nối tiếp không: "Trần Thị Mơ" trong danh
  // sách không phải "Trần Thị Mơ Hoa" trong hồ sơ.
  // Dấu câu và xuống dòng thành vạch "|": tên đứng cuối một ô không bị coi là nối sang ô sau.
  const hoa = ` ${String(chuHoSo || '').normalize('NFC').replace(/[^\p{L}\s]|\n/gu, ' | ').replace(/\s+/g, ' ').trim()} `;
  const chu = hoa.toLowerCase();
  const coTen = (x) => {
    for (let i = chu.indexOf(` ${x} `); i >= 0; i = chu.indexOf(` ${x} `, i + 1)) {
      if (!/^\p{Lu}/u.test(hoa.slice(i + x.length + 2))) return true;
    }
    return false;
  };
  const ra = [];
  for (const d of ds) {
    const s = d.seri.filter((x) => seri.has(x));
    const g = d.giay_to.filter((x) => giayTo.has(x));
    const t = d.ten.filter(coTen);
    const khop = s.length ? `số GCN ${s.join(', ')}` : g.length ? `số giấy tờ ${g.join(', ')}` : t.length ? `họ tên ${t[0]}` : '';
    if (khop) ra.push({ ...d, khop });
  }
  return ra.sort((a, b) => b.khop.startsWith('số') - a.khop.startsWith('số'));
}

/** File .xlsx mới nhất trong "<gốc>\ngăn chặn\" — null nếu thư mục chưa có. */
function timDanhSach(goc) {
  const tm = path.join(goc, THU_MUC);
  if (!fs.existsSync(tm)) return null;
  const f = fs.readdirSync(tm).filter((x) => /\.xlsx$/i.test(x) && !x.startsWith('~$'))
    .map((x) => path.join(tm, x)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return f[0] || null;
}

module.exports = { docDanhSach, traHoSo, timDanhSach, tachTen, THU_MUC };

if (require.main === module) {
  const ts = {};
  for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) ts[process.argv[i].slice(2)] = process.argv[++i];
  if (!ts.ds) { console.error('Cần --ds <file.xlsx>.'); process.exit(2); }
  const ds = docDanhSach(ts.ds);
  const trang = {};
  for (const d of ds) trang[d.trang] = (trang[d.trang] || 0) + 1;
  console.log(`Đọc ${ds.length} dòng: ${Object.entries(trang).map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  if (ts.tim) for (const d of traHoSo(ds, ts.tim)) console.log(`  TRÙNG ${d.khop} — "${d.trang}" dòng ${d.dong}: ${d.mo_ta}`);
}
