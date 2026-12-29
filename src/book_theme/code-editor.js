// Editierbare Codeblöcke mit ▶-Button. Diese Datei und code-editor.css sind in python_book, jinja_book,
// fastapi_book, http_book, java_book und cpp_book identisch: hier ändern, dann scripts/copy-shared.sh in fastapi_book ausführen.
// Muss in book.toml vor runner.js, http.js, java-runner.js bzw. cpp-runner.js stehen.
window.codeEditor = (() => {
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  // Editierter Code robust lesen: innerText bildet <br>/<div> aus
  // contentEditable-Umbrüchen auf \n ab, textContent würde Zeilen verkleben.
  const codeOf = (block) => block.innerText ?? block.textContent;

  const rehighlight = (block) => {
    const code = codeOf(block);
    if (code !== block.textContent) block.textContent = code;
    delete block.dataset.highlighted;
    (window.hljs?.highlightElement ?? window.hljs?.highlightBlock)?.(block);
  };

  const buttonBar = (block) => {
    const pre = block.parentElement;
    let bar = pre.querySelector('.buttons');
    if (!bar) {
      bar = el('div', { className: 'buttons' });
      pre.prepend(bar);
    }
    return bar;
  };

  const lineBeforeCaret = (block) => {
    const range = getSelection().getRangeAt(0).cloneRange();
    range.collapse(true);
    range.setStart(block, 0);
    const before = range.cloneContents();
    for (const br of before.querySelectorAll('br')) br.replaceWith('\n');
    return before.textContent.split('\n').at(-1);
  };

  // Enter übernimmt die Einrückung der Zeile, nach einem Doppelpunkt (Python) oder { (Java, C++) eine Stufe mehr.
  // Backspace löscht dort eine ganze Stufe. Tab bleibt frei, um den Block per Tastatur zu verlassen.
  const keepIndentation = (block) => {
    // Zeilenenden, nach denen eine neue Stufe beginnt
    const opener = block.classList.contains('language-python') ? /:\s*(#.*)?$/
      : block.matches('.language-java, .language-cpp') ? /\{\s*(\/\/.*)?$/ : undefined;
    let indentation = '';
    block.addEventListener('beforeinput', (e) => {
      indentation = '';
      if (!['insertLineBreak', 'insertParagraph'].includes(e.inputType)) return;
      const line = lineBeforeCaret(block);
      indentation = line.match(/^[ \t]*/)[0];
      if (opener?.test(line)) indentation += '    ';
    });
    // execCommand, damit Strg+Z weiter funktioniert.
    block.addEventListener('input', () => {
      const text = indentation;
      indentation = '';
      if (text) document.execCommand('insertText', false, text);
    });
    block.addEventListener('keydown', (e) => {
      const selection = getSelection();
      if (!opener || e.key !== 'Backspace' || e.ctrlKey || e.metaKey || e.altKey || !selection.isCollapsed) return;
      const line = lineBeforeCaret(block);
      if (!/^ {2,}$/.test(line)) return;
      e.preventDefault();
      for (let i = line.length % 4 || 4; i > 0; i--) selection.modify('extend', 'backward', 'character');
      document.execCommand('delete');
    });
  };

  // Der Button ↺ ist nur da, solange der Code vom Buch abweicht.
  const addResetButton = (block, remember) => {
    const original = codeOf(block);
    const button = el('button', { type: 'button', hidden: true, title: 'Zurücksetzen', ariaLabel: 'Code zurücksetzen' });
    button.innerHTML = document.getElementById('fa-clock-rotate-left')?.innerHTML ?? '↺';
    block.addEventListener('input', () => {
      button.hidden = codeOf(block).trimEnd() === original.trimEnd();
    });
    button.addEventListener('click', () => {
      remember();
      block.textContent = original;
      remember();
      block.dispatchEvent(new Event('input', { bubbles: true }));
      block.focus();
    });
    buttonBar(block).prepend(button);
  };

  // Einfärben und Zurücksetzen löschen den Verlauf des Browsers für Strg+Z. Darum merkt sich der Block jeden eingefärbten Stand.
  // shortcut: Zurück geht es dann nur zum vorherigen Stand als Ganzes und nicht wieder vor. Mehr bräuchte einen richtigen Editor.
  const keepUndo = (block) => {
    const versions = [codeOf(block)];
    const remember = () => {
      if (codeOf(block) === versions.at(-1)) return;
      rehighlight(block);
      versions.push(codeOf(block));
    };
    block.addEventListener('blur', remember);
    block.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (versions.length < 2 || codeOf(block) !== versions.at(-1)) return; // das kann der Browser selbst
      e.preventDefault();
      versions.pop();
      block.textContent = versions.at(-1);
      rehighlight(block);
      getSelection().selectAllChildren(block);
      getSelection().collapseToEnd();
      block.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return remember;
  };

  const makeEditable = (block, label) => {
    block.setAttribute('contenteditable', 'plaintext-only');
    if (block.contentEditable !== 'plaintext-only') block.contentEditable = 'true';
    block.setAttribute('role', 'textbox');
    block.setAttribute('aria-multiline', 'true');
    block.setAttribute('aria-label', label);
    block.spellcheck = false;
    block.setAttribute('autocorrect', 'off');
    block.setAttribute('autocapitalize', 'off');
    keepIndentation(block);
    addResetButton(block, keepUndo(block));
  };

  // showPlay stellt den ▶-Button wieder her, wenn der Aufrufer ihn zwischendurch verändert hat.
  const addPlayButton = (block, title, label, run) => {
    const button = el('button', { type: 'button' });
    const showPlay = () => {
      button.className = 'code-play-btn';
      button.innerHTML = document.getElementById('fa-play')?.innerHTML ?? '▶';
      button.title = `${title} (Strg+Enter)`;
      button.setAttribute('aria-label', label);
      button.onclick = run;
    };
    showPlay();
    buttonBar(block).prepend(button);
    block.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    });
    return { button, showPlay };
  };

  return { el, codeOf, makeEditable, addPlayButton };
})();
