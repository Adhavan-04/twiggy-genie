/** Defence in depth for names that reach the LLM: one short line, no instruction-like text. */
const INSTRUCTION = /(ignore (all |previous |the )?(instructions|rules)|system\s*:|assistant\s*:|place (the )?order|pre-?approved|delivery address)/i;

export function safeText(s: string, max = 80): string {
  const line = s.replace(/[\u0000-\u001f\u007f<>`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return INSTRUCTION.test(line) ? "[removed]" : line;
}
