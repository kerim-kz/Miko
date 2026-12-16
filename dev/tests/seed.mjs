// Emulator-ға мұғалім кодын жазу (ережелерді айналып өтетін owner токенімен)
const r = await fetch('http://127.0.0.1:8080/v1/projects/demo-tarih/databases/(default)/documents/secrets/teacher', {
  method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: { code: { stringValue: 'MEKTEP-2026' } } }),
});
if (!r.ok) { console.error(await r.text()); process.exit(1); }
console.log('seed ok');
