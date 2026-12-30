// Only accept the dedicated public broadcast channel, never a DM or a group.
const channel = "ResetTimeDaily";
// Refuse to follow the handle if it is ever transferred to another channel.
const channelId = -1006029563643;
export async function connectTelegram(token, request = fetch) {
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token || "")) throw Error("Missing or invalid Telegram bot token.");
  async function api(method, input = {}) {
    const media = input instanceof FormData;
    let data;
    try {
      const response = await request("https://api.telegram.org/bot" + token + "/" + method, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
        headers: media ? {} : { "Content-Type": "application/json" },
        body: media ? input : JSON.stringify(input),
      });
      if (response.ok) data = await response.json();
    } catch {
      // Telegram embeds the secret in the request URL. Do not propagate fetch errors.
    }
    if (data?.ok !== true || !data.result) throw Error("Telegram rejected or did not confirm " + method + ".");
    return data.result;
  }
  const bot = await api("getMe");
  if (!bot.is_bot || !Number.isSafeInteger(bot.id) || bot.username?.toLowerCase() !== "resettimedailybot")
    throw Error("Expected the publishing bot @ResetTimeDailyBot.");
  const chat = await api("getChat", { chat_id: "@" + channel });
  if (chat.type !== "channel" || chat.id !== channelId ||
      chat.username?.toLowerCase() !== channel.toLowerCase()) throw Error("Unexpected Telegram channel.");
  const member = await api("getChatMember", { chat_id: chat.id, user_id: bot.id });
  if (member.user?.id !== bot.id || member.status !== "administrator" || member.can_post_messages !== true)
    throw Error("The Telegram bot cannot post in the Reset Time channel.");
  return async (text, image, { html = false } = {}) => {
    if (typeof text !== "string" || !text.trim()) throw Error("Invalid Telegram post.");
    const length = html ? text.replace(/<[^>]+>/g, "").length : text.length;
    if (length > 4096) throw Error("Invalid Telegram post.");
    let message;
    if (image && length <= 1024) {
      const form = new FormData();
      form.set("chat_id", String(chat.id));
      form.set("caption", text);
      if (html) form.set("parse_mode", "HTML");
      form.set("photo", new Blob([image], { type: "image/png" }), "reset-time.png");
      message = await api("sendPhoto", form);
    } else {
      message = await api("sendMessage", { chat_id: chat.id, text, ...(html ? {parse_mode:"HTML"} : {}),
        link_preview_options: { is_disabled: true } });
    }
    if (message.chat?.id !== chat.id || !Number.isSafeInteger(message.message_id) || message.message_id < 1)
      throw Error("Check Telegram delivery before retrying.");
    if (message.author_signature || message.sender_chat?.id !== chat.id)
      console.warn("Check sender visibility in the public channel.");
    else console.log("Channel is the sender. No author signature.");
    return "Telegram published https://t.me/" + channel + "/" + message.message_id;
  };
}
