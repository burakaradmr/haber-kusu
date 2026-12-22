import type { Req, Res } from "./express";

/** Denemede eklenen dosyalar: saklanan ad → sayfanın belleğindeki adresi. */
export const added = new Map<string, string>();
type Name = (req: Req, file: { originalname: string }, cb: (err: unknown, name: string) => void) => void;
type Options = { storage: { filename?: Name } };

function multer({ storage }: Options) {
  return {
    single: (field: string) => async (req: Req, _res: Res, next: (err?: unknown) => void) => {
      for (const [k, v] of req.form ?? []) if (typeof v === "string") req.body[k] = v;
      const file = req.form?.get(field);
      if (file instanceof File) {
        let filename = file.name;
        storage.filename?.(req, { originalname: file.name }, (_e, name) => { filename = name; });
        added.set(filename, URL.createObjectURL(file));
        const text = await file.text();
        req.file = { originalname: file.name, filename, mimetype: file.type, size: file.size, buffer: { toString: () => text } };
      }
      next();
    },
  };
}
export default Object.assign(multer, { diskStorage: (o: Options["storage"]) => o, memoryStorage: () => ({}), MulterError: class extends Error { code = ""; } });
