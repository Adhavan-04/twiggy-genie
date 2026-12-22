/** Browser speech APIs: no server or key needed. Recognition works in Chrome, Edge and Safari. */
const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const canListen = Boolean(Recognition);

export function listen(onText: (t: string) => void, onEnd: () => void) {
  const r = new Recognition();
  r.lang = "en-IN"; // handles English and much Hinglish
  r.onresult = (e: any) => onText(e.results[0][0].transcript);
  r.onend = onEnd;
  r.onerror = onEnd;
  r.start();
}

export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[•]/g, ""));
  u.lang = "en-IN";
  speechSynthesis.speak(u);
}
