/** "Abc - Burak". Ad zaten "Abc" ile başlıyorsa tekrar etmez; "Abcan" başka addır. */
export function inFolder(name: string, folder?: string): string {
  const [n, f] = [name, folder ?? ""].map((s) => s.toLocaleLowerCase("tr").trim()) as [string, string];
  const already = n.startsWith(f) && !/^[\p{L}\p{N}]/u.test(n.slice(f.length));
  return f && !already ? `${folder} - ${name}` : name;
}
