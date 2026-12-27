// Interaktive Codeblöcke. Diese Datei und runner.css sind in python_book, jinja_book und
// fastapi_book identisch: Änderungen immer in alle drei Bücher kopieren.
// Alle Blöcke sind editierbar. Pyodide und Pakete laden erst beim ersten Klick, PyScript nur auf Seiten, die es nutzen.
//   ```python,py-execute     Python-Code, alle Blöcke einer Seite teilen sich die Variablen
//   ```html,jinja            Template ohne Button
//   ```html,jinja,name.html  wie oben, liegt für Python und include als templates/name.html bereit
//   ```html,jinja-execute    Template, das ohne Werte gerendert wird
//   ```python,jinja-render   Werte, mit denen das Template darüber gerendert wird
//   ```python,fastapi        vollständiges Programm mit einer FastAPI-App namens app; ▶ übernimmt Änderungen
//   ```http,fastapi-request  Anfrage, die an die App darüber geschickt wird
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
    let pyodide, run, answer, written;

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
      pyodide = await loadPyodide({ indexURL: BASE });
      pyodide.setStdout({ write });
      pyodide.setStderr({ write });
      // Eigene globals, damit Nutzer-Code diese Namen nicht überschreiben kann.
      const globals = pyodide.toPy({ ask, showHtml: (html) => postMessage({ html }) });
      pyodide.runPython(`
import builtins, sys, traceback, __main__
from importlib.util import find_spec
from pathlib import Path
from pyodide.code import eval_code, eval_code_async
from pyodide.ffi import can_run_sync, run_sync

def _input(prompt=""):
    if not can_run_sync():
        raise RuntimeError("input() braucht einen neueren Browser (ab Chrome 137, Firefox 153 oder Safari 27).")
    print(prompt, end="", flush=True)
    value = run_sync(ask(str(prompt)))
    print(value)
    return value

builtins.input = _input

async def run_python(code):
    value = await eval_code_async(code, __main__.__dict__)
    if value is not None:
        print(repr(value))

def render(template, code):
    from jinja2 import Environment, FileSystemLoader
    values = {}
    eval_code(code, values)
    environment = Environment(loader=FileSystemLoader("templates"), autoescape=True)
    try:
        print(environment.from_string(template).render(values).strip("\\n"))
    except Exception as e:
        lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == "<template>"]
        line = getattr(e, "lineno", None) or (lines[-1] if lines else "?")
        return f"{type(e).__name__} in Zeile {line} des Templates: {getattr(e, 'message', None) or e}"

def load_app(program):
    # Starlette prüft nur beim Import, ob python-multipart da ist. Kam es später dazu, neu importieren.
    if "starlette" in sys.modules and "python_multipart" not in sys.modules and find_spec("python_multipart"):
        for name in [name for name in sys.modules if name.split(".")[0] in ("fastapi", "starlette")]:
            del sys.modules[name]
    namespace = {"__name__": "main"}
    eval_code(program, namespace)
    return namespace.get("app")

# Führt das Programm neu aus und schickt die Anfrage direkt an die App, ohne Server.
async def request(program, text):
    import anyio.to_thread, httpx
    async def without_thread(function, *args, **kwargs):
        return function(*args)
    anyio.to_thread.run_sync = without_thread  # Pyodide hat keine Threads, def-Endpunkte brauchen sonst welche

    head, _, body = text.strip().partition("\\n\\n")
    first, *header_lines = head.split("\\n")
    try:
        method, url = first.split()[:2]
        headers = [(name.strip(), value.strip()) for name, value in (line.split(":", 1) for line in header_lines)]
    except ValueError:
        return "Die Anfrage beginnt mit Methode und Adresse, z. B. GET http://localhost:8000/. Darunter steht pro Zeile ein Header, z. B. Accept: text/html."
    transport = httpx.ASGITransport(app=load_app(program))
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        response = await client.request(method, url, headers=headers, content=body)
    content_type = response.headers.get("content-type", "")
    print(response.status_code, response.reason_phrase)
    print(f"content-type: {content_type}\\n")
    print(response.text)
    if content_type.startswith("text/html"):
        sys.stdout.flush()
        showHtml(response.text)

# Gibt eine Meldung zurück, wenn Template oder Anfrage fehlerhaft sind. Fehler im Python-Code werden geworfen.
async def run(job):
    for name, source in job.files.to_py().items():
        Path("templates").mkdir(exist_ok=True)
        Path("templates", name).write_text(source)
    try:
        if job.kind == "template":
            return render(job.template, job.code)
        if job.kind == "app":
            if load_app(job.code) is None:
                return "Die Variable app fehlt."
            print("App gestartet")
            return
        if job.kind == "request":
            return await request(job.app, job.code)
        await run_python(job.code)
    finally:
        sys.stdout.flush()
`, { globals, filename: 'runner.py' });
      return globals.get('run');
    };

    // Lädt die Pakete, die ein Block braucht.
    const loadPackages = async ({ kind, code, app }) => {
      const program = app ?? code;
      const quiet = { messageCallback() {} };
      await pyodide.loadPackagesFromImports(program, quiet);
      if (kind === 'template') await pyodide.loadPackage('jinja2', quiet);
      if (kind === 'request') await pyodide.loadPackage('httpx', quiet);
      if (['app', 'request'].includes(kind) && /\b(Form|File|UploadFile)\b/.test(program)) {
        await pyodide.loadPackage('micropip', quiet);
        await pyodide.pyimport('micropip').install('python-multipart==0.0.37'); // fehlt in Pyodide
      }
    };

    onmessage = async ({ data }) => {
      if ('answer' in data) return answer(data.answer);
      try {
        run ??= await load();
        await loadPackages(data);
      } catch (e) {
        return postMessage({ fatal: String(e) });
      }
      written = 0;
      postMessage({ started: true });
      try {
        const error = await run(data);
        postMessage({ done: true, error });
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

  // onStart bekommt die Funktion, die diesen Lauf abbricht. Das Ergebnis ist true, wenn der Lauf ohne Fehler endet.
  const execute = (job, out, onStart) => new Promise((resolve) => {
    const status = el('span', { textContent: 'Lädt Python-Umgebung …' });
    out.replaceChildren(status);

    const finish = (error) => {
      status.remove();
      if (error) {
        const gap = out.textContent && !out.textContent.endsWith('\n') ? '\n' : '';
        out.classList.add('py-output-error');
        out.append(gap, el('span', { className: 'py-error', textContent: error }));
      }
      resolve(!error);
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
      } else if ('html' in data) {
        // sandbox: Skripte und Formulare aus der Antwort laufen nicht im Buch.
        const preview = el('iframe', { className: 'py-preview', title: 'Anzeige im Browser' });
        preview.setAttribute('sandbox', '');
        preview.srcdoc = data.html;
        out.append(preview);
      } else if ('ask' in data) {
        // shortcut: blockierender prompt()-Dialog statt Inline-Terminal; bei Bedarf py-editor nutzen.
        worker.postMessage({ answer: prompt(data.ask || 'Eingabe für input:') ?? '' });
      } else if (data.fatal) {
        console.error(data.fatal);
        abort('Python-Umgebung konnte nicht geladen werden.');
      } else if (data.done) {
        finish(data.error && cleanError(data.error));
      }
    };
    onStart(() => abort('Gestoppt. Alle Variablen dieser Seite wurden zurückgesetzt.'));
    worker.postMessage(job);
  });

  function makeEditable(block, index) {
    block.setAttribute('contenteditable', 'plaintext-only');
    if (block.contentEditable !== 'plaintext-only') block.contentEditable = 'true';
    block.setAttribute('role', 'textbox');
    block.setAttribute('aria-multiline', 'true');
    block.setAttribute('aria-label', `Code ${index + 1}`);
    block.spellcheck = false;
    block.setAttribute('autocorrect', 'off');
    block.setAttribute('autocapitalize', 'off');
    block.addEventListener('blur', () => rehighlight(block));
  }

  // getJob liefert beim Start den Auftrag für run(job) aus den aktuellen Inhalten der Blöcke.
  function addRunner(block, index, getJob, onSuccess) {
    const pre = block.parentElement;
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
      btn.setAttribute('aria-label', `Code ${index + 1} ausführen`);
      btn.onclick = run;
    };
    const showStop = (stop) => {
      btn.classList.add('py-stop-btn');
      btn.textContent = '■';
      btn.title = 'Stoppen';
      btn.setAttribute('aria-label', `Code ${index + 1} stoppen`);
      btn.onclick = stop;
      btn.disabled = false;
    };
    bar.prepend(btn);

    const out = el('div', { className: 'py-output', hidden: true });
    out.setAttribute('role', 'status');
    pre.after(out);

    function run() {
      if (btn.onclick !== run || btn.disabled) return; // läuft oder wartet schon
      const job = getJob();
      const files = templateFiles();
      btn.disabled = true;
      out.hidden = false;
      out.classList.remove('py-output-error');
      out.textContent = 'Wartet auf Ausführung …';
      queue = queue
        .then(() => execute({ ...job, files }, out, showStop))
        .then((ok) => { if (ok) onSuccess?.(job); })
        .finally(() => { btn.disabled = false; showPlay(); });
    }
    showPlay();

    block.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    });
  }

  const templateFiles = () => {
    const files = {};
    for (const block of document.querySelectorAll('code.jinja')) {
      const name = [...block.classList].find((c) => c.endsWith('.html'));
      if (name) files[name] = codeOf(block);
    }
    return files;
  };

  // Anfragen gehen an den zuletzt mit ▶ übernommenen Stand, am Anfang an den Code aus dem Buch.
  const appliedPrograms = new WeakMap();
  function addApp(block, index) {
    const markChanges = () => {
      block.parentElement.classList.toggle('py-changed', codeOf(block) !== appliedPrograms.get(block));
    };
    const apply = ({ code }) => {
      appliedPrograms.set(block, code);
      markChanges();
    };
    apply({ code: codeOf(block) });
    block.addEventListener('input', markChanges);
    addRunner(block, index, () => ({ kind: 'app', code: codeOf(block) }), apply);
  }

  const start = () => {
    let above;
    const blocks = document.querySelectorAll('code:is(.py-execute, .jinja, .jinja-execute, .jinja-render, .fastapi, .fastapi-request)');
    blocks.forEach((block, index) => {
      makeEditable(block, index);
      const source = above;
      if (block.matches('.jinja, .fastapi')) {
        above = block;
        if (block.matches('.fastapi')) addApp(block, index);
      } else if (block.matches('.jinja-execute')) {
        addRunner(block, index, () => ({ kind: 'template', code: '', template: codeOf(block) }));
      } else if (block.matches('.jinja-render')) {
        addRunner(block, index, () => ({ kind: 'template', code: codeOf(block), template: codeOf(source) }));
      } else if (block.matches('.fastapi-request')) {
        // Getter: gelesen wird erst beim Ausführen, damit ein noch laufendes Übernehmen berücksichtigt wird.
        addRunner(block, index, () => ({ kind: 'request', code: codeOf(block), get app() { return appliedPrograms.get(source); } }));
      } else {
        addRunner(block, index, () => ({ kind: 'python', code: codeOf(block) }));
      }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
