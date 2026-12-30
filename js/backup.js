import { BACKUP_STORES as STORES } from './db.js';
async function imageBlob(data) {
  if(typeof data!=='string'||!/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(data))throw new Error('invalid backup image');
  const response=await fetch(data);
  if(!response.ok)throw new Error('invalid backup image');
  return response.blob();
}
const isObject = value => value != null && typeof value === 'object' && !Array.isArray(value);

export async function prepareBackup(data) {
  if (!isObject(data) || data.app !== 'seenzhin' || (data.v !== undefined && ![1,2].includes(data.v)) ||
      !Array.isArray(data.products) || (data.settings !== undefined && !isObject(data.settings))) {
    throw new Error('invalid backup');
  }
  if(data.v===2 && (!isObject(data.settings)||!STORES.every(s=>Array.isArray(data[s]))||!Object.hasOwn(data,'logo'))) throw new Error('incomplete v2 backup');
  const records = {};
  for (const key of STORES) {
    const rows = data[key] ?? (key === 'photos' ? [] : undefined);
    if (rows === undefined) continue;
    if (!Array.isArray(rows)) throw new Error('invalid backup store');
    const ids = new Set();
    for (const row of rows) {
      if (!isObject(row) || typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw new Error('invalid backup record');
      ids.add(row.id);
    }
    records[key] = key === 'photos' ? await Promise.all(rows.map(async row => {
      return {id:row.id,blob:await imageBlob(row.data)};
    })) : rows;
  }
  return { records, settings: data.settings, logo: data.v===2 ? (data.logo===null ? null : await imageBlob(data.logo)) : undefined };
}
