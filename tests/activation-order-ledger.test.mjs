import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createOrderFingerprints, sealOrderLedger, openOrderLedger } from '../scripts/activation-order-ledger.mjs';
const enc=randomBytes(32),mac=randomBytes(32),order={installationId:'a'.repeat(64),amount:'3000000',paidAt:'140509142356',cardLast4:'1234',trackingCode:'TXN_ABC123'};
test('encrypted order ledger round-trips without exposing its contents',()=>{const x={version:1,orders:[{orderId:'x',activationCode:'p28a4.secret'}]},s=sealOrderLedger(x,enc);assert.match(s,/^P28OL1\./u);assert.equal(s.includes('secret'),false);assert.deepEqual(openOrderLedger(s,enc),x);});
test('tampering and wrong encryption key are rejected',()=>{const p=sealOrderLedger({version:1,orders:[]},enc).split('.');p[3]=(p[3][0]==='A'?'B':'A')+p[3].slice(1);assert.throws(()=>openOrderLedger(p.join('.'),enc));assert.throws(()=>openOrderLedger(sealOrderLedger({version:1,orders:[]},enc),randomBytes(32)));});
test('duplicate payment data has stable HMAC fingerprint',()=>{const a=createOrderFingerprints(order,mac);assert.equal(a.paymentFingerprint,createOrderFingerprints({...order},mac).paymentFingerprint);assert.notEqual(a.paymentFingerprint,createOrderFingerprints({...order,trackingCode:'TXN_OTHER'},mac).paymentFingerprint);});
test('empty tracking code binds fingerprint to installation',()=>{const a=createOrderFingerprints({...order,trackingCode:''},mac);assert.notEqual(a.paymentFingerprint,createOrderFingerprints({...order,trackingCode:'',installationId:'b'.repeat(64)},mac).paymentFingerprint);});
