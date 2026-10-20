import { defineEventHandler } from "h3"
import { getAccountConfig, publicAccountConfig } from "../../account/config"
import { accountNoStore } from "../../account/security"

export function createAccountConfigHandler(readConfig = getAccountConfig) {
  return defineEventHandler((event) => {
    accountNoStore(event)
    return publicAccountConfig(readConfig())
  })
}

export default createAccountConfigHandler()
