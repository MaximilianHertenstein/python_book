// "Ausführen"-Button für ```python-Blöcke mit .py-execute.
// Lädt Pyodide erst beim ersten Klick (lazy).
(() => {
  const BASE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
  // py-editor erbt die globale py-config nicht und bliebe sonst auf Pyodide 314.0.3.
  for (const script of document.querySelectorAll('script[type="py-editor"]')) {
    try {
      const config = JSON.parse(script.getAttribute('config') || '{}');
      config.interpreter = BASE + 'pyodide.mjs';
      script.setAttribute('config', JSON.stringify(config));
    } catch {}
  }
  let pyodide;
  let queue = Promise.resolve();

  const el = (tag, props) => Object.assign(document.createElement(tag), props);

  const rehighlight = (block) => {
    const code = codeOf(block);
    if (code !== block.textContent) block.textContent = code;
    delete block.dataset.highlighted;
    (window.hljs?.highlightElement ?? window.hljs?.highlightBlock)?.(block);
  };

  // Nur Nutzer-Code ab File "<exec>" zeigen, internen Pyodide-Trace abschneiden.
  const cleanError = (err) => {
    const msg = String(err);
    const i = msg.indexOf('File "<exec>"');
    return (i < 0 ? msg : msg.slice(i)).trim();
  };

  // Editierter Code robust lesen: innerText bildet <br>/<div> aus
  // contentEditable-Umbrüchen auf \n ab, textContent würde Zeilen verkleben.
  const codeOf = (block) => block.innerText ?? block.textContent;

  // input(prompt): Frage im Dialog zeigen + Echo in die Ausgabe.
  // ponytail: blockierendes prompt(), kein Inline-Terminal; Upgrade bei Bedarf: py-editor nutzen.
  const patchInput = (pyodide) => pyodide.runPythonAsync(`
import builtins, js
def _input(prompt=""):
    v = js.prompt(str(prompt) or "Eingabe für input:")
    v = "" if v is None else str(v)
    print(f"{prompt}{v}")
    return v
builtins.input = _input
`);

  // Python-Strings mit repr() darstellen (Anführungszeichen), Rest direkt.
  const toDisplay = (pyodide, value) => {
    if (typeof value !== 'string') return value;
    const repr = pyodide.pyimport('builtins.repr');
    try {
      return repr(value);
    } finally {
      repr.destroy();
    }
  };

  async function execute(code, out) {
    out.textContent = 'Lädt Python-Umgebung …';
    try {
      if (!pyodide) {
        const { loadPyodide } = await import(BASE + 'pyodide.mjs').catch(cause => {
          throw new Error('Pyodide konnte nicht geladen werden.', { cause });
        });
        pyodide = await loadPyodide({ indexURL: BASE });
      }
      const lines = [];
      const io = { batched: lines.push.bind(lines) };
      pyodide.setStdout(io);
      pyodide.setStderr(io);
      await patchInput(pyodide);

      out.textContent = 'Berechne …';
      const result = await pyodide.runPythonAsync(code);
      if (result != null) lines.push(toDisplay(pyodide, result));
      out.textContent = lines.join('\n');
    } catch (e) {
      out.classList.add('py-output-error');
      out.textContent = cleanError(e);
    }
  }

  function run(block, btn, out) {
    if (btn.disabled) return;
    const code = codeOf(block);
    btn.disabled = true;
    out.hidden = false;
    out.classList.remove('py-output-error');
    out.textContent = 'Wartet auf Ausführung …';
    queue = queue
      .then(() => execute(code, out))
      .finally(() => { btn.disabled = false; });
  }

  function enhance(block, index) {
    const pre = block.parentElement;
    block.setAttribute('contenteditable', 'plaintext-only');
    if (block.contentEditable !== 'plaintext-only') block.contentEditable = 'true';
    block.setAttribute('role', 'textbox');
    block.setAttribute('aria-multiline', 'true');
    block.setAttribute('aria-label', `Python-Code ${index + 1}`);
    block.spellcheck = false;
    block.setAttribute('autocorrect', 'off');
    block.setAttribute('autocapitalize', 'off');
    block.addEventListener('blur', () => rehighlight(block));

    let bar = pre.querySelector('.buttons');
    if (!bar) {
      bar = el('div', { className: 'buttons' });
      pre.prepend(bar);
    }

    const btn = el('button', {
      type: 'button',
      className: 'py-play-btn',
      title: 'Ausführen (Strg+Enter)',
      innerHTML: document.getElementById('fa-play')?.innerHTML ?? '▶',
    });
    btn.setAttribute('aria-label', `Python-Code ${index + 1} ausführen`);
    bar.prepend(btn);

    const out = el('div', { className: 'py-output', hidden: true });
    out.setAttribute('role', 'status');
    pre.after(out);

    btn.addEventListener('click', () => run(block, btn, out));
    block.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); btn.click(); }
    });
  }

  const start = () => document.querySelectorAll('code.language-python.py-execute').forEach(enhance);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
