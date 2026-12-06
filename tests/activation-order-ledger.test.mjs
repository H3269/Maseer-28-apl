import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createOrderFingerprints, sealOrderLedger, openOrderLedger, recordOrReuseOrder } from '../scripts/activation-order-ledger.mjs';
const enc=randomBytes(32),mac=randomBytes(32),order={installationId:'a'.repeat(64),amount:'3000000',paidAt:'140509142356',cardLast4:'1234',trackingCode:'TXN_ABC123'};
test('encrypted order ledger round-trips without exposing its contents',()=>{const x={version:1,orders:[{orderId:'x',activationCode:'p28a4.secret'}]},s=sealOrderLedger(x,enc);assert.match(s,/^P28OL1\./u);assert.equal(s.includes('secret'),false);assert.deepEqual(openOrderLedger(s,enc),x);});
test('tampering and wrong encryption key are rejected',()=>{const p=sealOrderLedger({version:1,orders:[]},enc).split('.');p[3]=(p[3][0]==='A'?'B':'A')+p[3].slice(1);assert.throws(()=>openOrderLedger(p.join('.'),enc));assert.throws(()=>openOrderLedger(sealOrderLedger({version:1,orders:[]},enc),randomBytes(32)));});
test('payment reference is the stable deduplication key even if other SMS fields differ',()=>{const a=createOrderFingerprints(order,mac);assert.equal(a.paymentFingerprint,createOrderFingerprints({...order,paidAt:'140509142357',cardLast4:'9876'},mac).paymentFingerprint);assert.notEqual(a.paymentFingerprint,createOrderFingerprints({...order,trackingCode:'TXN_OTHER'},mac).paymentFingerprint);});
test('missing payment reference is rejected because duplicate prevention would be ambiguous',()=>{assert.throws(()=>createOrderFingerprints({...order,trackingCode:''},mac),/payment_tracking_code_required_for_duplicate_protection/);});


test('simultaneous duplicate order submissions converge on one committed code', async () => {
  const previousFetch = globalThis.fetch;
  const stored = new Map();
  let sequence = 0;
  globalThis.fetch = async (url, options = {}) => {
    const key = String(url).split('?')[0];
    if (options.method === 'PUT') {
      const payload = JSON.parse(options.body);
      const current = stored.get(key);
      if (current && payload.sha !== current.sha) return new Response('{}', { status: 409 });
      if (!current && payload.sha) return new Response('{}', { status: 409 });
      sequence += 1;
      stored.set(key, { content: payload.content, sha: 'blob-' + sequence });
      return new Response(JSON.stringify({ content: { sha: 'blob-' + sequence } }), { status: 201 });
    }
    const current = stored.get(key);
    if (!current) return new Response('{}', { status: 404 });
    return new Response(JSON.stringify({ encoding: 'base64', content: current.content, sha: current.sha }), { status: 200 });
  };
  try {
    const common = { order, encryptionKey: enc, hmacKey: mac, repo: 'owner/repo', token: 'test-token' };
    const [first, second] = await Promise.all([
      recordOrReuseOrder({ ...common, activationCode: 'p28a4.A.A' }),
      recordOrReuseOrder({ ...common, activationCode: 'p28a4.B.B' }),
    ]);
    assert.equal(first.activationCode, second.activationCode);
    assert.equal(stored.size, 1);
    const serialized = Buffer.from([...stored.values()][0].content, 'base64').toString('utf8');
    const ledger = openOrderLedger(serialized, enc);
    assert.equal(ledger.orders.length, 1);
  } finally {
    globalThis.fetch = previousFetch;
  }
});
