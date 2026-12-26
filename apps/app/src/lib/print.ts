/** Wydruk gotowego dokumentu HTML w osobnym oknie, bez menu aplikacji. */
export async function printHtml(html: string) {
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
}
