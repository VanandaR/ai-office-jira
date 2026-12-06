/**
 * Pricing utilities for the sample storefront project.
 */

export function calculateSubtotal(items) {
  if (!Array.isArray(items)) {
    throw new TypeError('items must be an array');
  }
  return items.reduce((sum, item) => {
    const price = Number(item.price ?? 0);
    const qty = Number(item.qty ?? 1);
    return sum + price * qty;
  }, 0);
}

export function formatIDR(amount) {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}
