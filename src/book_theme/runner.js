// Interaktive Codeblöcke. Diese Datei und runner.css sind in python_book, jinja_book und
// fastapi_book identisch: in fastapi_book ändern, dann dort scripts/copy-shared.sh ausführen. Editieren und ▶-Button: code-editor.js.
// Alle Blöcke sind editierbar. Pyodide und Pakete laden erst, wenn jemand Code ändert oder startet oder ein Mini-Browser sichtbar wird.
// PyScript lädt nur auf Seiten, die es nutzen.
//   ```python,py-execute     Python-Code, alle Blöcke einer Seite teilen sich die Variablen
//   ```html,jinja            Template ohne Button
//   ```html,jinja,name.html  wie oben, liegt für Python und include als templates/name.html bereit
//   ```html,jinja-execute    Template mit ▶, gerendert mit den Variablen der ausgeführten py-execute-Blöcke
//   ```python,fastapi        vollständiges Programm mit einer FastAPI-App namens app; ▶ übernimmt Änderungen
// Nur in jinja_book und fastapi_book, mit mini-browser.js:
//   ```http,http-request     Anfrage, die an die App darüber geschickt wird
//   <div class="http-browser" data-url="http://localhost:8000/"></div>  Mini-Browser für die App darüber
//   ```html,http-page        HTML-Seite, die der nächste Mini-Browser am Anfang anzeigt
(() => {
  const BASE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
  const PYSCRIPT = 'https://pyscript.net/releases/2026.7.3/';

  const { el, codeOf, makeEditable, addPlayButton } = window.codeEditor;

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

  // Nur Nutzer-Code ab File "<exec>" zeigen, internen Pyodide-Trace abschneiden.
  const cleanError = (err) => {
    const msg = String(err);
    const i = msg.indexOf('File "<exec>"');
    return (i < 0 ? msg : msg.slice(i)).trim();
  };

  // Läuft per toString() als Blob im Web Worker und darf deshalb nichts von außen verwenden.
  // Im Worker friert eine Endlosschleife die Seite nicht ein und lässt sich beenden.
  const workerMain = (BASE) => {
    // shortcut: Ausgabe endet nach 20.000 Zeichen, sonst flutet print() in Endlosschleifen die Seite.
    const MAX_OUTPUT = 20_000;
    // Fehlt in Pyodide, FastAPI braucht es für Formulare.
    const PYTHON_MULTIPART = 'https://files.pythonhosted.org/packages/ba/0c/7cac656d268ae5b1c7626759d5481e1235656c6dfd21db32d0c8cdd9f066/python_multipart-0.0.37-py3-none-any.whl';
    const decoder = new TextDecoder();
    let pyodide, loading, answer, written;

    const write = (bytes) => {
      if (written < MAX_OUTPUT) {
        const text = decoder.decode(bytes, { stream: true });
        const rest = MAX_OUTPUT - written;
        written += text.length;
        postMessage({ text: written < MAX_OUTPUT ? text : `${text.slice(0, rest).trimEnd()}\n… Ausgabe gekürzt` });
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
      const globals = pyodide.toPy({ ask, respond: (status, reason, headers, text) => postMessage({ response: { status, reason, headers, text } }) });
      pyodide.runPython(`
import builtins, sys, traceback, types, __main__
from importlib.util import find_spec
from pathlib import Path
from pyodide.code import eval_code, eval_code_async
from pyodide.ffi import can_run_sync, run_sync, to_js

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

def render(template):
    from jinja2 import Environment, FileSystemLoader, StrictUndefined, Undefined

    # Fehlende Variablen melden, sonst bliebe die Stelle leer, wenn der Python-Block noch nicht ausgeführt wurde.
    # Mit hint ruft Jinja die Klasse z. B. für ein falsches if ohne else auf. Das bleibt wie üblich leer.
    class MissingVariable(StrictUndefined):
        def __new__(cls, hint=None, *args, **kwargs):
            return Undefined(hint) if hint else super().__new__(cls)

    environment = Environment(loader=FileSystemLoader("templates"), autoescape=True, undefined=MissingVariable)
    try:
        print(environment.from_string(template).render(__main__.__dict__).strip("\\n"))
    except Exception as e:
        lines = [f.lineno for f in traceback.extract_tb(e.__traceback__) if f.filename == "<template>"]
        line = getattr(e, "lineno", None) or (lines[-1] if lines else "?")
        return f"{type(e).__name__} in Zeile {line} des Templates: {getattr(e, 'message', None) or e}"

def load_app(program):
    # Starlette prüft nur beim Import, ob python-multipart da ist. Kam es später dazu, neu importieren.
    if "starlette" in sys.modules and "python_multipart" not in sys.modules and find_spec("python_multipart"):
        for name in [name for name in sys.modules if name.split(".")[0] in ("fastapi", "starlette")]:
            del sys.modules[name]
    # Als echtes Modul, damit Pydantic auch Klassen findet, die erst später im Programm stehen.
    main = sys.modules["main"] = types.ModuleType("main")
    eval_code(program, main.__dict__)
    return main.__dict__.get("app")

# Laufende Apps nach Programmcode, damit Variablen wie auf einem echten Server bis zum nächsten ▶ erhalten bleiben.
apps = {}

# Schickt die Anfrage direkt an die App, ohne Server.
async def request(program, text):
    import anyio.to_thread, httpx
    async def without_thread(function, *args, **kwargs):
        return function(*args)
    anyio.to_thread.run_sync = without_thread  # Pyodide hat keine Threads, def-Endpunkte brauchen sonst welche

    if program not in apps:
        apps[program] = load_app(program)
    app = apps[program]
    crash = None

    # Wie auf einem echten Server: Der Client bekommt 500, die Fehlermeldung steht im Terminal.
    async def keep_crash(scope, receive, send):
        nonlocal crash
        try:
            await app(scope, receive, send)
        except Exception as e:
            crash = e

    head, _, body = text.partition("\\n\\n")
    first, *header_lines = head.split("\\n")
    method, url = first.split()[:2]
    headers = [(name.strip(), value.strip()) for name, value in (line.split(":", 1) for line in header_lines)]
    # shortcut: lifespan läuft nicht, erst nötig, wenn ein Kapitel Code beim Start der App ausführt.
    transport = httpx.ASGITransport(app=keep_crash)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as client:
        response = await client.request(method, url, headers=headers, content=body)
    respond(response.status_code, response.reason_phrase, to_js(response.headers.multi_items()), response.text)
    if crash:
        raise crash

# Gibt eine Meldung zurück, wenn das Template fehlerhaft ist oder app fehlt. Fehler im Python-Code werden geworfen.
async def run(job):
    for name, source in job.files.to_py().items():
        Path("templates").mkdir(exist_ok=True)
        Path("templates", name).write_text(source)
    try:
        if job.kind == "template":
            return render(job.template)
        if job.kind == "app":
            app = load_app(job.code)
            if app is None:
                return "Die Variable app fehlt."
            apps[job.code] = app
            print("App gestartet")
            return
        if job.kind == "request":
            return await request(job.code, job.text)
        await run_python(job.code)
    finally:
        sys.stdout.flush()
`, { globals, filename: 'runner.py' });
      return globals.get('run');
    };

    // Lädt Pyodide und die Pakete, die ein Block braucht.
    const prepare = async ({ kind, code: program }) => {
      const run = await (loading ??= load());
      const quiet = { messageCallback() {} };
      await pyodide.loadPackagesFromImports(program, quiet);
      if (kind === 'template' || program.includes('Jinja2Templates')) await pyodide.loadPackage('jinja2', quiet);
      if (kind === 'request') await pyodide.loadPackage('httpx', quiet);
      if (['app', 'request'].includes(kind) && /\b(Form|File|UploadFile)\b/.test(program)) {
        await pyodide.loadPackage(PYTHON_MULTIPART, quiet);
      }
      return run;
    };

    onmessage = async ({ data }) => {
      if ('answer' in data) return answer(data.answer);
      if (data.warmUp) {
        // Fehler meldet erst der Block, der wirklich gestartet wird.
        return prepare(data).then(() => { if (data.kind === 'request') pyodide.runPython('import fastapi, httpx'); }).catch(() => {});
      }
      let run;
      try {
        run = await prepare(data);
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

  // Lädt schon vor dem ersten Start, was der Block braucht.
  const warmUp = (job) => {
    worker ??= startWorker();
    worker.postMessage({ ...job, warmUp: true });
  };

  // onStart bekommt die Funktion, die diesen Lauf abbricht. response ist die Antwort der App auf eine Anfrage.
  const execute = (job, out, onStart, isRetry = false) => new Promise((resolve) => {
    let response;
    const status = el('span', { textContent: 'Lädt Python-Umgebung …' });
    out.replaceChildren(status);

    const finish = (error) => {
      status.remove();
      if (error) {
        const gap = out.textContent && !out.textContent.endsWith('\n') ? '\n' : '';
        out.classList.add('py-output-error');
        out.append(gap, el('span', { className: 'py-error', textContent: error }));
      }
      resolve({ ok: !error, response });
    };
    const dropWorker = () => {
      worker.terminate();
      worker.onmessage = worker.onerror = null;
      worker = undefined;
    };
    const abort = (error) => {
      dropWorker();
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
      } else if ('response' in data) {
        response = data.response;
      } else if ('ask' in data) {
        // shortcut: blockierender prompt()-Dialog statt Inline-Terminal; bei Bedarf py-editor nutzen.
        worker.postMessage({ answer: prompt(data.ask || 'Eingabe für input:') ?? '' });
      } else if (data.fatal && !isRetry) {
        // Der Worker merkt sich einen Netzfehler vom Vorladen. Ein neuer Worker lädt noch einmal.
        dropWorker();
        resolve(execute(job, out, onStart, true));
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

  const enqueue = (job, out, onStart) => {
    const files = templateFiles();
    out.hidden = false;
    out.classList.remove('py-output-error');
    out.textContent = 'Wartet auf Ausführung …';
    queue = queue.then(() => execute({ ...job, files }, out, onStart));
    return queue;
  };

  const createOutput = () => {
    const out = el('div', { className: 'py-output', hidden: true });
    out.setAttribute('role', 'status');
    return out;
  };

  // getJob liefert beim Start den Auftrag für run(job) aus den aktuellen Inhalten der Blöcke.
  function addRunner(block, getJob, onSuccess) {
    const label = block.getAttribute('aria-label');
    const verb = block.matches('.jinja-execute') ? 'Rendern' : 'Ausführen';
    const { button: btn, showPlay } = addPlayButton(block, verb, `${label} ${verb.toLowerCase()}`, run);
    const showStop = (stop) => {
      btn.classList.add('py-stop-btn');
      btn.textContent = '■';
      btn.title = 'Stoppen';
      btn.setAttribute('aria-label', `${label} stoppen`);
      btn.onclick = stop;
      btn.disabled = false;
    };

    const out = createOutput();
    block.parentElement.after(out);
    block.addEventListener('input', () => warmUp({ ...getJob() }), { once: true });

    function run() {
      if (btn.onclick !== run || btn.disabled) return; // läuft oder wartet schon
      const job = getJob();
      btn.disabled = true;
      enqueue(job, out, showStop).then(({ ok }) => {
        if (ok) onSuccess?.(job);
        btn.disabled = false;
        showPlay();
      });
    }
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
  // Auch Templates sehen geänderte Python-Werte erst nach ▶.
  const appliedPrograms = new WeakMap();
  function addProgram(block, kind) {
    const markChanges = () => {
      block.parentElement.classList.toggle('code-changed', codeOf(block) !== appliedPrograms.get(block));
    };
    const apply = ({ code }) => {
      appliedPrograms.set(block, code);
      markChanges();
    };
    apply({ code: codeOf(block) });
    block.addEventListener('input', markChanges);
    addRunner(block, () => ({ kind, code: codeOf(block) }), apply);
  }

  // Fehlermeldungen und print-Ausgaben der App stehen unter dem Browser, so wie sonst im Terminal.
  const createAppBrowser = (app, startUrl) => {
    const out = createOutput();
    const answer = async ({ url, text }, onStart) => {
      if (url.origin !== 'http://localhost:8000') throw new Error('In diesem Kapitel gibt es nur die App unter http://localhost:8000/.');
      // Getter: gelesen wird erst beim Ausführen, damit ein noch laufendes Übernehmen berücksichtigt wird.
      const { response } = await enqueue({ kind: 'request', text, get code() { return appliedPrograms.get(app); } }, out, onStart);
      out.hidden = !out.textContent;
      return response;
    };
    return { out, browser: window.miniBrowser.createBrowser(answer, startUrl) };
  };

  const start = () => {
    let above, page;
    const blocks = document.querySelectorAll('code:is(.py-execute, .jinja, .jinja-execute, .fastapi, .http-page, .http-request), .http-browser');
    blocks.forEach((block, index) => {
      const source = above;
      if (block.matches('.http-page')) {
        page = block;
        return;
      }
      if (block.matches('.http-browser')) {
        const { browser, out } = createAppBrowser(source, block.dataset.url);
        block.append(browser.node, out);
        new IntersectionObserver((entries, observer) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer.disconnect();
          warmUp({ kind: 'request', code: appliedPrograms.get(source) });
        }).observe(block);
        if (page) window.miniBrowser.addPage(page, browser, block.dataset.url);
        page = undefined;
        return;
      }
      if (block.matches('.http-request')) {
        const { browser, out } = createAppBrowser(source);
        window.miniBrowser.addRequest(block, browser);
        browser.node.after(out);
        return;
      }
      makeEditable(block, `Code ${index + 1}`);
      if (block.matches('.fastapi')) {
        above = block;
        addProgram(block, 'app');
      } else if (block.matches('.jinja-execute')) {
        addRunner(block, () => ({ kind: 'template', code: '', template: codeOf(block) }));
      } else if (block.matches('.py-execute')) {
        addProgram(block, 'python');
      }
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
