import { RECIPIENT_KEY, type Recipient } from "./message-format"
import { createRecipientResolver } from "../shared"

const { resolveRecipient, requireRecipient } = createRecipientResolver<Recipient>({
  storageKey: RECIPIENT_KEY,
  readFallback: (env) => String(env.CMCC_DEFAULT_RECIPIENT || "").trim(),
  missingError: "尚无默认接收人。请先让手机向该新消息 ClawBot 发一条消息，或在通道中填写接收人",
})

export { resolveRecipient, requireRecipient }
