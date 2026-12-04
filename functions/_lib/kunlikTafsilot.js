// Kunlik hisobot uchun batafsil ma'lumot: kun harakatlari (xarajat qaysi narsaga, qaysi usta qancha olgan, to'lovlar,
// prorab xizmat haqi) va obyekt bo'yicha JAMI hisob (ilovadagi "qoldiq" formulasi bilan bir xil):
//   qoldiq = mijoz to'lovlari - (xarajatlar + buyurtma avanslari + usta to'lovlari + kontragent to'lovlari) - prorab xizmat haqi
// qoldiq < 0 bo'lsa -- QARZ. Faqat o'qiydi; hech kimga xabar yubormaydi.
const MUZ_RE = /muzlat|заморож|frozen/i;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const som = (n) => `${Math.round(Number(n) || 0).toLocaleString('ru-RU')} so'm`;

async function sb(env, path) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Supabase ${path.split('?')[0]} -> ${r.status}`);
  return r.json();
}
const safe = (p) => p.catch(() => null);
const inList = (ids) => `in.(${ids.map((i) => encodeURIComponent(String(i))).join(',')})`;

// Obyektlar bo'yicha umumiy hisob
export async function umumiyHisob(env, ids) {
  const f = `obyekt_id=${inList(ids)}`;
  const [t, x, z, u, k, xz, ob] = await Promise.all([
    safe(sb(env, `tolovlar?${f}&select=obyekt_id,summa&limit=50000`)),
    safe(sb(env, `xarajatlar?${f}&select=obyekt_id,jami&limit=50000`)),
    safe(sb(env, `zakazlar?${f}&select=obyekt_id,avans&limit=50000`)),
    safe(sb(env, `usta_tolovlari?${f}&select=obyekt_id,summa&limit=50000`)),
    safe(sb(env, `kontragent_tolovlari?${f}&select=obyekt_id,summa&limit=50000`)),
    safe(sb(env, `xizmat_tolovlar?${f}&select=obyekt_id,summa&limit=50000`)),
    safe(sb(env, `obyektlar?id=${inList(ids)}&select=id,sana,xizmat_turi,xizmat_foiz,xizmat_oylik`)),
  ]);
  const out = new Map();
  const get = (id) => { const k2 = String(id); if (!out.has(k2)) out.set(k2, { tolov: 0, xarajat: 0, zakAvans: 0, usta: 0, kont: 0, xizmat: 0 }); return out.get(k2); };
  const add = (rows, kalit, ustun) => { for (const r of rows || []) get(r.obyekt_id)[kalit] += Number(r[ustun]) || 0; };
  add(t, 'tolov', 'summa'); add(x, 'xarajat', 'jami'); add(z, 'zakAvans', 'avans'); add(u, 'usta', 'summa'); add(k, 'kont', 'summa'); add(xz, 'xizmat', 'summa');
  for (const v of out.values()) {
    v.sarf = v.xarajat + v.zakAvans + v.usta + v.kont;
    v.qoldiq = v.tolov - v.sarf - v.xizmat;
  }
  // Prorab xizmat haqi (nazorat) umumiy summasi -- ilovadagi xizmatHaqqiUmumiy bilan bir xil
  for (const o of ob || []) {
    const v = out.get(String(o.id)); if (!v) continue;
    const oy = Math.max(1, Math.ceil((Date.now() - new Date(o.sana || Date.now()).getTime()) / 86400000 / 30));
    v.xizUmumiy = o.xizmat_turi === 'foiz' ? v.sarf * (Number(o.xizmat_foiz) || 0) / 100 : o.xizmat_turi === 'oylik' ? (Number(o.xizmat_oylik) || 0) * oy : 0;
    v.xizQoldiq = v.xizUmumiy - v.xizmat;
    v.xizTuri = o.xizmat_turi === 'foiz' ? `umumiy xarajatdan ${Number(o.xizmat_foiz) || 0}%` : o.xizmat_turi === 'oylik' ? 'oylik' : '';
  }
  return { hisob: out, to_liq: [t, x, z, u, k, xz].every((a) => a !== null) };
}

// Bitta kunning harakatlari (obyekt bo'yicha)
export async function kunHarakatlari(env, sana, bosh, ids) {
  const f = `obyekt_id=${inList(ids)}`;
  const kun = `or=(sana.eq.${sana},created_at.gte.${bosh})`;
  const [xa, to, ut, kt, za, xz, us, ko] = await Promise.all([
    safe(sb(env, `xarajatlar?${f}&${kun}&select=obyekt_id,kat,subkat,mahsulot,izoh,miqdor,birlik,jami,created_at&limit=2000`)),
    safe(sb(env, `tolovlar?${f}&${kun}&select=obyekt_id,summa,turi,izoh,created_at&limit=500`)),
    safe(sb(env, `usta_tolovlari?${f}&${kun}&select=obyekt_id,usta_id,summa,turi,created_at&limit=500`)),
    safe(sb(env, `kontragent_tolovlari?${f}&sana=eq.${sana}&select=obyekt_id,kontragent_id,summa,turi&limit=500`)),
    safe(sb(env, `zakazlar?${f}&sana=eq.${sana}&select=obyekt_id,nomi,avans,umumiy&limit=500`)),
    safe(sb(env, `xizmat_tolovlar?${f}&sana=eq.${sana}&select=obyekt_id,summa,izoh&limit=500`)),
    safe(sb(env, `ustalar?${f}&select=id,ism,mutaxassislik&limit=2000`)),
    safe(sb(env, `kontragentlar?${f}&select=id,nomi&limit=2000`)),
  ]);
  const ustaNom = new Map((us || []).map((u) => [String(u.id), u]));
  const kontNom = new Map((ko || []).map((k) => [String(k.id), k.nomi]));
  const out = new Map();
  const get = (id) => { const k2 = String(id); if (!out.has(k2)) out.set(k2, { xarajat: [], tolov: [], usta: [], kont: [], zakaz: [], xizmat: [] }); return out.get(k2); };
  for (const r of xa || []) get(r.obyekt_id).xarajat.push(r);
  for (const r of to || []) get(r.obyekt_id).tolov.push(r);
  for (const r of ut || []) get(r.obyekt_id).usta.push({ ...r, ism: (ustaNom.get(String(r.usta_id)) || {}).ism || 'Usta', mut: (ustaNom.get(String(r.usta_id)) || {}).mutaxassislik || '' });
  for (const r of kt || []) get(r.obyekt_id).kont.push({ ...r, nomi: kontNom.get(String(r.kontragent_id)) || 'Kontragent' });
  for (const r of za || []) if (Number(r.avans) > 0) get(r.obyekt_id).zakaz.push(r);
  for (const r of xz || []) get(r.obyekt_id).xizmat.push(r);
  return out;
}

function guruhla(rows, kalitFn, summaFn) {
  const m = new Map();
  for (const r of rows) {
    const k = kalitFn(r);
    const e = m.get(k) || { nom: k, jami: 0, soni: 0 };
    e.jami += Number(summaFn(r)) || 0; e.soni += 1; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.jami - a.jami);
}
export const vaqtMs = (ms) => {
  const d = new Date(ms + 5 * 3600e3);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(d.getUTCDate())}.${p2(d.getUTCMonth() + 1)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
};
const vaqt = (r) => (r.created_at ? vaqtMs(Date.parse(r.created_at)) : '');
// Alohida-alohida: vaqt + nom — summa (yangi yozuvlar oxirida)
function qatorlar(rows, nomFn, summaFn, max = 15) {
  const a = [...rows].sort((x, y) => String(x.created_at || '').localeCompare(String(y.created_at || '')));
  const k = a.slice(0, max).map((r) => `  • ${vaqt(r)} ${esc(nomFn(r))} — ${som(summaFn(r))}`.replace('•  ', '• '));
  if (a.length > max) k.push(`  • yana ${a.length - max} ta — ${som(a.slice(max).reduce((t, r) => t + (Number(summaFn(r)) || 0), 0))}`);
  return k.join('\n');
}
function royxat(items, max = 12) {
  const korsat = items.slice(0, max).map((e) => `  • ${esc(e.nom)}${e.soni > 1 ? ` (${e.soni} ta)` : ''} — ${som(e.jami)}`);
  if (items.length > max) {
    const q = items.slice(max);
    korsat.push(`  • yana ${q.length} ta — ${som(q.reduce((s, e) => s + e.jami, 0))}`);
  }
  return korsat.join('\n');
}

// Obyekt bo'yicha kunlik batafsil matn (mijoz va moliya guruhlari uchun BIR XIL asos).
export function obyektMatni({ nom, holat, harakat, hisob, boshqa = [], davr = 'Bugun', oraliq = '' }) {
  const h = harakat || { xarajat: [], tolov: [], usta: [], kont: [], zakaz: [], xizmat: [] };
  const q = [];
  q.push(`🏗 <b>${esc(nom)}</b>`);
  const tolovJami = h.tolov.reduce((s, r) => s + (Number(r.summa) || 0), 0);
  if (h.tolov.length) q.push(`\n💵 <b>Mijoz to'lovi:</b> ${som(tolovJami)}\n${qatorlar(h.tolov, (r) => String(r.izoh || r.turi || "To'lov").trim(), (r) => r.summa)}`);
  const xarJami = h.xarajat.reduce((s, r) => s + (Number(r.jami) || 0), 0);
  if (h.xarajat.length) {
    q.push(`\n🧱 <b>Xarajatlar:</b> ${som(xarJami)}\n${qatorlar(h.xarajat, (r) => { const m = String(r.mahsulot || r.subkat || r.kat || 'Xarajat').trim(); const iz = String(r.izoh || '').trim(); const nom = iz && iz.toLowerCase() !== m.toLowerCase() ? `${m}: ${iz}` : m; return Number(r.miqdor) > 0 ? `${nom} (${Number(r.miqdor)} ${r.birlik || 'dona'})` : nom; }, (r) => r.jami)}`);
  }
  const ustaJami = h.usta.reduce((s, r) => s + (Number(r.summa) || 0), 0);
  if (h.usta.length) {
    q.push(`\n👷 <b>Ustalarga to'langan:</b> ${som(ustaJami)}\n${qatorlar(h.usta, (r) => `${String(r.mut || 'Usta').trim()}${r.turi ? ` (${r.turi})` : ''}`, (r) => r.summa)}`); // ism ko'rsatilmaydi, faqat yo'nalish
  }
  const kontJami = h.kont.reduce((s, r) => s + (Number(r.summa) || 0), 0);
  if (h.kont.length) q.push(`\n🏢 <b>Kontragentlarga:</b> ${som(kontJami)}\n${royxat(guruhla(h.kont, (r) => r.nomi, (r) => r.summa))}`);
  const zakJami = h.zakaz.reduce((s, r) => s + (Number(r.avans) || 0), 0);
  if (h.zakaz.length) q.push(`\n📦 <b>Buyurtma avanslari:</b> ${som(zakJami)}\n${royxat(guruhla(h.zakaz, (r) => r.nomi || 'Buyurtma', (r) => r.avans))}`);
  const xizJami = h.xizmat.reduce((s, r) => s + (Number(r.summa) || 0), 0);
  if (h.xizmat.length) q.push(`\n🧾 <b>Prorab xizmat haqi (nazorat):</b> ${som(xizJami)}`);
  for (const b of boshqa) q.push(`\n• ${esc(b)}`);

  const kunChiqim = xarJami + ustaJami + kontJami + zakJami + xizJami;
  if (h.tolov.length || kunChiqim) q.push(`\n📅 <b>${davr}${oraliq ? ` (${oraliq})` : ''}:</b> kirim ${som(tolovJami)} · chiqim ${som(kunChiqim)}`);

  if (hisob) {
    const muz = MUZ_RE.test(holat || '');
    q.push(`\n📌 <b>Obyekt bo'yicha jami:</b>\n  Mijoz to'lagan: ${som(hisob.tolov)}\n  Qurilish xarajatlari: ${som(hisob.sarf)}${hisob.xizmat || hisob.xizUmumiy ? `\n  Prorab xizmat haqi${hisob.xizTuri ? ` (${hisob.xizTuri})` : ''}: olingan avans ${som(hisob.xizmat)}${hisob.xizUmumiy ? ` (qoldiq: ${som(Math.max(0, hisob.xizQoldiq))})` : ''}` : ''}}`);
    if (hisob.qoldiq < 0) q.push(`  ⚠️ <b>QARZ: ${som(-hisob.qoldiq)}</b>`);
    else q.push(`  💳 <b>Qoldiq: ${som(hisob.qoldiq)}</b>`);
    if (muz) q.push(`\n⏸ Obyekt muzlatilgan${hisob.qoldiq < 0 ? ` — ishlar davom etishi uchun ${som(-hisob.qoldiq)} qarzni to'lash kerak` : " — to'lov kutilmoqda"}.`);
  }
  let t = q.join('\n');
  if (t.length > 3900) t = t.slice(0, 3850) + '\n… (qisqartirildi, to\'liq ma\'lumot ilovada)';
  return t;
}
