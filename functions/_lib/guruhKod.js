// Guruhni obyektga ulash uchun qisqa muddatli imzolangan kod (jadvalsiz, HMAC-SHA256).
// Ilovada prorab kod oladi -> botni guruhga qo'shib, guruhda `/ulash <kod>` yozadi.
// Kod: <rol m|u>.<obyekt_id b64url>.<tugash vaqti (s, base36)>.<imzo>. 20 daqiqa amal qiladi.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
const strB64u = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function imzo(env, matn) {
  const key = await crypto.subtle.importKey('raw', enc.encode('guruh-kod:' + env.SUPABASE_SERVICE_ROLE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(matn))).slice(0, 22);
}

export async function kodYarat(env, rol, obyektId, daqiqa = 20) {
  const tugash = Math.floor(Date.now() / 1000) + daqiqa * 60;
  const asos = `${rol}.${strB64u(String(obyektId))}.${tugash.toString(36)}`;
  return `${asos}.${await imzo(env, asos)}`;
}

// Yaroqli bo'lsa { rol, obyektId } qaytaradi, aks holda null.
export async function kodTekshir(env, kod) {
  const p = String(kod || '').trim().split('.');
  if (p.length !== 4 || !['m', 'u'].includes(p[0])) return null;
  const asos = p.slice(0, 3).join('.');
  const kutilgan = await imzo(env, asos);
  let farq = kutilgan.length ^ p[3].length;
  for (let i = 0; i < kutilgan.length; i++) farq |= kutilgan.charCodeAt(i) ^ (p[3].charCodeAt(i) || 0);
  if (farq !== 0) return null;
  if (parseInt(p[2], 36) < Math.floor(Date.now() / 1000)) return null;
  try { return { rol: p[0], obyektId: unb64u(p[1]) }; } catch (e) { return null; }
}
