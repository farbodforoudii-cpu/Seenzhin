const STORES = ['products', 'photos', 'invoices', 'customers', 'orders', 'expenses', 'requests'];
const isObject = value => value != null && typeof value === 'object' && !Array.isArray(value);

export async function prepareBackup(data) {
  if (!isObject(data) || data.app !== 'seenzhin' || (data.v !== undefined && data.v !== 1) ||
      !Array.isArray(data.products) || (data.settings !== undefined && !isObject(data.settings))) {
    throw new Error('invalid backup');
  }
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
      if (typeof row.data !== 'string' || !/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(row.data)) throw new Error('invalid backup image');
      const response = await fetch(row.data);
      if (!response.ok) throw new Error('invalid backup image');
      return { id: row.id, blob: await response.blob() };
    })) : rows;
  }
  return { records, settings: data.settings };
}
