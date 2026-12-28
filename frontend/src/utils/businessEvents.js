// Event reasons were plain text before profile edits started storing JSON snapshots.
// Keep legacy text readable and format valid JSON without changing its content.
export function formatBusinessEventReason(reason) {
  if (reason == null || reason === '') return null;
  if (typeof reason !== 'string') return String(reason);

  try {
    const parsed = JSON.parse(reason);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return JSON.stringify(parsed, null, 2);
    }
  } catch {
    // Legacy reasons are plain text and should be shown as stored.
  }

  return reason;
}

export function getAdminApplicationAddress(application) {
  const submittedAddress = application?.payload?.address || '';
  const currentAddress = application?.businessAddress || '';
  const submittedAddressHasReplacement = /[�?]/u.test(submittedAddress);
  const currentAddressIsUsable = currentAddress && !/[�?]/u.test(currentAddress);

  return submittedAddressHasReplacement && currentAddressIsUsable
    ? { address: currentAddress, recoveredFromCurrentBusiness: true, submittedAddress }
    : { address: submittedAddress, recoveredFromCurrentBusiness: false, submittedAddress: null };
}
