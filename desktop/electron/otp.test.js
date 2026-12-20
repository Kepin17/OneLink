import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOtp, maskCode } from './otp.js';

test('extractOtp menemukan kode dari bank dan app', () => {
  assert.deepEqual(extractOtp({ app: 'Messages', title: 'BCA', text: 'JANGAN BERIKAN KODE INI KE SIAPAPUN. Kode OTP Anda 482913, berlaku 5 menit.' }), { code: '482913', from: 'BCA' });
  assert.equal(extractOtp({ title: 'Google', text: 'G-583920 is your Google verification code.' }).code, '583920');
  assert.equal(extractOtp({ title: 'WhatsApp', text: 'Kode WhatsApp Anda: 123-456' }).code, '123456');
  assert.equal(extractOtp({ title: 'Shopee', text: 'Kode verifikasi: 7391. Jangan bagikan.' }).code, '7391');
});

test('extractOtp mengabaikan pesan tanpa kode atau dengan nominal', () => {
  assert.equal(extractOtp({ title: 'Rina', text: 'Besok jam 1030 ya' }), null);
  assert.equal(extractOtp({ title: 'GoPay', text: 'Pembayaran Rp 150000 berhasil. Kode transaksi tidak diperlukan' }), null);
  assert.equal(extractOtp({ title: 'Bank', text: 'Transfer Rp50000 masuk. Kode' }), null);
  assert.equal(extractOtp({}), null);
});

test('maskCode', () => {
  assert.equal(maskCode('482913'), '••••13');
  assert.equal(maskCode('7391'), '••91');
});
