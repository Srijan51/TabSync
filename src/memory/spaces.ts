const SAFE_ID_SEGMENT = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Builds the deterministic, per-customer isolated Geniffy space identifier:
 * `shop_<shopId>__cust_<customerId>`
 */
export function buildCustomerSpaceId(shopId: string, customerId: string): string {
  const cleanShopId = shopId.trim();
  const cleanCustomerId = customerId.trim();

  if (!SAFE_ID_SEGMENT.test(cleanShopId) || !SAFE_ID_SEGMENT.test(cleanCustomerId)) {
    throw new Error('Invalid shopId or customerId for Geniffy space isolation.');
  }

  const spaceId = `shop_${cleanShopId}__cust_${cleanCustomerId}`;
  if (spaceId.length > 128) {
    throw new Error('Constructed Geniffy spaceId exceeds 128 characters.');
  }
  return spaceId;
}

/**
 * Defense-in-depth assertion verifying that a spaceId strictly matches the
 * expected shop and customer pair before any Geniffy read/write.
 */
export function assertSpaceBelongsToCustomer(
  spaceId: string,
  shopId: string,
  customerId: string,
): void {
  const expected = buildCustomerSpaceId(shopId, customerId);
  if (spaceId !== expected) {
    throw new Error('Cross-customer Geniffy space mismatch blocked.');
  }
}
