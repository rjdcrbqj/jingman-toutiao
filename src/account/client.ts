import { AccountClientController, clearLegacyAccountStorage, createAccountRequest, readGuestPreferences, saveGuestPreferences } from "@shared/account-client-state"

export function createBrowserAccountClient(clearAccountCache: () => void) {
  const guest = readGuestPreferences(localStorage)
  // Preserve the safe guest namespace before removing legacy authentication markers.
  saveGuestPreferences(localStorage, guest)
  clearLegacyAccountStorage(localStorage)
  return new AccountClientController({
    request: createAccountRequest(),
    guest,
    persistGuest: preferences => saveGuestPreferences(localStorage, preferences),
    clearAccountCache,
  })
}
