/**
 * Does a text look like it carries a secret? The Mensageiro reply never carries one: it says where a credential lives,
 * not what it is (issue #15). Patterns in the spirit of gitleaks, plus "password: <value>" with a real-looking value.
 * Pure. Returns the kind found, or null.
 */
const PADROES: [string, RegExp][] = [
  ["chave privada", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["chave da AWS", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["token do GitHub", /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ["token do GitLab", /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ["token do Slack", /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/],
  ["chave da Anthropic", /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ["chave da OpenAI", /\bsk-(proj-)?[A-Za-z0-9_-]{32,}/],
  ["cabeçalho Bearer", /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/],
  ["chave do Stripe", /\b[sr]k_(live|test)_[A-Za-z0-9]{20,}\b/],
  ["chave do Google", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["chave do terminal do Atlas", /\batl_[A-Za-z0-9_-]{43}\b/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}/],
  ["senha numa URL", /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:[^\s@/]{4,}@/i],
];
// "senha: X" / "password=X" / "token: X". Saying where a credential lives must pass ("Senha: guardada no cofre",
// "secret: kubernetes-secret/db-cred"), so the value only counts when it looks like one: digits, upper case or
// symbols mixed into a single word; or, after "=", a bare word that ends the line, as in a config file.
const ROTULADA = /\b(senha|password|passwd|pwd|secret|segredo|token|api[_-]?key)\b\s*([:=])\s*["']?([^\s"'<>()*]{8,})(.*)$/im;
function rotuladaComValor(texto: string): string | null {
  const m = texto.match(ROTULADA);
  if (!m) return null;
  const [, rotulo, sinal, valor, resto] = m;
  const misturado = /\d/.test(valor) || /\p{Lu}/u.test(valor) || /[^\p{L}\d/._-]/u.test(valor);
  const comoConfiguracao = sinal === "=" && !resto.trim() && !valor.includes("/");
  return misturado || comoConfiguracao ? `${rotulo.toLowerCase()} escrita no texto` : null;
}

export function pareceSegredo(texto: string): string | null {
  for (const [nome, re] of PADROES) if (re.test(texto)) return nome;
  return rotuladaComValor(texto);
}
