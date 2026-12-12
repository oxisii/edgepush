import { RECIPIENT_KEY, type QqRecipient } from "./protocol"
import { createRecipientResolver } from "../shared"

const { resolveRecipient, requireRecipient } = createRecipientResolver<QqRecipient>({
  storageKey: RECIPIENT_KEY,
  readFallback: (env) => String(env.QQ_DEFAULT_RECIPIENT || "").trim(),
  missingError: "尚无默认接收人。请先用手机 QQ 扫码加机器人为好友并发一条消息，完成绑定后再推送",
})

export { resolveRecipient, requireRecipient }
