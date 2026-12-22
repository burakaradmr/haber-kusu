/** Sohbetteki fotoğraf veya dosyanın adresi. */
export const fileUrl = (id: string, how: "view" | "download") => `/api/files/${id}/${how}`;
