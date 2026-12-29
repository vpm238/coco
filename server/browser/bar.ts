/** The strip above the app that says this is a test version, and takes an optional key. */
const CSS = `
html, body { height: 100%; } body { display: flex; flex-direction: column; margin: 0; background: #f7f4f8; }
#root { flex: 1 1 0 !important; height: auto !important; min-height: 0; }
#bar { display: flex; align-items: center; gap: 12px; padding: 6px 16px; padding-top: max(6px, env(safe-area-inset-top)); background: #f0e4ea; color: #261827; font: 14px/1.35 system-ui, sans-serif; }
#bar span { flex: 1; } #bar button, #key button { font: 600 14px system-ui, sans-serif; color: #7a2f4b; background: none; border: 0; min-height: 44px; padding: 0 4px; }
#key { border: 0; border-radius: 22px; padding: 24px; max-width: 340px; color: #261827; font: 16px/1.5 system-ui, sans-serif; } #key::backdrop { background: #241523aa; }
#key h2 { font-size: 20px; margin: 0 0 10px; } #key p { margin: 0 0 14px; } #key input { box-sizing: border-box; width: 100%; height: 48px; border: 1px solid #b79fb4; border-radius: 12px; padding: 0 12px; font: 16px system-ui; }
#key div { display: flex; justify-content: flex-end; gap: 18px; margin-top: 10px; }
@media (min-width: 600px) { body { max-width: 430px; margin: 0 auto; } }`;

export function bar() {
  const style = document.createElement("style"); style.textContent = CSS; document.head.append(style);
  const el = document.createElement("div"); el.id = "bar"; el.setAttribute("role", "status");
  el.innerHTML = `<span></span><button type="button"></button>`;
  const dialog = document.createElement("dialog"); dialog.id = "key"; dialog.setAttribute("aria-labelledby", "key-title");
  dialog.innerHTML = `<form method="dialog"><h2 id="key-title">Talk to the real AI</h2>
    <p>Paste your own Anthropic API key. It goes only to Anthropic, along with your messages and photos, and is forgotten when you close this tab. Replies are billed to your account.</p>
    <input type="password" aria-label="Anthropic API key" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-…">
    <div><button value="cancel">Cancel</button><button value="use">Use this key</button></div></form>`;
  document.body.prepend(el); document.body.append(dialog);
  const [label, button, input] = [el.querySelector("span")!, el.querySelector("button")!, dialog.querySelector("input")!];
  const key = () => sessionStorage.getItem("anthropic-key");
  let trouble: string | null = null;
  const draw = () => {
    label.textContent = trouble ?? (key() ? "Test version. Real AI, using your key." : "Test version. Replies are scripted.");
    button.textContent = key() ? "Stop using key" : "Use real AI";
  };
  button.onclick = () => { trouble = null; if (key()) sessionStorage.removeItem("anthropic-key"); else dialog.showModal(); draw(); };
  dialog.onclose = () => {
    const v = input.value.trim(); input.value = "";
    if (dialog.returnValue === "use" && v) sessionStorage.setItem("anthropic-key", v);
    draw();
  };
  // Enter should save, not press Cancel, the first button in the form.
  input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); dialog.close("use"); } };
  draw();
  return { key, problem: (p: string | null) => { trouble = p; draw(); } };
}
