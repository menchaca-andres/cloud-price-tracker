const ENTIDADES_HTML: Record<string, string> = {
  '&quot;': '"',
  '&#34;': '"',
  '&apos;': "'",
  '&#39;': "'",
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

export function decodificarTexto(texto?: string | null): string {
  if (!texto) return '';
  return texto.replace(/&(?:quot|#34|apos|#39|amp|lt|gt|nbsp);/g, (m) => ENTIDADES_HTML[m] ?? m).trim();
}

export function extraerDominio(url?: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
