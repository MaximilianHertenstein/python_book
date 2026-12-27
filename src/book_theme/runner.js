// "Ausführen"-Button für ```python-Blöcke mit .py-execute.
// Lädt Pyodide erst beim ersten Klick und PyScript nur auf Seiten, die es nutzen (lazy).
(() => {
  const BASE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
  const PYSCRIPT = 'https://pyscript.net/releases/2026.7.3/';

  const el = (tag, props) => Object.assign(document.createElement(tag), props);

  const pyscripts = document.querySelectorAll('script[type="py"], script[type="py-editor"]');
  // Ohne eigene config bliebe PyScript auf seiner mitgelieferten Pyodide-Version.
  for (const script of pyscripts) {
    try {
      const config = JSON.parse(script.getAttribute('config') || '{}');
      config.interpreter = BASE + 'pyodide.mjs';
      script.setAttribute('config', JSON.stringify(config));
    } catch {}
  }
  if (pyscripts.length) {
    document.head.append(
      el('link', { rel: 'stylesheet', href: PYSCRIPT + 'core.css' }),
      el('script', { type: 'module', src: PYSCRIPT + 'core.js' }),
    );
  }

  let worker;
  let queue = Promise.resolve();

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

  // Läuft per toString() als Blob im Web Worker und darf deshalb nichts von außen verwenden.
  // Im Worker friert eine Endlosschleife die Seite nicht ein und lässt sich beenden.
  const workerMain = (BASE) => {
    // shortcut: Ausgabe endet nach 20.000 Zeichen, sonst flutet print() in Endlosschleifen die Seite.
    const MAX_OUTPUT = 20_000;
    const decoder = new TextDecoder();
    let run, answer, written;

    const write = (bytes) => {
      if (written < MAX_OUTPUT) {
        const text = decoder.decode(bytes, { stream: true });
        written += text.length;
        postMessage({ text: written < MAX_OUTPUT ? text : `${text.trimEnd()}\n… Ausgabe gekürzt` });
      }
      return bytes.length;
    };

    const ask = (prompt) => new Promise((resolve) => {
      answer = resolve;
      postMessage({ ask: prompt });
    });

    const load = async () => {
      const { loadPyodide } = await import(BASE + 'pyodide.mjs');
      const pyodide = await loadPyodide({ indexURL: BASE });
      pyodide.setStdout({ write });
      pyodide.setStderr({ write });
      // Eigene globals, damit Nutzer-Code diese Namen nicht überschreiben kann.
      const globals = pyodide.toPy({ ask });
      pyodide.runPython(`
import builtins, sys, __main__
from pyodide.code import eval_code_async
from pyodide.ffi import can_run_sync, run_sync

def _input(prompt=""):
    if not can_run_sync():
        raise RuntimeError("input() braucht einen neueren Browser (ab Chrome 137, Firefox 153 oder Safari 27).")
    print(prompt, end="", flush=True)
    value = run_sync(ask(str(prompt)))
    print(value)
    return value

builtins.input = _input

async def run(code):
    try:
        value = await eval_code_async(code, __main__.__dict__)
        if value is not None:
            print(repr(value))
    finally:
        sys.stdout.flush()
`, { globals, filename: 'runner.py' });
      return globals.get('run');
    };

    onmessage = async ({ data }) => {
      if ('answer' in data) return answer(data.answer);
      try {
        run ??= await load();
      } catch (e) {
        return postMessage({ fatal: String(e) });
      }
      written = 0;
      postMessage({ started: true });
      try {
        await run(data.code);
        postMessage({ done: true });
      } catch (e) {
        postMessage({ done: true, error: String(e) });
      }
    };
  };

  const startWorker = () => {
    const source = `(${workerMain})(${JSON.stringify(BASE)})`;
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    return new Worker(url, { type: 'module' });
  };

  // onStart bekommt die Funktion, die diesen Lauf abbricht.
  const execute = (code, out, onStart) => new Promise((resolve) => {
    const status = el('span', { textContent: 'Lädt Python-Umgebung …' });
    out.replaceChildren(status);

    const finish = (error) => {
      status.remove();
      if (error) {
        const gap = out.textContent && !out.textContent.endsWith('\n') ? '\n' : '';
        out.classList.add('py-output-error');
        out.append(gap, el('span', { className: 'py-error', textContent: error }));
      }
      resolve();
    };
    const abort = (error) => {
      worker.terminate();
      worker.onmessage = worker.onerror = null;
      worker = undefined;
      finish(error);
    };

    worker ??= startWorker();
    worker.onerror = (e) => abort(`Python-Umgebung abgestürzt: ${e.message}`);
    worker.onmessage = ({ data }) => {
      if (data.started) {
        status.textContent = 'Berechne …';
      } else if ('text' in data) {
        status.remove();
        out.append(data.text);
      } else if ('ask' in data) {
        // shortcut: blockierender prompt()-Dialog statt Inline-Terminal; bei Bedarf py-editor nutzen.
        worker.postMessage({ answer: prompt(data.ask || 'Eingabe für input:') ?? '' });
      } else if (data.fatal) {
        console.error(data.fatal);
        abort('Pyodide konnte nicht geladen werden.');
      } else if (data.done) {
        finish(data.error && cleanError(data.error));
      }
    };
    onStart(() => abort('Gestoppt. Alle Variablen dieser Seite wurden zurückgesetzt.'));
    worker.postMessage({ code });
  });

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

    const btn = el('button', { type: 'button', className: 'py-play-btn' });
    const showPlay = () => {
      btn.classList.remove('py-stop-btn');
      btn.innerHTML = document.getElementById('fa-play')?.innerHTML ?? '▶';
      btn.title = 'Ausführen (Strg+Enter)';
      btn.setAttribute('aria-label', `Python-Code ${index + 1} ausführen`);
      btn.onclick = run;
    };
    const showStop = (stop) => {
      btn.classList.add('py-stop-btn');
      btn.textContent = '■';
      btn.title = 'Stoppen';
      btn.setAttribute('aria-label', `Python-Code ${index + 1} stoppen`);
      btn.onclick = stop;
      btn.disabled = false;
    };
    bar.prepend(btn);

    const out = el('div', { className: 'py-output', hidden: true });
    out.setAttribute('role', 'status');
    pre.after(out);

    function run() {
      if (btn.onclick !== run || btn.disabled) return; // läuft oder wartet schon
      const code = codeOf(block);
      btn.disabled = true;
      out.hidden = false;
      out.classList.remove('py-output-error');
      out.textContent = 'Wartet auf Ausführung …';
      queue = queue
        .then(() => execute(code, out, showStop))
        .finally(() => { btn.disabled = false; showPlay(); });
    }
    showPlay();

    block.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    });
  }

  const start = () => document.querySelectorAll('code.language-python.py-execute').forEach(enhance);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
