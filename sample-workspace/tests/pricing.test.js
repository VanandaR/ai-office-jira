import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSubtotal, formatIDR } from '../src/pricing.js';

test('calculateSubtotal computes sum of price * qty', () => {
  const total = calculateSubtotal([
    { name: 'Keyboard', price: 250000, qty: 2 },
    { name: 'Mouse', price: 150000, qty: 1 },
  ]);
  assert.equal(total, 650000);
});

test('calculateSubtotal throws for non-array input', () => {
  assert.throws(() => calculateSubtotal(null), TypeError);
});

test('formatIDR formats integer amount', () => {
  assert.match(formatIDR(50000), /^Rp\s50/);
});
