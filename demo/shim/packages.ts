// Tarayıcıda gerek olmayan paketler: WhatsApp bağlantısı ve bildirim gönderme.
export const isRealMessage = () => true;
export const shouldIncrementChatUnread = () => true;
export const normalizeMessageContent = (m: unknown) => m;
export const generateVAPIDKeys = () => ({ publicKey: "deneme", privateKey: "deneme" });
export const sendNotification = async () => {};
